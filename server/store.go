package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"path/filepath"

	_ "modernc.org/sqlite"
)

const schema = `
CREATE TABLE IF NOT EXISTS rooms (
	id TEXT PRIMARY KEY NOT NULL,
	revision INTEGER NOT NULL CHECK (revision>0),
	trip BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
	id TEXT PRIMARY KEY NOT NULL,
	room TEXT NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
	device TEXT NOT NULL,
	owner INTEGER NOT NULL CHECK (owner IN (0,1)),
	token BLOB NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS members ON devices(room);
CREATE UNIQUE INDEX IF NOT EXISTS single_owner ON devices(room) WHERE owner=1;
CREATE TABLE IF NOT EXISTS invites (
	room TEXT PRIMARY KEY NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
	digest BLOB NOT NULL UNIQUE,
	expires INTEGER NOT NULL
);`

func openStore(path string) (*sql.DB, error) {
	full, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(full, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := f.Close(); err != nil {
		return nil, err
	}
	// Connection-specific pragmas are also applied whenever the driver reconnects.
	uri := url.URL{Scheme: "file", Path: full, RawQuery: "_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)&_pragma=synchronous(FULL)"}
	db, err := sql.Open("sqlite", uri.String())
	if err != nil {
		return nil, err
	}
	// A short transaction per operation. Network reads and writes stay outside.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec("PRAGMA journal_mode=WAL;" + schema); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

func randomID(size int) string {
	b := make([]byte, size)
	rand.Read(b)
	return base64.RawURLEncoding.EncodeToString(b)
}

func digest(text string) []byte {
	d := sha256.Sum256([]byte(text))
	return d[:]
}

type member struct {
	ID     string `json:"id"`
	Device string `json:"device"`
	Owner  bool   `json:"owner"`
}

func addDevice(ctx context.Context, tx *sql.Tx, room, device string, owner bool, revision int64) (object, error) {
	token := randomID(32)
	_, err := tx.ExecContext(ctx, "INSERT INTO devices(id,room,device,owner,token) VALUES(?,?,?,?,?)",
		randomID(16), room, device, owner, digest(token))
	if err != nil {
		return nil, err
	}
	return object{"room": room, "token": token, "owner": owner, "revision": revision}, nil
}

func createRoom(ctx context.Context, tx *sql.Tx, req request) (object, error) {
	room := randomID(16)
	if _, err := tx.ExecContext(ctx, "INSERT INTO rooms(id,revision,trip) VALUES(?,1,?)", room, []byte(req.Trip)); err != nil {
		return nil, err
	}
	return addDevice(ctx, tx, room, req.Device, true, 1)
}

func joinRoom(ctx context.Context, tx *sql.Tx, req request, now int64) (object, error) {
	var room string
	// Redemption, device issuance and reading the initial snapshot must all succeed.
	err := tx.QueryRowContext(ctx, "DELETE FROM invites WHERE digest=? AND expires>? RETURNING room",
		digest(req.Invite), now).Scan(&room)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, failure{401, "invalid_invite"}
	}
	if err != nil {
		return nil, err
	}
	var rev int64
	var trip []byte
	if err := tx.QueryRowContext(ctx, "SELECT revision,trip FROM rooms WHERE id=?", room).Scan(&rev, &trip); err != nil {
		return nil, err
	}
	result, err := addDevice(ctx, tx, room, req.Device, false, rev)
	if err != nil {
		return nil, err
	}
	result["trip"] = json.RawMessage(trip)
	return result, nil
}

const inviteSeconds = 900

func execute(ctx context.Context, db *sql.DB, op string, req request, token []byte, now int64) (object, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	out, err := process(ctx, tx, op, req, token, now)
	if err != nil {
		return nil, err
	}
	return out, tx.Commit()
}

func process(ctx context.Context, tx *sql.Tx, op string, req request, token []byte, now int64) (object, error) {
	switch op {
	case create:
		return createRoom(ctx, tx, req)
	case join:
		return joinRoom(ctx, tx, req, now)
	}
	// Never trust a caller-supplied room or role. Re-check membership within the
	// transaction, so revocation and a write cannot interleave.
	var room string
	var owner bool
	err := tx.QueryRowContext(ctx, "SELECT room,owner FROM devices WHERE token=?", token).Scan(&room, &owner)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, unauthorized
	}
	if err != nil {
		return nil, err
	}
	if !owner && (op == invite || op == devices || op == revoke) {
		return nil, failure{403, "forbidden"}
	}
	switch op {
	case invite:
		code := randomID(16)
		_, err = tx.ExecContext(ctx, `INSERT INTO invites(room,digest,expires) VALUES(?,?,?)
			ON CONFLICT(room) DO UPDATE SET digest=excluded.digest, expires=excluded.expires`,
			room, digest(code), now+inviteSeconds)
		return object{"invite": code, "expiresIn": inviteSeconds}, err
	case readTrip:
		var rev int64
		if err := tx.QueryRowContext(ctx, "SELECT revision FROM rooms WHERE id=?", room).Scan(&rev); err != nil {
			return nil, err
		}
		if req.Since == rev {
			return nil, nil
		}
		var trip []byte
		err = tx.QueryRowContext(ctx, "SELECT trip FROM rooms WHERE id=?", room).Scan(&trip)
		return object{"trip": json.RawMessage(trip), "revision": rev}, err
	case writeTrip:
		// Check the same revision as the CAS, inside its transaction. Missing
		// fields from a legacy client must not erase a lock or an unlock.
		if !req.hasPlanLock {
			var previous []byte
			err = tx.QueryRowContext(ctx, "SELECT trip FROM rooms WHERE id=? AND revision=?", room, req.Revision).Scan(&previous)
			if errors.Is(err, sql.ErrNoRows) {
				return nil, failure{409, "conflict"}
			}
			if err != nil {
				return nil, err
			}
			var old map[string]json.RawMessage
			if err := json.Unmarshal(previous, &old); err != nil {
				return nil, err
			}
			if _, present := old["planLock"]; present {
				return nil, failure{409, "upgrade_required"}
			}
		}
		var rev int64
		err = tx.QueryRowContext(ctx, `UPDATE rooms SET revision=revision+1,trip=?
			WHERE id=? AND revision=? RETURNING revision`, []byte(req.Trip), room, req.Revision).Scan(&rev)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, failure{409, "conflict"}
		}
		return object{"revision": rev}, err
	case devices:
		rows, err := tx.QueryContext(ctx, "SELECT id,device,owner FROM devices WHERE room=? ORDER BY owner DESC,rowid", room)
		if err != nil {
			return nil, err
		}
		defer rows.Close()
		list := []member{}
		for rows.Next() {
			var m member
			if err := rows.Scan(&m.ID, &m.Device, &m.Owner); err != nil {
				return nil, err
			}
			list = append(list, m)
		}
		return object{"devices": list}, rows.Err()
	case revoke:
		var id string
		err = tx.QueryRowContext(ctx, "DELETE FROM devices WHERE room=? AND id=? AND owner=0 RETURNING id", room, req.ID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, failure{404, "no_guest"}
		}
		if err == nil {
			_, err = tx.ExecContext(ctx, "DELETE FROM invites WHERE room=?", room)
		}
	case leave:
		if owner {
			_, err = tx.ExecContext(ctx, "DELETE FROM rooms WHERE id=?", room)
		} else {
			_, err = tx.ExecContext(ctx, "DELETE FROM devices WHERE token=?", token)
		}
	default:
		return nil, badRequest
	}
	return object{"ok": true}, err
}
