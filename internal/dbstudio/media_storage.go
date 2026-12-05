package dbstudio

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"strings"
	"time"

	"groxy-desk/internal/security"

	"github.com/pkg/sftp"
)

func validateMediaDirectory(dir string) error {
	if dir == "/" || !path.IsAbs(dir) || path.Clean(dir) != dir || len(dir) > 1024 ||
		strings.Contains(dir, "..") || strings.ContainsAny(dir, "\\\x00\r\n") {
		return invalidCell("Enter the absolute server directory configured as GrabLab’s uploads folder.")
	}
	for _, component := range strings.Split(strings.TrimPrefix(dir, "/"), "/") {
		lower := strings.ToLower(component)
		if lower == ".git" || lower == ".ssh" || lower == ".env" || strings.HasPrefix(lower, ".env.") {
			return invalidCell("Choose GrabLab’s uploads directory outside sensitive server folders.")
		}
	}
	return nil
}

func withMediaStorage(ctx context.Context, tunnel *managedTunnel, dir string, asset mediaAsset, apply bool) error {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	client := tunnel.sshClient.Load()
	if client == nil {
		return writeFenceUnavailable("The pinned SSH connection is reconnecting.", nil)
	}
	session, err := client.NewSession()
	if err != nil {
		return writeFenceUnavailable("Could not open GrabLab’s upload storage over pinned SSH.", err)
	}
	defer session.Close()
	stop := context.AfterFunc(ctx, func() { _ = session.Close() })
	defer stop()
	sftpClient, err := openSFTP(session)
	if err == nil {
		defer sftpClient.Close()
		err = checkMediaDirectory(sftpClient, dir)
	}
	if err == nil {
		dest := path.Join(dir, asset.path)
		var exists bool
		exists, err = verifyMediaPayload(sftpClient, dest, asset)
		if err == nil && apply && !exists {
			err = stageMediaPayload(sftpClient, dir, dest, asset)
		}
	}
	if err != nil {
		return security.NewError(security.CodeGrabE401, 422, "GrabLab’s upload directory or payload could not be safely accessed. Check the configured directory and its SSH permissions.", err)
	}
	return nil
}

func checkMediaDirectory(client *sftp.Client, dir string) error {
	prefix := ""
	for _, component := range strings.Split(strings.TrimPrefix(dir, "/"), "/") {
		prefix += "/" + component
		info, err := client.Lstat(prefix)
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return fmt.Errorf("upload directory contains a link or non-directory component")
		}
	}
	canonical, err := client.RealPath(dir)
	if err != nil {
		return err
	}
	if canonical != dir {
		return fmt.Errorf("upload directory resolved to a different location")
	}
	return nil
}

func verifyMediaPayload(client *sftp.Client, name string, asset mediaAsset) (bool, error) {
	info, err := client.Lstat(name)
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !info.Mode().IsRegular() || info.Size() != int64(len(asset.payload)) {
		return false, fmt.Errorf("existing GrabLab payload is not the expected regular file")
	}
	file, err := client.Open(name)
	if err != nil {
		return false, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, int64(len(asset.payload))+1))
	if err != nil {
		return false, err
	}
	if !security.ConstantTimeEqual(security.SHA256Hex(data), asset.hash) {
		return false, fmt.Errorf("existing GrabLab payload has a different checksum")
	}
	return true, nil
}

func stageMediaPayload(client *sftp.Client, dir, dest string, asset mediaAsset) error {
	token, err := security.RandomTokenHex(16)
	if err != nil {
		return err
	}
	tmp := path.Join(dir, ".datagrab-"+token+".part")
	file, err := client.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
	if err != nil {
		return err
	}
	defer client.Remove(tmp)
	_, writeErr := io.WriteString(file, asset.payload)
	closeErr := file.Close()
	if err := errors.Join(writeErr, closeErr); err != nil {
		return err
	}
	if err := client.Chmod(tmp, 0o644); err != nil {
		return err
	}
	if err := checkMediaDirectory(client, dir); err != nil {
		return err
	}
	// SFTP's standard rename refuses to replace an existing file. Never
	// remove the final path on a failed or uncertain database commit. A retry
	// verifies and reuses the same immutable payload and filename.
	renameErr := client.Rename(tmp, dest)
	ok, verifyErr := verifyMediaPayload(client, dest, asset)
	if !ok {
		return errors.Join(renameErr, verifyErr, fmt.Errorf("the stored GrabLab upload could not be verified"))
	}
	return nil
}
