package dbstudio

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"groxy-desk/internal/security"

	"golang.org/x/crypto/ssh"
)

const (
	MaxConcurrentTunnels = 8
	FirstTunnelPort      = 15432
	LastTunnelPort       = 15439
	sshKeepAlivePeriod   = 15 * time.Second
	sshKeepAliveTimeout  = 10 * time.Second
	sshReconnectAttempts = 3
)

// OpenTunnelRequest configures a loopback-bound (127.0.0.1:15432-15439) SSH DB tunnel.
type OpenTunnelRequest struct {
	ConnectionID         string `json:"connection_id,omitempty"`
	TunnelID             string `json:"tunnel_id,omitempty"`
	Engine               string `json:"engine"` // postgres | mariadb | sqlite-bridge
	SSHHost              string `json:"ssh_host"`
	SSHPort              string `json:"ssh_port"`
	SSHUser              string `json:"ssh_user"`
	KnownHostsPath       string `json:"known_hosts_path,omitempty"`
	PinnedFingerprint    string `json:"pinned_fingerprint"`
	PresentedFingerprint string `json:"presented_fingerprint,omitempty"`
	SSHPrivateKeyPath    string `json:"ssh_private_key_path,omitempty"`
	SSHPassword          string `json:"ssh_password,omitempty"`
	RemoteDBHost         string `json:"remote_db_host,omitempty"`  // default 127.0.0.1 inside remote VPS
	RemoteDBPort         string `json:"remote_db_port,omitempty"`  // e.g. 5432 or 3306
	LocalBindHost        string `json:"local_bind_host,omitempty"` // must be empty or 127.0.0.1 (DESK-E501 otherwise)
	IdleTTLSeconds       string `json:"idle_ttl_seconds,omitempty"`
	Transport            string `json:"transport,omitempty"` // "ssh" (default when remote) | "loopback_test"
}

// TunnelView exposes safe non-secret metadata for UI and API responses.
type TunnelView struct {
	TunnelID          string `json:"tunnel_id"`
	Engine            string `json:"engine"`
	LocalBindAddr     string `json:"local_bind_addr"`
	LocalPort         string `json:"local_port"`
	RemoteTarget      string `json:"remote_target"`
	SSHHost           string `json:"ssh_host"`
	SSHPort           string `json:"ssh_port,omitempty"`
	PinnedFingerprint string `json:"pinned_fingerprint"`
	Transport         string `json:"transport"`
	TTLSeconds        string `json:"ttl_seconds"`
	Status            string `json:"status"`
	CreatedAt         string `json:"created_at"`
	LastActivityAt    string `json:"last_activity_at"`
}

type managedTunnel struct {
	view        TunnelView
	listener    net.Listener
	sshClient   atomic.Pointer[ssh.Client]
	remoteAddr  string
	closedCh    chan struct{}
	ready       chan struct{} // closed when the SSH client is ready, protected by TunnelManager.mu
	stopSSH     context.CancelFunc
	browsePools browsePools
}

// TunnelManager manages up to 8 concurrent 127.0.0.1 SSH database port-forward tunnels.
type TunnelManager struct {
	redactor         *security.SecretRedactor
	hostKeysDir      string
	hostKeysMu       sync.Mutex
	mu               sync.Mutex
	tunnels          map[string]*managedTunnel
	usedPort         map[int]string
	ephemeralPorts   bool
	heartbeatPeriod  time.Duration
	heartbeatTimeout time.Duration
	reconnectDelay   time.Duration
}

// NewTunnelManager constructs a TunnelManager enforcing DESK-E501, DESK-E405, and 8-tunnel limits.
func NewTunnelManager(redactor *security.SecretRedactor) *TunnelManager {
	if redactor == nil {
		redactor = security.NewSecretRedactor()
	}
	return &TunnelManager{
		redactor:         redactor,
		tunnels:          make(map[string]*managedTunnel),
		usedPort:         make(map[int]string),
		heartbeatPeriod:  sshKeepAlivePeriod,
		heartbeatTimeout: sshKeepAliveTimeout,
		reconnectDelay:   time.Second,
	}
}

// OpenTunnel binds a new loopback port in 127.0.0.1:15432-15439 after pinned SSH verification.
func (tm *TunnelManager) OpenTunnel(req OpenTunnelRequest) (TunnelView, error) {
	return tm.openTunnel(context.Background(), req)
}

func (tm *TunnelManager) openTunnel(ctx context.Context, req OpenTunnelRequest) (TunnelView, error) {
	if bindHost := strings.TrimSpace(req.LocalBindHost); bindHost != "" {
		if _, err := security.ValidateLoopbackBind(net.JoinHostPort(bindHost, "15432")); err != nil {
			return TunnelView{}, err
		}
	}

	engine := normalizeEngine(req.Engine)
	if engine != "postgres" && engine != "mariadb" && engine != "sqlite-bridge" {
		return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "tunnel engine must be postgres, mariadb, or sqlite-bridge", nil)
	}

	pin := strings.TrimSpace(req.PinnedFingerprint)
	if pin != "" || strings.EqualFold(strings.TrimSpace(req.Transport), "loopback_test") {
		var err error
		pin, err = security.NormalizeSSHFingerprint(pin)
		if err != nil {
			return TunnelView{}, err
		}
	}
	if pin != "" && strings.TrimSpace(req.PresentedFingerprint) != "" {
		if err := security.VerifySSHFingerprintString(pin, req.PresentedFingerprint); err != nil {
			return TunnelView{}, err
		}
	}
	remoteHost := strings.TrimSpace(req.RemoteDBHost)
	if remoteHost == "" {
		remoteHost = "127.0.0.1"
	}
	remotePort := strings.TrimSpace(req.RemoteDBPort)
	if remotePort == "" {
		switch engine {
		case "postgres":
			remotePort = "5432"
		case "mariadb":
			remotePort = "3306"
		case "sqlite-bridge":
			return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "specify the remote Gashboard bridge port", nil)
		}
	}
	if !security.IsExactIntString(remotePort) {
		return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "remote_db_port must be an exact integer string", nil)
	}
	remoteTarget := net.JoinHostPort(remoteHost, remotePort)
	if _, err := security.ValidateLoopbackBind(remoteTarget); err != nil {
		return TunnelView{}, security.NewError(security.CodeDeskE501, 422, "database forwards require a private 127.0.0.1 endpoint", err)
	}

	// Validate the legacy field for existing callers. User tunnels no longer expire while idle.
	if rawTTL := strings.TrimSpace(req.IdleTTLSeconds); rawTTL != "" {
		if !security.IsExactIntString(rawTTL) {
			return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "idle_ttl_seconds must be an exact base-10 integer string", nil)
		}
		secs, convErr := strconv.Atoi(rawTTL)
		if convErr != nil || secs <= 0 || secs > 86400 {
			return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "idle_ttl_seconds must be between 1 and 86400", nil)
		}
	}

	transport := strings.ToLower(strings.TrimSpace(req.Transport))
	if transport == "" {
		transport = "ssh"
	}
	if engine == "sqlite-bridge" && transport != "ssh" {
		return TunnelView{}, security.NewError(security.CodeDeskE405, 403, "the remote SQLite bridge requires pinned SSH", nil)
	}

	var sshClient *ssh.Client
	var dialSSH func(context.Context) (*ssh.Client, error)
	sshHost := strings.TrimSpace(req.SSHHost)
	sshPort := firstNonEmpty(strings.TrimSpace(req.SSHPort), "22")
	if transport == "loopback_test" {
		if _, err := security.ValidateLoopbackBind(remoteTarget); err != nil {
			return TunnelView{}, security.NewError(security.CodeDeskE501, 422, "loopback_test transport only permits 127.0.0.1 targets (DESK-E501)", err)
		}
	} else if transport == "ssh" {
		if sshHost == "" {
			return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "ssh_host is required for SSH tunnel", nil)
		}
		port, err := strconv.ParseUint(sshPort, 10, 16)
		if err != nil || port == 0 || !security.IsExactIntString(sshPort) {
			return TunnelView{}, security.NewError(security.CodeDeskE101, 400, "ssh_port must be an integer from 1 to 65535", nil)
		}
		sshPort = strconv.FormatUint(port, 10)
		req.KnownHostsPath = strings.TrimSpace(req.KnownHostsPath)
		client, verifiedPin, dialErr := tm.connectSSH(ctx, req, sshHost, sshPort, pin)
		if dialErr != nil {
			return TunnelView{}, dialErr
		}
		pin = verifiedPin
		sshClient = client
		dialSSH = func(ctx context.Context) (*ssh.Client, error) {
			callback, err := security.NewPinnedHostKeyCallback(pin, req.KnownHostsPath)
			if err != nil {
				return nil, err
			}
			return tm.dialSSH(ctx, sshHost, sshPort, req, callback)
		}
	} else {
		return TunnelView{}, security.NewError(security.CodeDeskE101, 422, "unsupported database tunnel transport", nil)
	}

	tm.mu.Lock()
	defer tm.mu.Unlock()

	if len(tm.tunnels) >= MaxConcurrentTunnels {
		if sshClient != nil {
			_ = sshClient.Close()
		}
		return TunnelView{}, security.NewError(security.CodeDeskE409, 409, fmt.Sprintf("maximum of %d concurrent SSH database tunnels reached (DESK-E409)", MaxConcurrentTunnels), nil)
	}

	tunnelID := strings.TrimSpace(req.TunnelID)
	if tunnelID == "" {
		rnd, _ := security.RandomTokenHex(6)
		tunnelID = "tun-" + rnd
	}
	if _, exists := tm.tunnels[tunnelID]; exists {
		if sshClient != nil {
			_ = sshClient.Close()
		}
		return TunnelView{}, security.NewError(security.CodeDeskE409, 409, fmt.Sprintf("tunnel_id %q already active", tunnelID), nil)
	}

	var ln net.Listener
	var chosenPort int
	if tm.ephemeralPorts {
		cand, lErr := net.Listen("tcp", "127.0.0.1:0")
		if lErr == nil {
			ln = cand
			chosenPort = cand.Addr().(*net.TCPAddr).Port
		}
	} else {
		for p := FirstTunnelPort; p <= LastTunnelPort; p++ {
			if _, taken := tm.usedPort[p]; taken {
				continue
			}
			addr := net.JoinHostPort("127.0.0.1", strconv.Itoa(p))
			cand, lErr := net.Listen("tcp", addr)
			if lErr == nil {
				ln = cand
				chosenPort = p
				break
			}
		}
	}
	if ln == nil {
		if sshClient != nil {
			_ = sshClient.Close()
		}
		if tm.ephemeralPorts {
			return TunnelView{}, security.NewError(security.CodeDeskE409, 409, "no free ephemeral loopback port available (DESK-E409)", nil)
		}
		return TunnelView{}, security.NewError(security.CodeDeskE409, 409, "no free ports remaining in 127.0.0.1:15432-15439 (DESK-E409)", nil)
	}

	now := time.Now().UTC()
	view := TunnelView{
		TunnelID:          tunnelID,
		Engine:            engine,
		LocalBindAddr:     ln.Addr().String(),
		LocalPort:         strconv.Itoa(chosenPort),
		RemoteTarget:      remoteTarget,
		SSHHost:           sshHost,
		SSHPort:           sshPort,
		PinnedFingerprint: pin,
		Transport:         transport,
		TTLSeconds:        "0",
		Status:            "open",
		CreatedAt:         now.Format(time.RFC3339),
		LastActivityAt:    now.Format(time.RFC3339),
	}

	mt := &managedTunnel{
		view:       view,
		listener:   ln,
		remoteAddr: remoteTarget,
		closedCh:   make(chan struct{}),
		ready:      make(chan struct{}),
	}
	mt.sshClient.Store(sshClient)
	close(mt.ready)
	tm.tunnels[tunnelID] = mt
	tm.usedPort[chosenPort] = tunnelID

	go tm.serveTunnel(mt)
	if sshClient != nil {
		ctx, cancel := context.WithCancel(context.Background())
		mt.stopSSH = cancel
		go tm.monitorSSH(ctx, mt, sshClient, dialSSH)
	}
	return view, nil
}

func (tm *TunnelManager) dialSSH(ctx context.Context, host, port string, req OpenTunnelRequest, cb ssh.HostKeyCallback) (*ssh.Client, error) {
	keyPath, password := req.SSHPrivateKeyPath, req.SSHPassword
	if strings.TrimSpace(password) != "" {
		tm.redactor.Register(password)
	}
	var auths []ssh.AuthMethod
	if keyPath = strings.TrimSpace(keyPath); keyPath != "" {
		keyFile, err := os.Open(keyPath)
		if err != nil {
			return nil, security.NewError(security.CodeDeskE101, 422, "cannot open the selected SSH key file", err)
		}
		defer keyFile.Close()
		info, err := keyFile.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() > 128<<10 {
			return nil, security.NewError(security.CodeDeskE101, 422, "select a regular SSH private key file", err)
		}
		keyData, err := io.ReadAll(io.LimitReader(keyFile, (128<<10)+1))
		if err != nil || len(keyData) > 128<<10 {
			return nil, security.NewError(security.CodeDeskE101, 422, "cannot read the selected SSH key", err)
		}
		signer, err := ssh.ParsePrivateKey(keyData)
		var encrypted *ssh.PassphraseMissingError
		if errors.As(err, &encrypted) && password != "" {
			signer, err = ssh.ParsePrivateKeyWithPassphrase(keyData, []byte(password))
		}
		clear(keyData)
		if err != nil {
			return nil, security.NewError(security.CodeDeskE101, 422, "SSH key or its passphrase could not be verified", nil)
		}
		auths = append(auths, ssh.PublicKeys(signer))
		password = ""
	}
	if strings.TrimSpace(password) != "" {
		auths = append(auths, ssh.Password(password))
	}
	cfg := &ssh.ClientConfig{
		User:            firstNonEmpty(req.SSHUser, "grab"),
		Auth:            auths,
		HostKeyCallback: cb,
		Timeout:         6 * time.Second,
	}
	addr := net.JoinHostPort(host, port)
	ctx, cancel := context.WithTimeout(ctx, cfg.Timeout)
	defer cancel()
	dialer := net.Dialer{KeepAliveConfig: net.KeepAliveConfig{
		Enable: true, Idle: sshKeepAlivePeriod, Interval: sshKeepAlivePeriod,
	}}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, security.NewError(security.CodeDeskE502, 502, "pinned SSH endpoint is unreachable", err)
	}
	// Until the SSH handshake finishes, cancellation closes the socket. A live
	// session has no socket deadline and is supervised by its heartbeat instead.
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	session, channels, requests, err := ssh.NewClientConn(conn, addr, cfg)
	if !stop() && err == nil {
		err = ctx.Err()
	}
	if err != nil {
		_ = conn.Close()
		var de *security.DeskError
		if errors.As(err, &de) {
			return nil, de
		}
		if strings.Contains(err.Error(), security.CodeDeskE405) {
			return nil, security.NewError(security.CodeDeskE405, 403, err.Error(), err)
		}
		return nil, security.NewError(security.CodeDeskE502, 502, fmt.Sprintf("pinned SSH dial to %s:%s failed", host, port), err)
	}
	return ssh.NewClient(session, channels, requests), nil
}

func (tm *TunnelManager) serveTunnel(mt *managedTunnel) {
	for {
		conn, err := mt.listener.Accept()
		if err != nil {
			return
		}
		tm.mu.Lock()
		if tm.tunnels[mt.view.TunnelID] != mt {
			tm.mu.Unlock()
			_ = conn.Close()
			return
		}
		mt.touch()
		tm.mu.Unlock()
		go tm.forwardConn(mt, conn)
	}
}

func (tm *TunnelManager) forwardConn(mt *managedTunnel, localConn net.Conn) {
	defer localConn.Close()
	var remoteConn net.Conn
	var err error
	if mt.view.Transport == "ssh" {
		client, waitErr := tm.waitSSH(context.Background(), mt)
		if waitErr != nil {
			return
		}
		remoteConn, err = client.Dial("tcp", mt.remoteAddr)
	} else {
		remoteConn, err = net.DialTimeout("tcp", mt.remoteAddr, 5*time.Second)
	}
	if err != nil {
		return
	}
	defer remoteConn.Close()

	done := make(chan struct{}, 2)
	cp := func(dst io.Writer, src io.Reader) {
		_, _ = io.Copy(dst, src)
		done <- struct{}{}
	}
	go cp(remoteConn, localConn)
	go cp(localConn, remoteConn)

	select {
	case <-done:
	case <-mt.closedCh:
	}
}

// ListTunnels includes SSH tunnels while their transport reconnects.
func (tm *TunnelManager) ListTunnels() []TunnelView {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	out := make([]TunnelView, 0, len(tm.tunnels))
	for _, mt := range tm.tunnels {
		out = append(out, mt.view)
	}
	return out
}

// GetTunnel retrieves an active tunnel by ID and refreshes its activity timestamp.
func (tm *TunnelManager) GetTunnel(tunnelID string) (TunnelView, bool) {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	mt, ok := tm.tunnels[strings.TrimSpace(tunnelID)]
	if !ok {
		return TunnelView{}, false
	}
	mt.touch()
	return mt.view, true
}

// pinDial connects while holding the listener's registration lock. Once
// connected the socket belongs to this tunnel even if its port is later reused.
func (tm *TunnelManager) pinDial(mt *managedTunnel) func(context.Context, string, string) (net.Conn, error) {
	return func(ctx context.Context, _, _ string) (net.Conn, error) {
		if mt.view.Transport == "ssh" {
			if _, err := tm.waitSSH(ctx, mt); err != nil {
				return nil, err
			}
		}
		tm.mu.Lock()
		defer tm.mu.Unlock()
		if tm.tunnels[mt.view.TunnelID] != mt {
			return nil, net.ErrClosed
		}
		mt.touch()
		dialer := net.Dialer{Timeout: time.Second}
		return dialer.DialContext(ctx, "tcp4", mt.view.LocalBindAddr)
	}
}

func (tm *TunnelManager) activeTunnel(id string) *managedTunnel {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	return tm.tunnels[strings.TrimSpace(id)]
}

// CloseTunnel tears down a single SSH database tunnel cleanly.
func (tm *TunnelManager) CloseTunnel(tunnelID string) bool {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	mt, ok := tm.tunnels[strings.TrimSpace(tunnelID)]
	if !ok {
		return false
	}
	tm.closeTunnelLocked(mt)
	return true
}

// CloseAll tears down all active SSH tunnels during server Shutdown.
func (tm *TunnelManager) CloseAll() {
	tm.mu.Lock()
	defer tm.mu.Unlock()
	for _, mt := range tm.tunnels {
		tm.closeTunnelLocked(mt)
	}
}

func (mt *managedTunnel) touch() {
	mt.view.LastActivityAt = time.Now().UTC().Format(time.RFC3339)
}

func (tm *TunnelManager) closeTunnelLocked(mt *managedTunnel) {
	close(mt.closedCh)
	if mt.stopSSH != nil {
		mt.stopSSH()
	}
	_ = mt.listener.Close()
	if client := mt.sshClient.Swap(nil); client != nil {
		_ = client.Close()
	}
	mt.browsePools.close()
	portNum, _ := strconv.Atoi(mt.view.LocalPort)
	delete(tm.usedPort, portNum)
	delete(tm.tunnels, mt.view.TunnelID)
}

func normalizeEngine(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "sqlite", "sqlite3":
		return "sqlite"
	case "postgres", "postgresql":
		return "postgres"
	case "mariadb", "mysql":
		return "mariadb"
	default:
		return strings.ToLower(strings.TrimSpace(raw))
	}
}

func firstNonEmpty(vals ...string) string {
	for _, v := range vals {
		if strings.TrimSpace(v) != "" {
			return strings.TrimSpace(v)
		}
	}
	return ""
}
