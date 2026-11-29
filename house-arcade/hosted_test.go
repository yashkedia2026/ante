package arcade

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"
)

func hostedRequest(method, endpoint string, session *http.Cookie, origin string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "https://table.example/api/backend?endpoint="+endpoint, nil)
	if session != nil {
		r.AddCookie(session)
	}
	r.Header.Set("Origin", origin)
	w := httptest.NewRecorder()
	ServeHosted(w, r)
	return w
}
func TestHostedMissingDatabase(t *testing.T) {
	t.Setenv("DATABASE_URL", "")
	t.Setenv("POSTGRES_URL", "")
	w := hostedRequest("GET", "state", nil, "")
	if w.Code != 503 || w.Header().Get("Content-Type") != "application/json" {
		t.Fatalf("bad unavailable status %d", w.Code)
	}
}
func TestHostedSession(t *testing.T) {
	dsn := os.Getenv("ANTE_QA_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	t.Cleanup(func() {
		if hosted.app != nil {
			hosted.app.db.Close()
		}
		hosted.app = nil
		hosted.checked = time.Time{}
	})
	t.Setenv("DATABASE_URL", dsn)
	if w := hostedRequest("GET", "state", nil, ""); w.Code != 401 {
		t.Fatalf("missing guest: %d", w.Code)
	}
	if w := hostedRequest("POST", "session", nil, "https://elsewhere.example"); w.Code != 403 {
		t.Fatalf("origin: %d", w.Code)
	}
	w := hostedRequest("POST", "session", nil, "https://table.example")
	if w.Code != 201 {
		t.Fatalf("session %d", w.Code)
	}
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || !cookies[0].Secure || !cookies[0].HttpOnly {
		t.Fatal("secure host cookie required")
	}
	w = hostedRequest("GET", "state", cookies[0], "")
	var state struct{ Balance int64 }
	if err := json.NewDecoder(w.Body).Decode(&state); err != nil || w.Code != 200 || state.Balance != 100000 {
		t.Fatal("guest wallet unavailable")
	}
}
