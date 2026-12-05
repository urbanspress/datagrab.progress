package dbstudio

import (
	"bytes"
	"context"
	"os"
	"strings"
	"sync/atomic"
	"testing"

	"groxy-desk/internal/security"
	"groxy-desk/internal/testfixture"

	"github.com/jackc/pgx/v5/pgproto3"
	"golang.org/x/crypto/ssh"
)

func TestSaveConnectionFieldsPreservesLatestProfile(t *testing.T) {
	dir := t.TempDir()
	store, err := NewConnectionStore(dir, &security.SecretRedactor{})
	if err != nil {
		t.Fatal(err)
	}
	second, err := NewConnectionStore(dir, &security.SecretRedactor{})
	if err != nil {
		t.Fatal(err)
	}
	save := func(store *ConnectionStore, request ConnectionUpsertRequest) ConnectionView {
		t.Helper()
		view, err := store.Save(request)
		if err != nil {
			t.Fatal(err)
		}
		return view
	}
	save(store, ConnectionUpsertRequest{ID: "fixture", Name: "Old", Engine: "postgres", DBPassword: "fixture-password",
		DBUser: "reader", SchemaName: "public"})
	save(second, ConnectionUpsertRequest{ID: "fixture", Fields: []string{"schema_name"}, SchemaName: "archive"})
	got := save(store, ConnectionUpsertRequest{ID: "fixture", Fields: []string{"name", "db_user"}, Name: "New",
		SchemaName: "public", ClearDBPassword: true})
	if got.Name != "New" || got.SchemaName != "archive" || got.DBUser != "" || got.Engine != "postgres" || !got.HasDBPassword {
		t.Fatalf("unexpected field save result: %+v", got)
	}
	for _, req := range []ConnectionUpsertRequest{
		{ID: "deleted", Fields: []string{"name"}, Name: "Unexpected create"},
		{ID: "fixture", Fields: []string{"engine", "id"}},
		{ID: "fixture", Fields: []string{"db_port"}, DBPort: "not a port"},
	} {
		if _, err := store.Save(req); err == nil {
			t.Fatalf("accepted invalid field save: %+v", req)
		}
	}
}

func TestConnectAndSaveVerifiesDraftBeforeReplacingProfile(t *testing.T) {
	ctx := context.Background()
	manager := NewManager(t.TempDir(), nil, nil)
	t.Cleanup(manager.CloseAll)
	store, err := NewConnectionStore(t.TempDir(), manager.redactor)
	if err != nil {
		t.Fatal(err)
	}
	manager.SetConnections(store)

	var rotated atomic.Bool
	endpoint, _ := testfixture.PinnedSSH(t, 5432, func(stream ssh.Channel) {
		password := "previous-db-password"
		if rotated.Load() {
			password = "current-db-password"
		}
		serveConnectionCatalog(stream, password)
	})
	profile := ConnectionUpsertRequest{
		ID: "saved-pg", Name: "Saved database", Engine: "postgres", DBName: "fixture", DBUser: "fixture",
		DBPassword: "previous-db-password", SchemaName: "public", SSHHost: "127.0.0.1",
		SSHPort: endpoint.Port, KnownHostsPath: endpoint.KnownHosts, PinnedFingerprint: endpoint.Fingerprint,
	}
	connected, err := manager.ConnectAndSave(ctx, profile)
	if err != nil {
		t.Fatal(err)
	}
	priorTunnel := connected["tunnel"].(*TunnelView).TunnelID
	oldTarget := TargetSpec{ConnectionID: profile.ID, Engine: profile.Engine, DBName: profile.DBName,
		DBUser: profile.DBUser, SchemaName: profile.SchemaName, TunnelID: priorTunnel}
	if _, err := manager.GetSchema(ctx, oldTarget); err != nil {
		t.Fatal(err)
	}
	priorPool := &manager.tunnels.activeTunnel(priorTunnel).browsePools
	readState := func() []byte {
		t.Helper()
		raw, err := os.ReadFile(store.storePath())
		if err != nil {
			t.Fatal(err)
		}
		return raw
	}
	before := readState()
	rotated.Store(true)

	draft := profile
	draft.Name, draft.SchemaName, draft.DBPassword = "Edited database", "archive", ""
	reject := func(req ConnectionUpsertRequest, message string) {
		t.Helper()
		if _, err := manager.ConnectAndSave(ctx, req); err == nil || !strings.Contains(err.Error(), message) {
			t.Fatalf("expected %q, got %v", message, err)
		}
		if !bytes.Equal(readState(), before) {
			t.Fatal("failed verification changed the saved profile")
		}
		if len(priorPool.targets) != 1 || len(manager.tunnels.ListTunnels()) != 1 {
			t.Fatal("failed verification disturbed the active profile or leaked a draft tunnel")
		}
	}
	// The old pool has a live authenticated session, but the saved password
	// (inherited by the blank draft field) now fails fresh authentication.
	reject(draft, "password authentication failed")
	draft.DBPassword = "current-db-password"
	badPin := draft
	badPin.PinnedFingerprint, _ = genSSHFingerprints(t)
	reject(badPin, "DESK-E405")
	blockedSchema := draft
	blockedSchema.SchemaName = "blocked"
	reject(blockedSchema, "schema access denied")

	result, err := manager.ConnectAndSave(ctx, draft)
	if err != nil {
		t.Fatal(err)
	}
	view := result["connection"].(ConnectionView)
	if view.ID != profile.ID || view.Name != draft.Name || view.SchemaName != draft.SchemaName || !view.HasDBPassword {
		t.Fatalf("incorrect persisted profile: %+v", view)
	}
	if len(priorPool.targets) != 0 {
		t.Fatal("successful save left a stale pool for the connection ID")
	}
	password, _, _, err := store.ResolveSecrets(view.ID)
	if err != nil || password != draft.DBPassword || bytes.Contains(readState(), []byte(draft.DBPassword)) {
		t.Fatal("the verified password was not saved encrypted")
	}
	oldTarget.TunnelID = result["tunnel"].(*TunnelView).TunnelID
	oldTarget.SchemaName = view.SchemaName
	if _, err := manager.GetSchema(ctx, oldTarget); err != nil {
		t.Fatalf("could not reopen with the saved credential: %v", err)
	}
}

// Serve the PostgreSQL startup exchange and an empty read-only catalog.
func serveConnectionCatalog(stream ssh.Channel, expectedPassword string) {
	defer stream.Close()
	session := pgproto3.NewBackend(stream, stream)
	if _, err := session.ReceiveStartupMessage(); err != nil {
		return
	}
	session.Send(&pgproto3.AuthenticationCleartextPassword{})
	_ = session.SetAuthType(pgproto3.AuthTypeCleartextPassword)
	if session.Flush() != nil {
		return
	}
	message, err := session.Receive()
	password, ok := message.(*pgproto3.PasswordMessage)
	if err != nil || !ok || password.Password != expectedPassword {
		session.Send(&pgproto3.ErrorResponse{Severity: "FATAL", Code: "28P01", Message: "password authentication failed"})
		_ = session.Flush()
		return
	}
	session.Send(&pgproto3.AuthenticationOk{})
	session.Send(&pgproto3.ReadyForQuery{TxStatus: 'I'})
	var blocked bool
	for session.Flush() == nil {
		message, err := session.Receive()
		if err != nil {
			return
		}
		switch msg := message.(type) {
		case *pgproto3.Query:
			command := strings.ToUpper(strings.Fields(msg.String)[0])
			status := byte('I')
			if command == "BEGIN" {
				status = 'T'
			}
			session.Send(&pgproto3.CommandComplete{CommandTag: []byte(command)})
			session.Send(&pgproto3.ReadyForQuery{TxStatus: status})
		case *pgproto3.Parse:
			session.Send(&pgproto3.ParseComplete{})
		case *pgproto3.Bind:
			blocked = len(msg.Parameters) == 1 && string(msg.Parameters[0]) == "blocked"
			session.Send(&pgproto3.BindComplete{})
		case *pgproto3.Describe:
			session.Send(&pgproto3.RowDescription{Fields: []pgproto3.FieldDescription{{Name: []byte("kind"), DataTypeOID: 23}}})
		case *pgproto3.Execute:
			if blocked {
				session.Send(&pgproto3.ErrorResponse{Severity: "ERROR", Code: "42501", Message: "schema access denied"})
			} else {
				session.Send(&pgproto3.CommandComplete{CommandTag: []byte("SELECT 0")})
			}
		case *pgproto3.Sync:
			session.Send(&pgproto3.ReadyForQuery{TxStatus: 'T'})
		case *pgproto3.Terminate:
			return
		default:
			return
		}
	}
}
