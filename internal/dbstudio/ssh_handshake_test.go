package dbstudio

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"sync/atomic"
	"testing"
	"time"

	"groxy-desk/internal/security"
	"groxy-desk/internal/testfixture"

	"github.com/jackc/pgx/v5/pgproto3"
	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

func pinnedSSHFixture(t *testing.T, destinationPort uint32, respond func(ssh.Channel)) (OpenTunnelRequest, func(string)) {
	t.Helper()
	endpoint, writeKnown := testfixture.PinnedSSH(t, destinationPort, respond)
	request := OpenTunnelRequest{
		Engine: "postgres", SSHHost: "127.0.0.1", SSHPort: endpoint.Port, KnownHostsPath: endpoint.KnownHosts,
		PinnedFingerprint: endpoint.Fingerprint, RemoteDBPort: strconv.FormatUint(uint64(destinationPort), 10),
	}
	return request, writeKnown
}

func TestAutomaticSSHHostKeyPersistsAndRejectsChanges(t *testing.T) {
	newConfig := func() (*ssh.ServerConfig, string) {
		t.Helper()
		_, private, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			t.Fatal(err)
		}
		signer, err := ssh.NewSignerFromKey(private)
		if err != nil {
			t.Fatal(err)
		}
		config := &ssh.ServerConfig{NoClientAuth: true}
		config.AddHostKey(signer)
		return config, ssh.FingerprintSHA256(signer.PublicKey())
	}
	original, fingerprint := newConfig()
	replacement, _ := newConfig()
	var config atomic.Pointer[ssh.ServerConfig]
	config.Store(original)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = listener.Close() })
	go func() {
		for {
			raw, err := listener.Accept()
			if err != nil {
				return
			}
			go func(conf *ssh.ServerConfig) {
				defer raw.Close()
				conn, _, requests, err := ssh.NewServerConn(raw, conf)
				if err == nil {
					defer conn.Close()
					ssh.DiscardRequests(requests)
				}
			}(config.Load())
		}
	}()
	host, port, err := net.SplitHostPort(listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	stateDir := t.TempDir()
	request := OpenTunnelRequest{Engine: "postgres", SSHHost: host, SSHPort: port}
	open := func() (TunnelView, error) {
		t.Helper()
		m := NewManager(t.TempDir(), nil, nil)
		defer m.CloseAll()
		store, err := NewConnectionStore(stateDir, m.redactor)
		if err != nil {
			t.Fatal(err)
		}
		m.SetConnections(store)
		return m.Tunnels().OpenTunnel(request)
	}
	for range 2 {
		if view, err := open(); err != nil || view.PinnedFingerprint != fingerprint {
			t.Fatalf("automatic host-key verification: %+v, %v", view, err)
		}
	}
	config.Store(replacement)
	var deskErr *security.DeskError
	if _, err := open(); !errors.As(err, &deskErr) || deskErr.Code != security.CodeDeskE405 {
		t.Fatalf("expected changed host key to be rejected, got %v", err)
	}
}

func TestDatabaseTunnelKeepsIdleSessionAndPoolAcrossSSHReconnect(t *testing.T) {
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := ssh.NewSignerFromKey(private)
	if err != nil {
		t.Fatal(err)
	}
	config := &ssh.ServerConfig{NoClientAuth: true}
	config.AddHostKey(signer)
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	accepted := make(chan net.Conn)
	permits := make(chan bool)
	heartbeats := make(chan net.Conn, 64)
	var dropReplies atomic.Bool
	go func() {
		for {
			raw, err := listener.Accept()
			if err != nil {
				return
			}
			select {
			case accepted <- raw:
			case <-ctx.Done():
				_ = raw.Close()
				return
			}
			select {
			case allow := <-permits:
				if allow {
					go serveReconnectDB(raw, config, heartbeats, &dropReplies)
				} else {
					_ = raw.Close()
				}
			case <-ctx.Done():
				_ = raw.Close()
				return
			}
		}
	}()
	receive := func(sockets <-chan net.Conn) net.Conn {
		t.Helper()
		select {
		case conn := <-sockets:
			return conn
		case <-ctx.Done():
			t.Fatal("timed out waiting for SSH connection or keepalive")
			return nil
		}
	}
	knownHosts := filepath.Join(t.TempDir(), "known_hosts")
	line := knownhosts.Line([]string{listener.Addr().String()}, signer.PublicKey()) + "\n"
	if err := os.WriteFile(knownHosts, []byte(line), 0600); err != nil {
		t.Fatal(err)
	}
	m := NewManager(t.TempDir(), nil, nil)
	defer m.CloseAll()
	tm := m.Tunnels()
	tm.heartbeatPeriod = 30 * time.Millisecond
	tm.heartbeatTimeout = 300 * time.Millisecond
	tm.reconnectDelay = 20 * time.Millisecond
	host, port, err := net.SplitHostPort(listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	opened := make(chan error, 1)
	var view TunnelView
	go func() {
		var err error
		view, err = tm.OpenTunnel(OpenTunnelRequest{
			Engine: "postgres", SSHHost: host, SSHPort: port, IdleTTLSeconds: "1",
			KnownHostsPath: knownHosts, PinnedFingerprint: ssh.FingerprintSHA256(signer.PublicKey()),
		})
		opened <- err
	}()
	var first net.Conn
	select {
	case first = <-accepted:
	case err := <-opened:
		t.Fatalf("opening SSH tunnel before TCP accept: %v", err)
	case <-ctx.Done():
		t.Fatal("timed out waiting for initial SSH connection")
	}
	permits <- true
	if err := <-opened; err != nil {
		t.Fatal(err)
	}
	target := TargetSpec{Engine: "postgres", TunnelID: view.TunnelID, DBName: "test"}
	db, _, _, release, err := m.acquireBrowseTarget(target)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("initial pool ping: %v", err)
	}
	connectedSince := time.Now()
	for time.Since(connectedSince) < 1100*time.Millisecond {
		if receive(heartbeats) != first {
			t.Fatal("SSH connection changed during an idle period")
		}
	}
	if got := db.Stats().Idle; got != 1 {
		t.Fatalf("SQL pool retained %d idle connections, want 1", got)
	}
	if err := first.Close(); err != nil {
		t.Fatal(err)
	}
	second := receive(accepted)
	assertConnected := func() {
		t.Helper()
		listed := tm.ListTunnels()
		if len(listed) != 1 || listed[0].TunnelID != view.TunnelID || listed[0].LocalBindAddr != view.LocalBindAddr || listed[0].Status != "open" {
			t.Fatalf("connection changed while SSH recovered: %+v", listed)
		}
	}
	assertConnected()
	if got := db.Stats().Idle; got != 0 {
		t.Fatalf("recovery retained %d stale idle SQL connections", got)
	}
	permits <- true
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("existing pool did not redial through recovered SSH: %v", err)
	}
	assertConnected()
	for receive(heartbeats) != second {
		// Discard any heartbeat queued on the previous transport.
	}
	dropReplies.Store(true)
	third := receive(accepted)
	assertConnected()
	dropReplies.Store(false)
	permits <- true
	if err := db.PingContext(ctx); err != nil {
		t.Fatalf("existing pool did not recover after a missed heartbeat: %v", err)
	}
	assertConnected()
	_ = third.Close()
	for range sshReconnectAttempts {
		_ = receive(accepted)
		assertConnected()
		permits <- false
	}
	tunnel := tm.activeTunnel(view.TunnelID)
	if tunnel != nil {
		select {
		case <-tunnel.closedCh:
		case <-ctx.Done():
			t.Fatal("failed retries did not close the tunnel")
		}
	}
	if listed := tm.ListTunnels(); len(listed) != 0 {
		t.Fatalf("failed tunnel is still listed: %+v", listed)
	}
}

func serveReconnectDB(raw net.Conn, config *ssh.ServerConfig, heartbeats chan<- net.Conn, dropReplies *atomic.Bool) {
	defer raw.Close()
	server, channels, requests, err := ssh.NewServerConn(raw, config)
	if err != nil {
		return
	}
	defer server.Close()
	go func() {
		for request := range requests {
			if dropReplies.Load() {
				continue
			}
			// OpenSSH can return a negative reply to a client keepalive.
			if request.Reply(false, nil) == nil && request.Type == "keepalive@openssh.com" && request.WantReply {
				select {
				case heartbeats <- raw:
				default:
				}
			}
		}
	}()
	for channel := range channels {
		if channel.ChannelType() != "direct-tcpip" {
			_ = channel.Reject(ssh.Prohibited, "only database forwards are supported")
			continue
		}
		stream, requests, err := channel.Accept()
		if err != nil {
			return
		}
		go ssh.DiscardRequests(requests)
		go func() {
			defer stream.Close()
			pg := pgproto3.NewBackend(stream, stream)
			if _, err := pg.ReceiveStartupMessage(); err != nil {
				return
			}
			pg.Send(&pgproto3.AuthenticationOk{})
			pg.Send(&pgproto3.ReadyForQuery{TxStatus: 'I'})
			for pg.Flush() == nil {
				message, err := pg.Receive()
				if _, ok := message.(*pgproto3.Query); !ok || err != nil {
					return
				}
				pg.Send(&pgproto3.EmptyQueryResponse{})
				pg.Send(&pgproto3.ReadyForQuery{TxStatus: 'I'})
			}
		}()
	}
}

func TestDatabaseTunnelChecksKnownHostAndPinInHandshake(t *testing.T) {
	request, writeKnown := pinnedSSHFixture(t, 5432, func(tunnel ssh.Channel) {
		_, _ = tunnel.Write([]byte("ready"))
	})
	writeKnown(net.JoinHostPort("127.0.0.1", "22"))
	tm := NewTunnelManager(nil)
	defer tm.CloseAll()
	if _, err := tm.OpenTunnel(request); security.ErrorCode(err, "") != security.CodeDeskE405 {
		t.Fatalf("SSH port mismatch returned %v", err)
	}
	writeKnown(net.JoinHostPort(request.SSHHost, request.SSHPort))
	wrong := request
	_, other, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	otherKey, err := ssh.NewPublicKey(other.Public())
	if err != nil {
		t.Fatal(err)
	}
	wrong.PinnedFingerprint = ssh.FingerprintSHA256(otherKey)
	if _, err := tm.OpenTunnel(wrong); security.ErrorCode(err, "") != security.CodeDeskE405 {
		t.Fatalf("SSH fingerprint mismatch returned %v", err)
	}
	view, err := tm.OpenTunnel(request)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := net.DialTimeout("tcp4", view.LocalBindAddr, 2*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	var received [5]byte
	n, err := io.ReadFull(conn, received[:])
	if err != nil || string(received[:n]) != "ready" {
		t.Fatalf("SSH forward read %q, %v", received[:n], err)
	}
}
