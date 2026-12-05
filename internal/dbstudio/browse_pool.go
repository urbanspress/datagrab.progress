package dbstudio

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"database/sql/driver"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"

	"groxy-desk/internal/security"

	"github.com/go-sql-driver/mysql"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	maxBrowsePools           = 4
	maxIdleBrowseConnections = 2
)

type browseTargetKey struct {
	connectionID   string
	user, database string
	password       [sha256.Size]byte
}

type browsePool struct {
	db       *sql.DB
	label    string
	inUse    int
	lastUsed time.Time
	retired  bool
}

type browsePools struct {
	mu      sync.Mutex
	targets map[browseTargetKey]*browsePool
}

// acquireBrowseTarget shares read-only sessions between schema discovery and generated row reads.
// User-supplied SQL and guarded mutations use their own sessions.
func (m *Manager) acquireBrowseTarget(target TargetSpec) (*sql.DB, string, string, func(), error) {
	engine := normalizeEngine(target.Engine)
	tunnel := m.tunnels.activeTunnel(target.TunnelID)
	if tunnel == nil || engine == "sqlite" || engine != tunnel.view.Engine || strings.TrimSpace(target.DirectHost) != "" {
		return m.openBrowseTarget(target, tunnel)
	}

	key := browseTargetKey{strings.TrimSpace(target.ConnectionID), target.DBUser, target.DBName, sha256.Sum256([]byte(target.DBPassword))}
	pools := &tunnel.browsePools
	pools.mu.Lock()
	select {
	case <-tunnel.closedCh:
		pools.mu.Unlock()
		return nil, "", "", nil, security.NewError(security.CodeDeskE405, 403, "active pinned database tunnel is required", net.ErrClosed)
	default:
	}
	pool := pools.targets[key]
	if pool == nil {
		if len(pools.targets) == maxBrowsePools && !pools.evictIdle() {
			pools.mu.Unlock()
			return m.openBrowseTarget(target, tunnel)
		}
		db, _, label, err := m.openDatabase(target, tunnel, true)
		if err != nil {
			pools.mu.Unlock()
			return nil, "", "", nil, err
		}
		db.SetMaxOpenConns(4)
		db.SetMaxIdleConns(maxIdleBrowseConnections)
		pool = &browsePool{db: db, label: label}
		if pools.targets == nil {
			pools.targets = make(map[browseTargetKey]*browsePool)
		}
		pools.targets[key] = pool
	}
	pool.inUse++
	pools.mu.Unlock()
	return pool.db, engine, pool.label, func() {
		pools.mu.Lock()
		pool.inUse--
		pool.lastUsed = time.Now()
		closeRetired := pool.inUse == 0 && pool.retired
		pools.mu.Unlock()
		if closeRetired {
			_ = pool.db.Close()
		}
	}, nil
}

func (m *Manager) openBrowseTarget(target TargetSpec, tunnel *managedTunnel) (*sql.DB, string, string, func(), error) {
	db, engine, label, err := m.openDatabase(target, tunnel, true)
	if err != nil {
		return nil, "", "", nil, err
	}
	return db, engine, label, func() { _ = db.Close() }, nil
}

func (tm *TunnelManager) evictConnectionPools(id string) {
	tm.mu.Lock()
	tunnels := make([]*managedTunnel, 0, len(tm.tunnels))
	for _, tunnel := range tm.tunnels {
		tunnels = append(tunnels, tunnel)
	}
	tm.mu.Unlock()
	for _, tunnel := range tunnels {
		tunnel.browsePools.evictConnection(id)
	}
}

func (p *browsePools) evictConnection(id string) {
	var idle []*sql.DB
	p.mu.Lock()
	for key, pool := range p.targets {
		if key.connectionID == id {
			delete(p.targets, key)
			pool.retired = true
			if pool.inUse == 0 {
				idle = append(idle, pool.db)
			}
		}
	}
	p.mu.Unlock()
	for _, db := range idle {
		_ = db.Close()
	}
}

// The same session statement works on MariaDB and MySQL. Set it once, before
// returning each physical connection to the read-only pool.
type readOnlyMariaConnector struct{ driver.Connector }

func (c readOnlyMariaConnector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	_, err = conn.(driver.ExecerContext).ExecContext(ctx, "SET SESSION TRANSACTION READ ONLY", nil)
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	return conn, nil
}

func (m *Manager) previewRows(ctx context.Context, target TargetSpec, table string, limit int) (map[string]any, error) {
	if normalizeEngine(target.Engine) == "sqlite-bridge" {
		return m.remoteSQLitePreview(ctx, target, table, limit)
	}
	db, engine, _, release, err := m.acquireBrowseTarget(target)
	if err != nil {
		return nil, err
	}
	defer release()
	ctx, cancel := context.WithTimeout(ctx, queryTimeout)
	defer cancel()

	ident := quoteIdent(engine, table)
	var args []any
	if engine == "postgres" {
		ident = quoteIdent(engine, firstNonEmpty(target.SchemaName, "public")) + "." + ident
		// Send the first read without a separate statement description exchange.
		args = append(args, pgx.QueryExecModeExec)
	}
	query := fmt.Sprintf("SELECT * FROM %s LIMIT %d", ident, limit)
	for attempt := 0; ; attempt++ {
		rows, err := db.QueryContext(ctx, query, args...)
		if canRetryBrowse(ctx, engine, attempt, err) {
			continue
		}
		if err != nil {
			return nil, security.NewError(security.CodeDeskE101, 400, "failed querying table rows", err)
		}
		cols, records, err := scanExactRows(rows, MaxRowsPerPage)
		_ = rows.Close()
		if canRetryBrowse(ctx, engine, attempt, err) {
			continue
		}
		if err != nil {
			return nil, err
		}
		return previewResult(engine, table, limit, cols, records), nil
	}
}

func previewResult(engine, table string, limit int, columns []ColumnMeta, rows []map[string]any) map[string]any {
	return map[string]any{"ok": true, "engine": engine, "table": table, "page": "1", "limit": strconv.Itoa(limit), "columns": columns, "rows": rows}
}

func beginBrowseTransaction(ctx context.Context, db *sql.DB, engine string) (*sql.Tx, error) {
	opts := &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead}
	for attempt := 0; ; attempt++ {
		tx, err := db.BeginTx(ctx, opts)
		if !canRetryBrowse(ctx, engine, attempt, err) {
			return tx, err
		}
	}
}

// Recovery can disconnect every idle read session. Retry before returning rows,
// allowing one attempt to replace each idle connection the pool could have held.
func canRetryBrowse(ctx context.Context, engine string, attempt int, err error) bool {
	if err == nil || ctx.Err() != nil || attempt >= maxIdleBrowseConnections {
		return false
	}
	if engine != "postgres" && engine != "mariadb" {
		return false
	}
	if errors.Is(err, driver.ErrBadConn) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, net.ErrClosed) {
		return true
	}
	var socketError *net.OpError
	if errors.As(err, &socketError) && !socketError.Timeout() && (socketError.Op == "read" || socketError.Op == "write") {
		return true
	}
	switch engine {
	case "postgres":
		var serverErr *pgconn.PgError
		serverStopped := errors.As(err, &serverErr) && (serverErr.Code == "57P01" || serverErr.Code == "57P02")
		return serverStopped || errors.Is(err, pgconn.ErrConnClosed)
	case "mariadb":
		return errors.Is(err, mysql.ErrInvalidConn)
	default:
		return false
	}
}

// evictIdle runs under mu and never closes a pool held by a caller.
func (p *browsePools) evictIdle() bool {
	var oldest *browsePool
	var key browseTargetKey
	for candidateKey, candidate := range p.targets {
		if candidate.inUse == 0 && (oldest == nil || candidate.lastUsed.Before(oldest.lastUsed)) {
			oldest, key = candidate, candidateKey
		}
	}
	if oldest == nil {
		return false
	}
	delete(p.targets, key)
	_ = oldest.db.Close()
	return true
}

func (p *browsePools) close() {
	p.mu.Lock()
	targets := p.targets
	p.targets = nil
	p.mu.Unlock()
	for _, pool := range targets {
		_ = pool.db.Close()
	}
}

// The next SQL use opens fresh physical connections through the replacement
// SSH transport. Keep shared pool handles usable by existing callers.
func (p *browsePools) discardIdleConnections() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, pool := range p.targets {
		pool.db.SetMaxIdleConns(0)
		pool.db.SetMaxIdleConns(maxIdleBrowseConnections)
	}
}
