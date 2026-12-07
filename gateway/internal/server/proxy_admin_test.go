package server

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"

	"agymodel/internal/config"
	"agymodel/internal/telemetry"
)

// newProxyTestServer builds a Server backed by a temp config vault.
func newProxyTestServer(t *testing.T) *Server {
	t.Helper()
	dir := t.TempDir()
	store, err := config.NewStore(dir + "/config.json")
	if err != nil {
		t.Fatalf("store: %v", err)
	}
	tel := telemetry.NewStore(t.TempDir())
	return New(store, tel)
}

func proxyCall(t *testing.T, srv *Server, method, path string, body any) (int, map[string]any) {
	t.Helper()
	var rdr io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rdr = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, rdr)
	req.Header.Set("Content-Type", "application/json")
	req.Host = "127.0.0.1:24180"
	rec := httptest.NewRecorder()
	srv.Handler().ServeHTTP(rec, req)
	var out map[string]any
	_ = json.Unmarshal(rec.Body.Bytes(), &out)
	return rec.Code, out
}

func TestProxyEndpointsRoundTrip(t *testing.T) {
	srv := newProxyTestServer(t)

	code, body := proxyCall(t, srv, http.MethodGet, "/api/v1/proxies", nil)
	if code != http.StatusOK || body["enabled"] != false {
		t.Fatalf("initial list: code=%d body=%v", code, body)
	}

	code, body = proxyCall(t, srv, http.MethodPut, "/api/v1/proxies", map[string]any{
		"enabled": true,
		"proxies": []map[string]any{
			{"id": "p1", "label": "Alpha", "url": "1.2.3.4:8080", "enabled": true},
			{"id": "p2", "url": "socks5://user:secret@5.6.7.8:1080", "enabled": true},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("put: code=%d body=%v", code, body)
	}
	if body["enabled"] != true || body["active"] != float64(2) || body["rotating"] != true {
		t.Fatalf("unexpected summary: %v", body)
	}

	list, _ := body["proxies"].([]any)
	if len(list) != 2 {
		t.Fatalf("expected 2 proxies, got %v", body["proxies"])
	}
	second, _ := list[1].(map[string]any)
	if !strings.Contains(second["url"].(string), "••••") {
		t.Fatalf("proxy password was not masked in the API response: %v", second["url"])
	}
	if strings.Contains(second["url"].(string), "secret") {
		t.Fatalf("plaintext proxy password leaked: %v", second["url"])
	}

	// The stored value keeps the real password so rotation can still authenticate.
	stored := srv.store.Get()
	if len(stored.Proxies) != 2 || !strings.Contains(stored.Proxies[1].URL, "secret") {
		t.Fatalf("stored proxy lost its password: %+v", stored.Proxies)
	}
	if !stored.ProxyPoolEnabled() {
		t.Fatal("pool should be enabled after saving the master switch")
	}

	// Re-saving a masked URL must not wipe the stored credential.
	code, body = proxyCall(t, srv, http.MethodPut, "/api/v1/proxies", map[string]any{
		"enabled": true,
		"proxies": []map[string]any{
			{"id": "p1", "label": "Alpha", "url": "1.2.3.4:8080", "enabled": true},
			{"id": "p2", "url": second["url"], "enabled": false},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("second put: code=%d body=%v", code, body)
	}
	stored = srv.store.Get()
	if !strings.Contains(stored.Proxies[1].URL, "secret") {
		t.Fatalf("masked round-trip destroyed the credential: %+v", stored.Proxies[1])
	}
	if stored.Proxies[1].Enabled {
		t.Fatal("enabled flag was not updated")
	}
}

func TestProxyConfigRejectsBadURL(t *testing.T) {
	srv := newProxyTestServer(t)
	code, body := proxyCall(t, srv, http.MethodPut, "/api/v1/proxies", map[string]any{
		"enabled": true,
		"proxies": []map[string]any{{"id": "bad", "url": "ftp://host:21", "enabled": true}},
	})
	if code != http.StatusBadRequest {
		t.Fatalf("expected 400 for an ftp proxy, got %d %v", code, body)
	}
}

func TestProxyTestEndpointLiveAndDead(t *testing.T) {
	var hits int64
	live := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt64(&hits, 1)
		w.WriteHeader(http.StatusOK)
	}))
	defer live.Close()

	srv := newProxyTestServer(t)
	// Probe loopback proxies through the fake proxy server.
	srv.proxies.SetProbeTargets([]string{live.URL})

	code, body := proxyCall(t, srv, http.MethodPost, "/api/v1/proxies/test", map[string]any{
		"id": "live", "url": live.URL,
	})
	if code != http.StatusOK || body["alive"] != true {
		t.Fatalf("live proxy probe: code=%d body=%v", code, body)
	}

	code, body = proxyCall(t, srv, http.MethodPost, "/api/v1/proxies/test", map[string]any{
		"id": "dead", "url": "http://127.0.0.1:1",
	})
	if code != http.StatusOK {
		t.Fatalf("dead probe should still answer 200: %d", code)
	}
	if body["alive"] != false || body["error"] == "" {
		t.Fatalf("dead proxy probe should report failure: %v", body)
	}
}

func TestUpstreamTrafficUsesEnabledProxy(t *testing.T) {
	var proxied int64
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt64(&proxied, 1)
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "via-proxy")
	}))
	defer proxySrv.Close()

	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("direct upstream hit: proxy was enabled")
	}))
	defer upstream.Close()

	srv := newProxyTestServer(t)
	srv.proxies.SetProxyLocalHosts(true) // test upstreams are loopback
	cfg := srv.store.Get()
	cfg.Server.ProxyEnabled = true
	cfg.Proxies = []config.ProxyConfig{{ID: "px", URL: proxySrv.URL, Enabled: true}}
	cfg.Server.AllowInsecureLAN = true
	if err := srv.store.Save(cfg); err != nil {
		t.Fatalf("save: %v", err)
	}

	req, _ := http.NewRequestWithContext(context.Background(), http.MethodGet, upstream.URL, nil)
	resp, err := srv.httpClient.Do(req)
	if err != nil {
		t.Fatalf("request through proxy failed: %v", err)
	}
	defer resp.Body.Close()
	if atomic.LoadInt64(&proxied) == 0 {
		t.Fatal("enabled proxy was not used for upstream traffic")
	}
}
