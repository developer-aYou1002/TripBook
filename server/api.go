package main

import (
	"bytes"
	"crypto/subtle"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"
	"unicode/utf8"
)

const (
	health    = "GET /v1/health"
	create    = "POST /v1/create"
	join      = "POST /v1/join"
	invite    = "POST /v1/invite"
	readTrip  = "GET /v1/trip"
	writeTrip = "PUT /v1/trip"
	devices   = "GET /v1/devices"
	revoke    = "POST /v1/revoke"
	leave     = "POST /v1/leave"
	maxTrip   = 5 << 20
)

type object map[string]any

type request struct {
	ID          string          `json:"id"`
	Invite      string          `json:"invite"`
	Device      string          `json:"device"`
	Trip        json.RawMessage `json:"trip"`
	Revision    int64           `json:"revision"`
	Since       int64           `json:"-"`
	hasPlanLock bool
}

type failure struct {
	status int
	code   string
}

func (e failure) Error() string { return e.code }

var (
	unauthorized = failure{401, "unauthorized"}
	badRequest   = failure{400, "invalid_request"}
	tooLarge     = failure{413, "too_large"}
	limited      = failure{429, "rate_limited"}
)

// Small private deployment: bound total requests and simultaneous snapshots, even
// when an upstream proxy forwards every request from localhost.
type bucket struct {
	mu      sync.Mutex
	last    time.Time
	balance float64
}

func (b *bucket) take(now time.Time, perSecond float64, burst float64) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.last.IsZero() {
		b.balance = burst
	} else if now.After(b.last) {
		b.balance = min(burst, b.balance+now.Sub(b.last).Seconds()*perSecond)
	}
	b.last = now
	if b.balance < 1 {
		return false
	}
	b.balance--
	return true
}

type api struct {
	db            *sql.DB
	admin         []byte
	now           func() time.Time
	all, register bucket
	slots         chan struct{}
}

func newAPI(db *sql.DB, admin string) *api {
	return &api{db: db, admin: digest(admin), now: time.Now, slots: make(chan struct{}, 12)}
}

func (a *api) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	select {
	case a.slots <- struct{}{}:
		defer func() { <-a.slots }()
	default:
		send(w, nil, limited)
		return
	}
	out, err := a.dispatch(w, r)
	send(w, out, err)
}

func send(w http.ResponseWriter, out object, err error) {
	status := http.StatusOK
	if err != nil {
		msg, ok := err.(failure)
		if !ok {
			msg = failure{500, "storage_error"}
		}
		status = msg.status
		out = object{"error": msg.code}
		if status == 429 {
			w.Header().Set("Retry-After", "2")
		}
	} else if out == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(out)
}

func (a *api) dispatch(w http.ResponseWriter, r *http.Request) (object, error) {
	op := r.Method + " " + r.URL.Path
	now := a.now()
	if !a.all.take(now, 60, 120) {
		return nil, limited
	}
	if op != readTrip && r.URL.RawQuery != "" {
		return nil, badRequest
	}
	var token []byte
	switch op {
	case health:
		if err := a.db.PingContext(r.Context()); err != nil {
			return nil, err
		}
		return object{"service": "tripbook", "protocol": 1}, nil
	case join, create:
		if !a.register.take(now, 1, 30) {
			return nil, limited
		}
		if op == create && subtle.ConstantTimeCompare(tokenDigest(r), a.admin) != 1 {
			return nil, unauthorized
		}
	case readTrip, writeTrip, devices, invite, revoke, leave:
		token = tokenDigest(r)
		if token == nil {
			return nil, unauthorized
		}
		if op == writeTrip {
			// Reject unauthenticated uploads before reading a large request body.
			var ok bool
			err := a.db.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM devices WHERE token=?)", token).Scan(&ok)
			if err != nil {
				return nil, err
			}
			if !ok {
				return nil, unauthorized
			}
		}
	default:
		return nil, failure{404, "not_found"}
	}
	var req request
	if r.Method != http.MethodGet {
		if err := req.parse(w, r, op); err != nil {
			return nil, err
		}
	} else if op == readTrip && r.URL.RawQuery != "" {
		values, parseErr := url.ParseQuery(r.URL.RawQuery)
		n, err := strconv.ParseInt(values.Get("since"), 10, 64)
		if parseErr != nil || err != nil || n < 0 || len(values) != 1 || len(values["since"]) != 1 {
			return nil, badRequest
		}
		req.Since = n
	}
	return execute(r.Context(), a.db, op, req, token, a.now().Unix())
}

func tokenDigest(r *http.Request) []byte {
	s := r.Header.Get("Authorization")
	if len(r.Header.Values("Authorization")) != 1 || !strings.HasPrefix(s, "Bearer ") || len(s) <= 7 || len(s) > 263 {
		return nil
	}
	return digest(s[7:])
}

// Legacy payloads are opaque. A shared plan selection, when present, must
// refer to an existing plan. "none" is the only explicit unlock.
func validPlanLock(t map[string]json.RawMessage) bool {
	var kind, key string
	if json.Unmarshal(t["kind"], &kind) != nil || json.Unmarshal(t["planLock"], &key) != nil {
		return false
	}
	if kind == "nanao" {
		return key == "none" || key == "A" || key == "B"
	}
	var plans []json.RawMessage
	if kind != "custom" || json.Unmarshal(t["plans"], &plans) != nil || len(plans) < 1 || len(plans) > 8 {
		return false
	}
	if key == "none" {
		return true
	}
	if len(key) != 1 || key[0] < '0' || key[0] > '7' || len(plans) < 2 {
		return false
	}
	i := int(key[0] - '0')
	return i < len(plans) && plans[i][0] == '{'
}

func (req *request) parse(w http.ResponseWriter, r *http.Request, op string) error {
	if h := r.Header.Get("Content-Type"); h != "" {
		mt, _, err := mime.ParseMediaType(h)
		if err != nil || mt != "application/json" {
			return badRequest
		}
	}
	var limit int64 = 4096
	if op == create || op == writeTrip {
		limit = 6 << 20
	}
	if r.ContentLength > limit {
		return tooLarge
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			return tooLarge
		}
		return badRequest
	}
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 && (op == invite || op == leave) {
		return nil
	}
	if len(raw) == 0 || raw[0] != '{' || !utf8.Valid(raw) {
		return badRequest
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if decoder.Decode(req) != nil || decoder.Decode(new(any)) != io.EOF {
		return badRequest
	}
	if op == create || op == join {
		req.Device = strings.TrimSpace(req.Device)
		if req.Device == "" || utf8.RuneCountInString(req.Device) > 64 || strings.IndexFunc(req.Device, unicode.IsControl) >= 0 {
			return badRequest
		}
	}
	if op == create || op == writeTrip {
		if len(req.Trip) > maxTrip {
			return tooLarge
		}
		var trip map[string]json.RawMessage
		if json.Unmarshal(req.Trip, &trip) != nil || trip == nil {
			return badRequest
		}
		_, req.hasPlanLock = trip["planLock"]
		if req.hasPlanLock && !validPlanLock(trip) {
			return badRequest
		}
	}
	if op == revoke && req.ID == "" || op == writeTrip && req.Revision < 1 {
		return badRequest
	}
	return nil
}
