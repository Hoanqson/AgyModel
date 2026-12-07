package server

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"

	"agymodel/internal/config"
	"agymodel/internal/proxypool"
)

// proxySettings builds the pool settings for this server. Loopback and private
// upstreams bypass the proxy so local runtimes (Ollama, LM Studio, LAN hosts)
// never depend on a remote tunnel. Use the test hook to route them.
func proxySettings(headerTimeout time.Duration) proxypool.Settings {
	return proxypool.Settings{
		HeaderTimeout:   headerTimeout,
		ConnectTimeout:  20 * time.Second,
		IdleConnTimeout: 90 * time.Second,
	}
}

// proxyEntries maps persisted config into pool entries.
func proxyEntries(cfg config.Config) []proxypool.Entry {
	out := make([]proxypool.Entry, 0, len(cfg.Proxies))
	for _, p := range cfg.Proxies {
		out = append(out, proxypool.Entry{
			ID:      p.ID,
			Label:   p.Label,
			URL:     p.URL,
			Enabled: p.Enabled,
		})
	}
	return out
}

// autoDisableProxy persists the "this proxy is dead" decision so rotation stops
// retrying it across restarts. It never disables the last remaining proxy.
func (s *Server) autoDisableProxy(id, reason string) {
	cfg := s.store.Get()
	changed := false
	remaining := 0
	for i := range cfg.Proxies {
		if cfg.Proxies[i].Enabled && cfg.Proxies[i].ID != id {
			remaining++
		}
	}
	if remaining == 0 {
		return // keep the final proxy enabled so the user can see/test it
	}
	for i := range cfg.Proxies {
		if cfg.Proxies[i].ID == id && cfg.Proxies[i].Enabled {
			cfg.Proxies[i].Enabled = false
			if cfg.Proxies[i].Notes == "" || !strings.HasPrefix(cfg.Proxies[i].Notes, "auto-disabled") {
				cfg.Proxies[i].Notes = "auto-disabled: " + reason
			}
			changed = true
		}
	}
	if !changed {
		return
	}
	_ = s.store.Save(cfg)
}

type proxyTestReq struct {
	ID  string `json:"id"`
	URL string `json:"url"`
}

// handleProxies serves GET (list) and PUT (replace whole proxy list + master switch).
func (s *Server) handleProxies(w http.ResponseWriter, r *http.Request) {
	switch r.Method {
	case http.MethodGet:
		s.writeProxyList(w)
	case http.MethodPut, http.MethodPost:
		var incoming struct {
			Enabled *bool                 `json:"enabled"`
			Proxies *[]config.ProxyConfig `json:"proxies"`
		}
		if err := json.NewDecoder(io.LimitReader(r.Body, 512*1024)).Decode(&incoming); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON: " + err.Error()})
			return
		}
		cfg := s.store.Get()
		if incoming.Enabled != nil {
			cfg.Server.ProxyEnabled = *incoming.Enabled
		}
		if incoming.Proxies != nil {
			merged := *incoming.Proxies
			for i := range merged {
				merged[i].ID = strings.TrimSpace(merged[i].ID)
				merged[i].URL = strings.TrimSpace(merged[i].URL)
				if proxypool.HasMaskedPassword(merged[i].URL) {
					for _, prev := range cfg.Proxies {
						if prev.ID == merged[i].ID {
							merged[i].URL = prev.URL
							break
						}
					}
				}
			}
			cfg.Proxies = merged
		}
		if err := s.store.Save(cfg); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		s.writeProxyList(w)
	default:
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "method not allowed"})
	}
}

func (s *Server) writeProxyList(w http.ResponseWriter) {
	cfg := s.store.Get()
	health := s.proxies.Snapshot()
	type proxyView struct {
		ID      string           `json:"id"`
		Label   string           `json:"label,omitempty"`
		URL     string           `json:"url"`
		Enabled bool             `json:"enabled"`
		Notes   string           `json:"notes,omitempty"`
		Scheme  string           `json:"scheme"`
		Host    string           `json:"host"`
		Health  proxypool.Health `json:"health"`
	}
	out := make([]proxyView, 0, len(cfg.Proxies))
	for _, p := range cfg.Proxies {
		scheme, host := "", ""
		if u, err := proxypool.ParseProxyURL(p.URL); err == nil {
			scheme = u.Scheme
			host = u.Host
		}
		out = append(out, proxyView{
			ID:      p.ID,
			Label:   p.Label,
			URL:     proxypool.MaskProxyURL(p.URL),
			Enabled: p.Enabled,
			Notes:   p.Notes,
			Scheme:  scheme,
			Host:    host,
			Health:  health[p.ID],
		})
	}
	active := 0
	for _, p := range cfg.Proxies {
		if p.Enabled {
			active++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":        true,
		"enabled":   cfg.Server.ProxyEnabled,
		"proxies":   out,
		"active":    active,
		"rotating":  cfg.ProxyPoolEnabled() && active > 1,
		"checkedAt": time.Now().UTC(),
	})
}

type proxyProbeResp struct {
	OK        bool   `json:"ok"`
	ID        string `json:"id,omitempty"`
	Alive     bool   `json:"alive"`
	LatencyMs int64  `json:"latencyMs"`
	Error     string `json:"error,omitempty"`
	Scheme    string `json:"scheme,omitempty"`
	Host      string `json:"host,omitempty"`
}

// handleProxyTest probes one proxy (by saved id, or a raw URL before saving).
func (s *Server) handleProxyTest(w http.ResponseWriter, r *http.Request) {
	var req proxyTestReq
	if err := json.NewDecoder(io.LimitReader(r.Body, 64*1024)).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
		return
	}

	rawURL := strings.TrimSpace(req.URL)
	cfg := s.store.Get()
	if proxypool.HasMaskedPassword(rawURL) || rawURL == "" {
		for _, p := range cfg.Proxies {
			if p.ID == strings.TrimSpace(req.ID) {
				rawURL = p.URL
				break
			}
		}
	}
	if rawURL == "" {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "proxy url is required"})
		return
	}

	u, perr := proxypool.ParseProxyURL(rawURL)
	if perr != nil {
		writeJSON(w, http.StatusOK, proxyProbeResp{OK: false, ID: req.ID, Alive: false, Error: perr.Error()})
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()

	h, err := s.proxies.Test(ctx, rawURL)
	resp := proxyProbeResp{
		OK:        err == nil,
		ID:        req.ID,
		Alive:     h.Alive,
		LatencyMs: h.LatencyMs,
		Scheme:    u.Scheme,
		Host:      u.Host,
	}
	if err != nil {
		resp.Error = h.LastError
		if resp.Error == "" {
			resp.Error = err.Error()
		}
	}
	writeJSON(w, http.StatusOK, resp)
}

// handleProxyTestAll probes every saved proxy in parallel.
func (s *Server) handleProxyTestAll(w http.ResponseWriter, r *http.Request) {
	cfg := s.store.Get()
	type result struct {
		ID        string `json:"id"`
		Alive     bool   `json:"alive"`
		LatencyMs int64  `json:"latencyMs"`
		Error     string `json:"error,omitempty"`
	}
	results := make([]result, len(cfg.Proxies))
	done := make(chan struct{}, len(cfg.Proxies))
	for i, p := range cfg.Proxies {
		go func(i int, id, raw string) {
			defer func() { done <- struct{}{} }()
			ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
			defer cancel()
			h, err := s.proxies.Test(ctx, raw)
			res := result{ID: id, Alive: h.Alive, LatencyMs: h.LatencyMs}
			if err != nil {
				res.Error = h.LastError
				if res.Error == "" {
					res.Error = err.Error()
				}
			}
			results[i] = res
		}(i, p.ID, p.URL)
	}
	for range cfg.Proxies {
		select {
		case <-done:
		case <-time.After(25 * time.Second):
		}
	}
	alive := 0
	for _, res := range results {
		if res.Alive {
			alive++
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"results": results,
		"alive":   alive,
		"total":   len(results),
	})
}
