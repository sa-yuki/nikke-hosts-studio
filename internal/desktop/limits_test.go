package desktop

import (
	"net"
	"sync"
	"testing"
)

func TestLimitedConnectionReleasesPermitOnlyOnce(t *testing.T) {
	a, b := net.Pipe()
	defer b.Close()
	permits := make(chan struct{}, 1)
	permits <- struct{}{}
	c := &limitedConn{Conn: a, release: func() { <-permits }}
	var wg sync.WaitGroup
	for i := 0; i < 10; i++ {
		wg.Add(1)
		go func() { defer wg.Done(); c.Close() }()
	}
	wg.Wait()
	if len(permits) != 0 {
		t.Fatal("connection permit leaked")
	}
}
