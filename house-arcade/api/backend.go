package handler

import (
	arcade "ante.local/arcade"
	"net/http"
)

func Handler(w http.ResponseWriter, r *http.Request) { arcade.ServeHosted(w, r) }
