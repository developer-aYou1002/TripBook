package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

const adminForTest = "this_admin_exists_only_in_local_tests"
const tripForTest = `{"device":"手机甲","trip":{"kind":"custom","title":"南澳","bills":[]}}`

func testAPI(t *testing.T, path string) *api {
	t.Helper()
	if path == "" {
		path = filepath.Join(t.TempDir(), "含 空格.db")
	}
	db, err := openStore(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return newAPI(db, adminForTest)
}

func call(api http.Handler, op, token, data string) *httptest.ResponseRecorder {
	method, path, _ := strings.Cut(op, " ")
	req := httptest.NewRequest(method, path, strings.NewReader(data))
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	if data != "" {
		req.Header.Set("Content-Type", "application/json; charset=utf-8")
	}
	rec := httptest.NewRecorder()
	api.ServeHTTP(rec, req)
	return rec
}

func must(t *testing.T, a *api, op, token, data string, status int) object {
	t.Helper()
	w := call(a, op, token, data)
	if w.Code != status || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("%s returned %d, expected %d with no-store", op, w.Code, status)
	}
	if status == 204 {
		if w.Body.Len() != 0 {
			t.Fatal("unexpected response body")
		}
		return nil
	}
	var obj object
	if err := json.Unmarshal(w.Body.Bytes(), &obj); err != nil {
		t.Fatal(err)
	}
	if status >= 400 && (len(obj) != 1 || obj["error"] == nil) {
		t.Fatal("unexpected error detail")
	}
	return obj
}

func newRoom(t *testing.T, a *api) string {
	t.Helper()
	obj := must(t, a, create, adminForTest, tripForTest, 200)
	if obj["owner"] != true || obj["revision"] != float64(1) || obj["room"] == "" {
		t.Fatal("invalid create reply")
	}
	return obj["token"].(string)
}

func inviteBody(t *testing.T, a *api, token string) string {
	t.Helper()
	obj := must(t, a, invite, token, "{}", 200)
	code := obj["invite"].(string)
	if len(code) != 22 || obj["expiresIn"] != float64(900) {
		t.Fatal("invitation protocol")
	}
	return `{"device":"手机乙","invite":"` + code + `"}`
}

func TestPrivateSync(t *testing.T) {
	path := filepath.Join(t.TempDir(), "test.db")
	a := testAPI(t, path)
	meta := must(t, a, health, "", "", 200)
	if meta["protocol"] != float64(1) || meta["service"] != "tripbook" {
		t.Fatal("health protocol")
	}
	must(t, a, create, "incorrect", tripForTest, 401)
	must(t, a, readTrip, adminForTest, "", 401)
	must(t, a, devices, "", "", 401)
	must(t, a, "POST /v1/unknown", "", "{}", 404)
	owner := newRoom(t, a)
	code := inviteBody(t, a, owner)
	joined := must(t, a, join, "", code, 200)
	guest := joined["token"].(string)
	if joined["owner"] != false || joined["trip"].(map[string]any)["title"] != "南澳" || guest == owner {
		t.Fatal("guest did not receive a separate identity and the existing trip")
	}
	must(t, a, join, "", code, 401)
	must(t, a, invite, guest, "{}", 403)
	must(t, a, devices, guest, "", 403)
	must(t, a, revoke, guest, `{"id":"x"}`, 403)
	must(t, a, readTrip+"?since=1", owner, "", 204)
	body := `{"revision":1,"trip":{"kind":"custom","title":"旅行🌊","bills":[{"cents":1234}]}}`
	pushed := must(t, a, writeTrip, guest, body, 200)
	if pushed["revision"] != float64(2) {
		t.Fatal("revision not incremented")
	}
	must(t, a, writeTrip, owner, body, 409)
	if err := a.db.Close(); err != nil {
		t.Fatal(err)
	}
	a = testAPI(t, path)
	seen := must(t, a, readTrip+"?since=1", owner, "", 200)
	if seen["revision"] != float64(2) || seen["trip"].(map[string]any)["title"] != "旅行🌊" {
		t.Fatal("data not durable")
	}
	must(t, a, readTrip+"?since=2", guest, "", 204)
	list := must(t, a, devices, owner, "", 200)["devices"].([]any)
	if len(list) != 2 {
		t.Fatal("missing devices")
	}
	for i, entry := range list {
		m := entry.(map[string]any)
		if len(m) != 3 || m["owner"] != (i == 0) || m["device"] == nil {
			t.Fatal("invalid device data")
		}
	}
	rm := func(i int) string { return `{"id":"` + list[i].(map[string]any)["id"].(string) + `"}` }
	another := newRoom(t, a)
	must(t, a, revoke, another, rm(1), 404)
	must(t, a, revoke, owner, rm(0), 404)
	pending := inviteBody(t, a, owner)
	must(t, a, revoke, owner, rm(1), 200)
	must(t, a, join, "", pending, 401)
	must(t, a, readTrip, guest, "", 401)
	must(t, a, writeTrip, guest, body, 401)
	must(t, a, leave, guest, "{}", 401)
	guest = must(t, a, join, "", inviteBody(t, a, owner), 200)["token"].(string)
	must(t, a, leave, guest, "{}", 200)
	must(t, a, readTrip, guest, "", 401)
	guest = must(t, a, join, "", inviteBody(t, a, owner), 200)["token"].(string)
	pending = inviteBody(t, a, owner)
	must(t, a, leave, owner, "{}", 200)
	must(t, a, join, "", pending, 401)
	must(t, a, readTrip, guest, "", 401)
	must(t, a, readTrip, owner, "", 401)
	must(t, a, readTrip+"?since=1", another, "", 204)
	var n int
	if err := a.db.QueryRow("SELECT (SELECT count(*) FROM rooms)+(SELECT count(*) FROM devices)+(SELECT count(*) FROM invites)").Scan(&n); err != nil || n != 2 {
		t.Fatalf("expected one isolated room and one member, got %d, %v", n, err)
	}
}

func TestExpireReplaceRollback(t *testing.T) {
	a := testAPI(t, "")
	now := time.Unix(1800000000, 0)
	a.now = func() time.Time { return now }
	owner := newRoom(t, a)
	first, second := inviteBody(t, a, owner), inviteBody(t, a, owner)
	must(t, a, join, "", first, 401)
	now = now.Add(900 * time.Second)
	must(t, a, join, "", second, 401)
	fresh := inviteBody(t, a, owner)
	if _, err := a.db.Exec(`CREATE TRIGGER reject BEFORE INSERT ON devices BEGIN SELECT RAISE(ABORT,'cannot add'); END`); err != nil {
		t.Fatal(err)
	}
	must(t, a, join, "", fresh, 500)
	if _, err := a.db.Exec("DROP TRIGGER reject"); err != nil {
		t.Fatal(err)
	}
	must(t, a, join, "", fresh, 200)
}

func TestConcurrentRedemptionAndWrite(t *testing.T) {
	a := testAPI(t, "")
	owner := newRoom(t, a)
	parallel := func(op, token, data string, rejected int) {
		const n = 10
		ch := make(chan int, n)
		var group sync.WaitGroup
		start := make(chan struct{})
		for range n {
			group.Go(func() { <-start; ch <- call(a, op, token, data).Code })
		}
		close(start)
		group.Wait()
		close(ch)
		status := map[int]int{}
		for code := range ch {
			status[code]++
		}
		if status[200] != 1 || status[rejected] != n-1 {
			t.Fatalf("%s: %v", op, status)
		}
	}
	parallel(join, "", inviteBody(t, a, owner), 401)
	parallel(writeTrip, owner, `{"trip":{"kind":"nanao"},"revision":1}`, 409)
	must(t, a, readTrip+"?since=2", owner, "", 204)
}

func TestBoundsAndPayload(t *testing.T) {
	a := testAPI(t, "")
	for _, body := range []string{"", "null", tripForTest + "{}", `{"device":"","trip":{}}`, `{"device":"A","trip":[]}`, `{"device":"A","trip":null}`, `{"device":"A","extra":1,"trip":{}}`} {
		must(t, a, create, adminForTest, body, 400)
	}
	owner := newRoom(t, a)
	must(t, a, readTrip+"?since=-1", owner, "", 400)
	must(t, a, readTrip+"?token=secret", owner, "", 400)
	must(t, a, readTrip+"?since=1&since=2", owner, "", 400)
	must(t, a, readTrip+"?token=secret", "", "", 401)
	must(t, a, writeTrip, owner, `{"revision":0,"trip":{}}`, 400)
	prefix, suffix := `{"title":"`, `"}`
	text := strings.Repeat("x", maxTrip-len(prefix)-len(suffix))
	jsonTrip := func(extra string) string { return `{"revision":1,"trip":` + prefix + text + extra + suffix + "}" }
	must(t, a, writeTrip, owner, jsonTrip("x"), 413)
	must(t, a, writeTrip, owner, jsonTrip(""), 200)
	got := call(a, readTrip, owner, "")
	if got.Code != 200 || !bytes.Contains(got.Body.Bytes(), []byte(text)) {
		t.Fatal("5MiB trip truncated")
	}
}

func TestRegistrationLimit(t *testing.T) {
	a := testAPI(t, "")
	now := time.Unix(1800000000, 0)
	a.now = func() time.Time { return now }
	for range 30 {
		must(t, a, create, "wrong", tripForTest, 401)
	}
	must(t, a, create, "wrong", tripForTest, 429)
	must(t, a, health, "", "", 200)
	now = now.Add(2 * time.Second)
	newRoom(t, a)
}

func TestSharedPlanLock(t *testing.T) {
	a := testAPI(t, "")
	token := newRoom(t, a)
	legacy := `{"kind":"custom","plans":[{},{}]}`
	body := func(rev, trip string) string {
		return `{"revision":` + rev + `,"trip":` + trip + `}`
	}
	for _, key := range []string{`"A"`, `"2"`, `"01"`, `1`, `null`, `false`} {
		must(t, a, writeTrip, token, body("1", `{"kind":"custom","plans":[{},{}],"planLock":`+key+`}`), 400)
	}
	must(t, a, create, adminForTest, `{"device":"甲","trip":{"kind":"nanao","planLock":"1"}}`, 400)
	must(t, a, create, adminForTest, `{"device":"甲","trip":{"kind":"nanao","planLock":"B"}}`, 200)
	must(t, a, writeTrip, token, body("1", `{"kind":"custom","plans":[{}],"planLock":"0"}`), 400)
	must(t, a, writeTrip, token, body("1", `{"kind":"custom","plans":[{},{}],"planLock":"1"}`), 200)
	joined := must(t, a, join, "", inviteBody(t, a, token), 200)
	if joined["trip"].(map[string]any)["planLock"] != "1" {
		t.Fatal("join lost selection")
	}
	if must(t, a, writeTrip, token, body("1", legacy), 409)["error"] != "conflict" ||
		must(t, a, writeTrip, token, body("2", legacy), 409)["error"] != "upgrade_required" {
		t.Fatal("legacy write error")
	}
	must(t, a, writeTrip, joined["token"].(string), body("2", `{"kind":"custom","plans":[{}],"planLock":"none"}`), 200)
	must(t, a, writeTrip, token, body("3", legacy), 409)
	latest := must(t, a, readTrip, token, "", 200)
	if latest["revision"] != float64(3) || latest["trip"].(map[string]any)["planLock"] != "none" {
		t.Fatal("unlock was overwritten")
	}
}
