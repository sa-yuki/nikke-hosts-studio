//go:build windows

package desktop

import (
	"bufio"
	"encoding/json"
	"os"
	"os/exec"
	"strconv"
	"syscall"
	"testing"
	"time"

	winio "github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

func TestMain(m *testing.M) {
	if RunHelper(os.Args) {
		return
	}
	os.Exit(m.Run())
}
func TestVerifiedPipeHelperRejectsUnknownCommand(t *testing.T) {
	guid, err := windows.GenerateGUID()
	if err != nil {
		t.Fatal(err)
	}
	pipe := `\\.\pipe\NikkeHostsStudio-test-` + guid.String()
	listener, err := winio.ListenPipe(pipe, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	cmd := exec.Command(os.Args[0], "--desktop-helper", pipe, strconv.Itoa(os.Getpid()))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if err = cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if cmd.ProcessState == nil {
			cmd.Process.Kill()
			cmd.Wait()
		}
	})
	type result struct {
		err   error
		reply response
	}
	done := make(chan result, 1)
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			done <- result{err: err}
			return
		}
		defer conn.Close()
		if err = checkPipePeer(conn, uint32(cmd.Process.Pid), false); err != nil {
			done <- result{err: err}
			return
		}
		conn.SetDeadline(time.Now().Add(3 * time.Second))
		if err = json.NewEncoder(conn).Encode(command{Kind: "unknown"}); err != nil {
			done <- result{err: err}
			return
		}
		scanner := bufio.NewScanner(conn)
		if !scanner.Scan() {
			done <- result{err: scanner.Err()}
			return
		}
		var reply response
		err = json.Unmarshal(scanner.Bytes(), &reply)
		done <- result{err: err, reply: reply}
	}()
	select {
	case r := <-done:
		if r.err != nil || r.reply.Error != "未知助手操作" {
			t.Fatalf("local helper response %#v", r)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("verified local helper timed out")
	}
	if err = cmd.Wait(); err == nil || cmd.ProcessState.ExitCode() != 1 {
		t.Fatalf("invalid helper request must return a failing status: %v", err)
	}
}
