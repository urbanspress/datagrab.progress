//go:build !windows

package security

import (
	"context"
	"errors"
	"syscall"
)

func AddressInUse(err error) bool { return errors.Is(err, syscall.EADDRINUSE) }

func LockState(context.Context, string) (func(), error) {
	return func() {}, nil
}
