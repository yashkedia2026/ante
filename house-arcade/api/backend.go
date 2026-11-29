package handler

import (
	"net/http"

	"ante.local/arcade/arcade"
)

func Handler(w http.ResponseWriter, r *http.Request) { arcade.ServeHosted(w, r) }
