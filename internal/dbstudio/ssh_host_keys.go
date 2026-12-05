package dbstudio

import (
	"context"
	"crypto/sha256"
	"fmt"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"strings"

	"groxy-desk/internal/security"

	"golang.org/x/crypto/ssh"
	"golang.org/x/crypto/ssh/knownhosts"
)

// connectSSH verifies an explicit host key or uses a persistent first-use pin.
// Only a completed SSH handshake can enroll an unknown endpoint.
func (tm *TunnelManager) connectSSH(ctx context.Context, req OpenTunnelRequest, host, port, pin string) (*ssh.Client, string, error) {
	var callback ssh.HostKeyCallback
	var err error
	var pinFile string
	switch {
	case pin != "":
		callback, err = security.NewPinnedHostKeyCallback(pin, req.KnownHostsPath)
	case req.KnownHostsPath != "":
		var verify ssh.HostKeyCallback
		verify, err = knownhosts.New(req.KnownHostsPath)
		if err != nil {
			return nil, "", security.NewError(security.CodeDeskE405, 403, "invalid pinned known_hosts file", err)
		}
		callback = func(hostname string, remote net.Addr, key ssh.PublicKey) error {
			if err := verify(hostname, remote, key); err != nil {
				return security.NewError(security.CodeDeskE405, 403, "SSH host and port do not match the pinned known_hosts entry", err)
			}
			return nil
		}
	default:
		if tm.hostKeysDir == "" {
			return nil, "", security.NewError(security.CodeDeskE405, 403, "automatic SSH host-key verification requires desktop state", nil)
		}
		tm.hostKeysMu.Lock()
		defer tm.hostKeysMu.Unlock()
		if err := os.MkdirAll(tm.hostKeysDir, 0o700); err != nil {
			return nil, "", sshTrustStoreError(err)
		}
		unlock, err := security.LockState(ctx, tm.hostKeysDir)
		if err != nil {
			return nil, "", sshTrustStoreError(err)
		}
		defer unlock()
		identity := strings.ToLower(strings.TrimSuffix(host, "."))
		if ip, err := netip.ParseAddr(identity); err == nil {
			identity = ip.Unmap().String()
		}
		keyID := sha256.Sum256([]byte(net.JoinHostPort(identity, port)))
		pinFile = filepath.Join(tm.hostKeysDir, fmt.Sprintf("%x.pin", keyID))
		stored, readErr := os.ReadFile(pinFile)
		switch {
		case readErr == nil:
			pinFile = ""
			callback, err = security.NewPinnedHostKeyCallback(string(stored), "")
		case !os.IsNotExist(readErr):
			return nil, "", sshTrustStoreError(readErr)
		}
		if err != nil {
			return nil, "", err
		}
	}
	if err != nil {
		return nil, "", err
	}
	var verified string
	client, err := tm.dialSSH(ctx, host, port, req, func(hostname string, remote net.Addr, key ssh.PublicKey) error {
		if callback != nil {
			if err := callback(hostname, remote, key); err != nil {
				return err
			}
		}
		if presented := strings.TrimSpace(req.PresentedFingerprint); presented != "" {
			if err := security.VerifySSHHostKey(presented, key); err != nil {
				return err
			}
		}
		verified = ssh.FingerprintSHA256(key)
		return nil
	})
	if err != nil {
		return nil, "", err
	}
	if pinFile != "" {
		if err := security.WriteFileAtomic(pinFile, []byte(verified), 0o600); err != nil {
			_ = client.Close()
			return nil, "", sshTrustStoreError(err)
		}
	}
	return client, verified, nil
}

func sshTrustStoreError(err error) error {
	return security.NewError(security.CodeDeskE405, 500, "cannot access the saved SSH host keys", err)
}
