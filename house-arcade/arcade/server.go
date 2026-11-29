package arcade

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	_ "github.com/lib/pq"
)

type application struct {
	db     *sql.DB
	origin string
	paused atomic.Bool
	mu     sync.Mutex
	window time.Time
	counts map[string]int
}

func fingerprint(s string) string { sum := sha256.Sum256([]byte(s)); return hex.EncodeToString(sum[:]) }
func jsonReply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}
func problem(w http.ResponseWriter, status int, msg string) {
	jsonReply(w, status, map[string]string{"error": msg})
}
func failure(w http.ResponseWriter, err error) {
	var e rejection
	if errors.As(err, &e) {
		problem(w, 409, e.msg)
		return
	}
	log.Printf("API operation failed: %v", err)
	problem(w, 500, "The action could not be confirmed. Refresh the table to check its status.")
}
func readBody(w http.ResponseWriter, r *http.Request, data any) bool {
	if strings.Split(r.Header.Get("Content-Type"), ";")[0] != "application/json" {
		problem(w, 415, "Send a JSON request.")
		return false
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	d.DisallowUnknownFields()
	if err := d.Decode(data); err != nil || d.Decode(&struct{}{}) != io.EOF {
		problem(w, 400, "Invalid request.")
		return false
	}
	return true
}
func (app *application) identity(r *http.Request) (string, error) {
	cookie, err := r.Cookie("ante_session")
	if err != nil || len(cookie.Value) != 64 {
		return "", sql.ErrNoRows
	}
	var id string
	err = app.db.QueryRowContext(r.Context(), "SELECT id FROM players WHERE session_hash=$1 AND expires_at>now()", fingerprint(cookie.Value)).Scan(&id)
	return id, err
}
func (app *application) firstSession(w http.ResponseWriter, r *http.Request) {
	if _, err := app.identity(r); err == nil {
		jsonReply(w, 200, map[string]bool{"ready": true})
		return
	} else if !errors.Is(err, sql.ErrNoRows) {
		failure(w, err)
		return
	}
	id, err := randomID(16)
	if err != nil {
		failure(w, err)
		return
	}
	token, err := randomID(32)
	if err != nil {
		failure(w, err)
		return
	}
	tx, err := app.db.BeginTx(r.Context(), nil)
	if err != nil {
		failure(w, err)
		return
	}
	defer tx.Rollback()
	if _, err = tx.Exec("INSERT INTO pockets(id,balance) VALUES($1,0)", id); err == nil {
		_, err = tx.Exec("INSERT INTO players(id,session_hash,expires_at) VALUES($1,$2,now()+interval '30 days')", id, fingerprint(token))
	}
	if err == nil {
		err = transfer(tx, "demo-credits", id, 100000, "welcome", id)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		failure(w, err)
		return
	}
	http.SetCookie(w, &http.Cookie{Name: "ante_session", Value: token, Path: "/", MaxAge: 30 * 24 * 3600, HttpOnly: true, SameSite: http.SameSiteStrictMode, Secure: strings.HasPrefix(app.requestOrigin(r), "https://")})
	jsonReply(w, 201, map[string]bool{"ready": true})
}

var requestKey = regexp.MustCompile("^[a-zA-Z0-9-]{16,80}$")

func (app *application) api(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Method == "POST" && r.Header.Get("Origin") != app.requestOrigin(r) {
		problem(w, 403, "Request origin rejected.")
		return
	}
	addr, _, _ := net.SplitHostPort(r.RemoteAddr)
	app.mu.Lock()
	if time.Since(app.window) >= time.Minute {
		app.counts = map[string]int{}
		app.window = time.Now()
	}
	key := addr
	cap := 300
	if r.URL.Path == "/api/session" {
		key += "/session"
		cap = 30
	}
	app.counts[key]++
	over := app.counts[key] > cap
	app.mu.Unlock()
	if over {
		problem(w, 429, "Too many requests. Try again in a minute.")
		return
	}
	if r.URL.Path == "/api/session" && r.Method == "POST" {
		app.firstSession(w, r)
		return
	}
	id, err := app.identity(r)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			problem(w, 401, "Your guest session expired. Reload to open a new wallet.")
		} else {
			failure(w, err)
		}
		return
	}
	if r.URL.Path == "/api/state" && r.Method == "GET" {
		tx, err := app.db.BeginTx(r.Context(), &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
		if err != nil {
			failure(w, err)
			return
		}
		defer tx.Rollback()
		state, err := snapshot(tx, id)
		if err != nil {
			failure(w, err)
			return
		}
		jsonReply(w, 200, state)
		return
	}
	if r.Method != "POST" {
		problem(w, 405, "Method unavailable.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	tx, err := app.db.BeginTx(ctx, nil)
	if err != nil {
		failure(w, err)
		return
	}
	defer tx.Rollback()
	if err = lockPlayer(tx, id); err != nil {
		failure(w, err)
		return
	}
	switch r.URL.Path {
	case "/api/dice-deal", "/api/andar-offer":
		var req struct {
			Stake int64 `json:"stake"`
		}
		if !readBody(w, r, &req) {
			return
		}
		if req.Stake < 1 || req.Stake > 500 {
			problem(w, 400, "Choose a whole-point bet from 1 to 500.")
			return
		}
		var offer any
		if r.URL.Path == "/api/andar-offer" {
			offer, err = offerAndar(tx, id, req.Stake*100)
		} else {
			offer, err = offerDice(tx, id, req.Stake*100)
		}
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			failure(w, err)
			return
		}
		jsonReply(w, 200, offer)
	case "/api/quote":
		var req struct {
			Pattern string `json:"pattern"`
			Stake   int64  `json:"stake"`
		}
		if !readBody(w, r, &req) {
			return
		}
		rule, ok := rules[req.Pattern]
		if !ok || req.Stake < 1 || req.Stake > 500 {
			problem(w, 400, "Choose a pattern and a whole-point bet from 1 to 500.")
			return
		}
		qid, err := randomID(16)
		if err != nil {
			failure(w, err)
			return
		}
		stake := req.Stake * 100
		gross := req.Stake * 96 * rule.OneIn
		q := quote{qid, req.Pattern, rule.House, stake, gross, gross - stake, rule.OneIn, rule.Multiplier, time.Now().UTC().Add(2 * time.Minute)}
		_, err = tx.Exec(`INSERT INTO quotes(id,player_id,pattern,stake,gross,expires_at,rules_version) VALUES($1,$2,$3,$4,$5,$6,1) ON CONFLICT(player_id) DO UPDATE SET id=excluded.id,pattern=excluded.pattern,stake=excluded.stake,gross=excluded.gross,expires_at=excluded.expires_at,rules_version=1`, q.ID, id, q.Pattern, q.Stake, q.Gross, q.Expires)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			failure(w, err)
			return
		}
		jsonReply(w, 200, q)
	case "/api/action":
		var a action
		if !readBody(w, r, &a) {
			return
		}
		k := r.Header.Get("Idempotency-Key")
		if !requestKey.MatchString(k) {
			problem(w, 400, "Missing request identity.")
			return
		}
		b, _ := json.Marshal(a)
		digest := fingerprint(string(b))
		var old string
		err = tx.QueryRow("SELECT command_hash FROM requests WHERE player_id=$1 AND key=$2", id, k).Scan(&old)
		if err == nil && old != digest {
			problem(w, 409, "Request identity already used.")
			return
		}
		if errors.Is(err, sql.ErrNoRows) {
			if app.paused.Load() && (a.Kind == "place" || a.Kind == "dice-place" || a.Kind == "andar-place" || a.Kind == "deal" || a.Kind == "double" || a.Kind == "split") {
				problem(w, 503, "New bets are paused for a wallet check.")
				return
			}
			if err = perform(tx, id, a); err != nil {
				failure(w, err)
				return
			}
			if _, err = tx.Exec("INSERT INTO requests(player_id,key,command_hash) VALUES($1,$2,$3)", id, k, digest); err != nil {
				failure(w, err)
				return
			}
		} else if err != nil {
			failure(w, err)
			return
		}
		state, err := snapshot(tx, id)
		if err == nil {
			err = tx.Commit()
		}
		if err != nil {
			failure(w, err)
			return
		}
		jsonReply(w, 200, state)
	default:
		problem(w, 404, "Unknown endpoint.")
	}
}

func RunLocal() {
	origin := os.Getenv("ANTE_ORIGIN")
	if origin == "" {
		origin = "http://127.0.0.1:4317"
	}
	u, err := url.Parse(origin)
	if err != nil || u.Hostname() != "127.0.0.1" || u.Port() == "" || u.Path != "" || u.Scheme != "http" {
		log.Fatal("Use a loopback HTTP origin for the demo")
	}
	dsn := os.Getenv("DATABASE_URL")
	if dsn == "" {
		log.Fatal("DATABASE_URL required. Use npm start for the local database.")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		log.Fatal("Database configuration error")
	}
	defer db.Close()
	db.SetMaxOpenConns(12)
	if err = db.Ping(); err != nil {
		log.Fatal("PostgreSQL is unavailable")
	}
	if err = reconcile(db); err != nil {
		log.Fatal(err)
	}
	app := &application{db: db, origin: origin, counts: map[string]int{}}
	go func() {
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for range ticker.C {
			if err := reconcile(db); err != nil {
				log.Printf("Wallet checks paused new bets: %v", err)
				app.paused.Store(true)
			}
		}
	}()
	files := http.FileServer(http.Dir("dist"))
	h := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("X-Frame-Options", "DENY")
		if r.Host != u.Host {
			problem(w, 403, "Host rejected.")
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") {
			app.api(w, r)
			return
		}
		if r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "Method unavailable", 405)
			return
		}
		if r.URL.Path != "/" {
			info, err := os.Stat(filepath.Join("dist", filepath.Clean("/"+r.URL.Path)))
			if err != nil || info.IsDir() {
				http.NotFound(w, r)
				return
			}
		}
		files.ServeHTTP(w, r)
	})
	srv := http.Server{Addr: u.Host, Handler: h, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 16384}
	log.Printf("Ante is ready at %s", origin)
	log.Fatal(srv.ListenAndServe())
}
