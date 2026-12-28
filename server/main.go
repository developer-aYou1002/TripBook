// TripBook private synchronizer. TLS terminates at a reverse proxy on this host.
package main

import (
	"context"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"syscall"
	"time"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	admin := os.Getenv("TRIPBOOK_ADMIN")
	if !regexp.MustCompile(`^[a-zA-Z0-9_-]{32,256}$`).MatchString(admin) {
		return errors.New("set TRIPBOOK_ADMIN to a random 32–256 character secret using A-Z, a-z, 0-9, - or _")
	}
	port := 8787
	if raw := os.Getenv("TRIPBOOK_PORT"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 65535 {
			return errors.New("invalid TRIPBOOK_PORT")
		}
		port = n
	}
	path := os.Getenv("TRIPBOOK_DB")
	if path == "" {
		path = "tripbook.db"
	}
	db, err := openStore(path)
	if err != nil {
		return errors.New("cannot open TripBook database, check TRIPBOOK_DB and file permissions")
	}
	defer db.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	listener, err := net.Listen("tcp4", "127.0.0.1:"+strconv.Itoa(port))
	if err != nil {
		return err
	}
	server := &http.Server{
		Handler:           newAPI(db, admin),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      40 * time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    8192,
		// Do not allow raw request details into the service journal.
		ErrorLog: log.New(io.Discard, "", 0),
	}
	halted := make(chan error, 1)
	go func() { halted <- server.Serve(listener) }()
	log.Printf("TripBook protocol 1 listening on %s", listener.Addr())
	select {
	case err := <-halted:
		return err
	case <-ctx.Done():
		deadline, cancel := context.WithTimeout(context.Background(), 42*time.Second)
		defer cancel()
		return server.Shutdown(deadline)
	}
}
