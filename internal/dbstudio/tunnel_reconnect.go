package dbstudio

import (
	"context"
	"net"
	"time"

	"golang.org/x/crypto/ssh"
)

func (tm *TunnelManager) waitSSH(ctx context.Context, mt *managedTunnel) (*ssh.Client, error) {
	for {
		tm.mu.Lock()
		client, ready := mt.sshClient.Load(), mt.ready
		tm.mu.Unlock()
		if client != nil {
			return client, nil
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-mt.closedCh:
			return nil, net.ErrClosed
		case <-ready:
		}
	}
}

func (tm *TunnelManager) monitorSSH(ctx context.Context, mt *managedTunnel, client *ssh.Client, dial func(context.Context) (*ssh.Client, error)) {
	for {
		tm.heartbeat(ctx, client)
		tm.mu.Lock()
		if ctx.Err() != nil {
			tm.mu.Unlock()
			return
		}
		mt.sshClient.Store(nil)
		mt.ready = make(chan struct{})
		tm.mu.Unlock()
		_ = client.Close()
		mt.browsePools.discardIdleConnections()

		client = tm.reconnectSSH(ctx, dial)
		tm.mu.Lock()
		if ctx.Err() != nil {
			tm.mu.Unlock()
			if client != nil {
				_ = client.Close()
			}
			return
		}
		if client == nil {
			tm.closeTunnelLocked(mt)
			tm.mu.Unlock()
			return
		}
		mt.sshClient.Store(client)
		mt.touch()
		close(mt.ready)
		tm.mu.Unlock()
	}
}

func (tm *TunnelManager) heartbeat(ctx context.Context, client *ssh.Client) {
	done := make(chan struct{})
	go func() {
		_ = client.Wait()
		close(done)
	}()
	ticker := time.NewTicker(tm.heartbeatPeriod)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-done:
			return
		case <-ticker.C:
		}
		reply := make(chan error, 1)
		go func() {
			// Even an SSH failure reply confirms that the server is reachable.
			_, _, err := client.SendRequest("keepalive@openssh.com", true, nil)
			reply <- err
		}()
		timeout := time.NewTimer(tm.heartbeatTimeout)
		var live bool
		select {
		case err := <-reply:
			live = err == nil
		case <-timeout.C:
		case <-ctx.Done():
		case <-done:
		}
		timeout.Stop()
		if !live {
			return
		}
	}
}

func (tm *TunnelManager) reconnectSSH(ctx context.Context, dial func(context.Context) (*ssh.Client, error)) *ssh.Client {
	for attempt := 0; attempt < sshReconnectAttempts && ctx.Err() == nil; attempt++ {
		if attempt > 0 {
			select {
			case <-ctx.Done():
				return nil
			case <-time.After(time.Duration(attempt) * tm.reconnectDelay):
			}
		}
		client, err := dial(ctx)
		if err == nil {
			return client
		}
	}
	return nil
}
