package proxypool

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"
)

// upstreamServer stands in for a provider API.
func upstreamServer(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "upstream")
	}))
	t.Cleanup(srv.Close)
	return srv
}

// fakeProxy is a minimal forward proxy: it answers every request itself and
// counts how often it was used.
func fakeProxy(t *testing.T, hits *int64) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hits != nil {
			atomic.AddInt64(hits, 1)
		}
		w.WriteHeader(http.StatusOK)
		_, _ = io.WriteString(w, "proxied:"+r.URL.Host)
	}))
	t.Cleanup(srv.Close)
	return srv
}

// deadProxyURL returns a loopback URL that refuses connections.
func deadProxyURL(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	addr := ln.Addr().String()
	_ = ln.Close()
	return "http://" + addr
}

func newPool() *Pool {
	return New(Settings{
		HeaderTimeout:   5 * time.Second,
		ConnectTimeout:  2 * time.Second,
		ProxyLocalHosts: true, // tests use loopback upstreams
	})
}

func TestPoolPassesThroughWhenDisabled(t *testing.T) {
	var hits int64
	px := fakeProxy(t, &hits)
	up := upstreamServer(t)

	pool := newPool()
	pool.Update(false, []Entry{{ID: "a", URL: px.URL, Enabled: true}})

	client := &http.Client{Transport: pool, Timeout: 5 * time.Second}
	resp, err := client.Get(up.URL)
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	_ = resp.Body.Close()
	if atomic.LoadInt64(&hits) != 0 {
		t.Fatalf("proxy should not be used while disabled, hits=%d", hits)
	}
}

func TestPoolRotatesAcrossProxies(t *testing.T) {
	var a, b int64
	pa := fakeProxy(t, &a)
	pb := fakeProxy(t, &b)
	up := upstreamServer(t)

	pool := newPool()
	pool.Update(true, []Entry{
		{ID: "a", URL: pa.URL, Enabled: true},
		{ID: "b", URL: pb.URL, Enabled: true},
	})
	client := &http.Client{Transport: pool, Timeout: 5 * time.Second}

	for i := 0; i < 4; i++ {
		resp, err := client.Get(up.URL)
		if err != nil {
			t.Fatalf("request %d: %v", i, err)
		}
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
	}
	if atomic.LoadInt64(&a) != 2 || atomic.LoadInt64(&b) != 2 {
		t.Fatalf("expected even rotation, got a=%d b=%d", a, b)
	}
}

func TestPoolFailsOverAndAutoDisablesDeadProxy(t *testing.T) {
	var good int64
	pg := fakeProxy(t, &good)
	up := upstreamServer(t)

	pool := newPool()
	pool.Update(true, []Entry{
		{ID: "dead", URL: deadProxyURL(t), Enabled: true},
		{ID: "good", URL: pg.URL, Enabled: true},
	})

	var disabledID atomic.Value
	disabledID.Store("")
	pool.OnDisable = func(id, _ string) { disabledID.Store(id) }

	client := &http.Client{Transport: pool, Timeout: 8 * time.Second}
	resp, err := client.Get(up.URL)
	if err != nil {
		t.Fatalf("expected failover to the healthy proxy, got %v", err)
	}
	_ = resp.Body.Close()
	if atomic.LoadInt64(&good) != 1 {
		t.Fatalf("healthy proxy should have served the request, hits=%d", good)
	}

	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		if disabledID.Load().(string) == "dead" {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if got := disabledID.Load().(string); got != "dead" {
		t.Fatalf("expected dead proxy auto-disable callback, got %q", got)
	}
	for _, e := range pool.Entries() {
		if e.ID == "dead" && e.Enabled {
			t.Fatal("dead proxy should be disabled after a dial failure")
		}
	}
}

func TestPoolTestDetectsLiveAndDead(t *testing.T) {
	px := fakeProxy(t, nil)
	up := upstreamServer(t)

	pool := New(Settings{
		HeaderTimeout:   5 * time.Second,
		ConnectTimeout:  2 * time.Second,
		ProbeTargets:    []string{up.URL},
		ProxyLocalHosts: true,
	})

	h, err := pool.Test(context.Background(), px.URL)
	if err != nil || !h.Alive {
		t.Fatalf("live proxy probe failed: alive=%v err=%v", h.Alive, err)
	}

	h, err = pool.Test(context.Background(), deadProxyURL(t))
	if err == nil || h.Alive {
		t.Fatalf("dead proxy probe should fail: alive=%v err=%v", h.Alive, err)
	}
}

func TestPoolRefusesDirectWhenEveryProxyIsDown(t *testing.T) {
	up := upstreamServer(t)

	pool := newPool()
	pool.Update(true, []Entry{{ID: "dead", URL: deadProxyURL(t), Enabled: true}})
	pool.OnDisable = func(string, string) {}

	client := &http.Client{Transport: pool, Timeout: 8 * time.Second}
	_, err := client.Get(up.URL)
	if err == nil {
		t.Fatal("request should fail instead of silently going direct")
	}
	if !errors.Is(err, ErrAllProxiesDown) {
		t.Fatalf("expected ErrAllProxiesDown, got %v", err)
	}
}

func TestSingleProxyIsNotAutoDisabled(t *testing.T) {
	up := upstreamServer(t)

	pool := newPool()
	pool.Update(true, []Entry{{ID: "only", URL: deadProxyURL(t), Enabled: true}})

	client := &http.Client{Transport: pool, Timeout: 8 * time.Second}
	if _, err := client.Get(up.URL); err == nil {
		t.Fatal("expected the request to fail")
	}
	for _, e := range pool.Entries() {
		if e.ID == "only" && !e.Enabled {
			t.Fatal("the last remaining proxy must stay enabled so it can recover")
		}
	}
}

func TestParseProxyURLForms(t *testing.T) {
	cases := map[string]string{
		"1.2.3.4:8080":           "http://1.2.3.4:8080",
		"user:pass@1.2.3.4:8080": "http://user:pass@1.2.3.4:8080",
		"socks5://u:p@host:1080": "socks5://u:p@host:1080",
		"socks5h://host:1080":    "socks5://host:1080",
		"https://host":           "https://host:443",
	}
	for in, want := range cases {
		u, err := ParseProxyURL(in)
		if err != nil {
			t.Fatalf("%s: %v", in, err)
		}
		if u.String() != want {
			t.Fatalf("%s: got %s want %s", in, u.String(), want)
		}
	}
	if _, err := ParseProxyURL("ftp://host:21"); err == nil {
		t.Fatal("ftp should be rejected")
	}
	if _, err := ParseProxyURL(""); err == nil {
		t.Fatal("empty should be rejected")
	}
}

func TestMaskProxyURLHidesPassword(t *testing.T) {
	masked := MaskProxyURL("http://user:secret@1.2.3.4:8080")
	if masked == "http://user:secret@1.2.3.4:8080" {
		t.Fatalf("password not masked: %s", masked)
	}
	if !HasMaskedPassword(masked) {
		t.Fatalf("expected mask marker in %s", masked)
	}
	if got := MaskProxyURL("http://1.2.3.4:8080"); got != "http://1.2.3.4:8080" {
		t.Fatalf("credential-free url changed: %s", got)
	}
	if got := MaskProxyURL("socks5://u:p@host:1080"); got != "socks5://u:"+maskMark+"@host:1080" {
		t.Fatalf("unexpected socks mask: %s", got)
	}
}
