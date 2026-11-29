package arcade

import (
	"database/sql"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// On Vercel the HTTPS edge supplies the request host. Cookies stay host-only.
func (app *application) requestOrigin(r *http.Request) string {
	if app.origin != "" {
		return app.origin
	}
	return "https://" + r.Host
}

var hosted struct {
	sync.Mutex
	app     *application
	checked time.Time
}

func hostedApp() (*application, error) {
	hosted.Lock()
	defer hosted.Unlock()
	if hosted.app == nil {
		dsn := os.Getenv("DATABASE_URL")
		if dsn == "" {
			dsn = os.Getenv("POSTGRES_URL")
		}
		if dsn == "" {
			return nil, refuse("The hosted wallet database is not configured.")
		}
		db, err := sql.Open("postgres", dsn)
		if err != nil {
			return nil, refuse("The hosted wallet database configuration is invalid.")
		}
		db.SetMaxOpenConns(3)
		db.SetMaxIdleConns(1)
		db.SetConnMaxIdleTime(time.Minute)
		hosted.app = &application{db: db, counts: map[string]int{}}
	}
	if time.Since(hosted.checked) > time.Minute {
		if err := reconcile(hosted.app.db); err != nil {
			return nil, refuse("The wallet database is unavailable or needs its schema initialized.")
		}
		hosted.checked = time.Now()
	}
	return hosted.app, nil
}

func ServeHosted(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	route := strings.TrimPrefix(r.URL.Path, "/api/")
	if route == "backend" {
		route = r.URL.Query().Get("endpoint")
	}
	switch route {
	case "session", "state", "quote", "action", "dice-deal", "andar-offer":
	default:
		problem(w, 404, "Unknown endpoint.")
		return
	}
	app, err := hostedApp()
	if err != nil {
		problem(w, 503, err.Error())
		return
	}
	// The local router and its ownership, origin and transaction checks serve both deployments.
	req := r.Clone(r.Context())
	req.URL.Path = "/api/" + route
	app.api(w, req)
}
