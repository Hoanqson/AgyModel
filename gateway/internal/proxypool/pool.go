// Package proxypool implements an ordered, health-aware outbound proxy pool used
// by the gateway for upstream provider traffic. It rotates across every enabled
// proxy, marks unreachable proxies dead, and asks the host to disable them.
package proxypool

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"
)

// TurnRuntime errors. A proxy pool that is switched on must never silently
// degrade to a direct connection, because that would expose the real client IP.
var (
	ErrNoProxyEnabled = errors.New("proxy routing is enabled but no proxy is turned on")
	ErrAllProxiesDown = errors.New("every configured proxy is unreachable")
)

// Entry is one configured proxy endpoint.
type Entry struct {
	ID      string
	Label   string
	URL     string
	Enabled bool
}

// Health is the observed runtime state of one proxy.
type Health struct {
	Alive        bool      `json:"alive"`
	LatencyMs    int64     `json:"latencyMs"`
	LastError    string    `json:"lastError,omitempty"`
	CheckedAt    time.Time `json:"checkedAt,omitempty"`
	FailCount    int       `json:"failCount"`
	SuccessCount int       `json:"successCount"`
}

// Settings tunes the transports created for each proxy.
type Settings struct {
	HeaderTimeout   time.Duration
	ConnectTimeout  time.Duration
	IdleConnTimeout time.Duration
	// ProbeTargets are tried in order by Test; the first response of any status
	// proves the tunnel works. Defaults to public endpoints.
	ProbeTargets []string
	// ProxyLocalHosts routes loopback/private upstreams through the proxy too.
	// Off by default so local runtimes (Ollama, LM Studio) stay direct.
	ProxyLocalHosts bool
}

// Pool is a thread-safe rotating proxy set that also acts as an http.RoundTripper.
type Pool struct {
	mu         sync.RWMutex
	enabled    bool
	entries    []Entry
	health     map[string]*Health
	transports map[string]*http.Transport
	rr         uint64
	settings   Settings
	direct     *http.Transport

	// OnDisable is called when a proxy is auto-disabled after a hard dial
	// failure so the host can persist the change. Must not block.
	OnDisable func(id string, reason string)
}

// New returns an empty pool with sane transport defaults.
func New(settings Settings) *Pool {
	if settings.HeaderTimeout <= 0 {
		settings.HeaderTimeout = 300 * time.Second
	}
	if settings.ConnectTimeout <= 0 {
		settings.ConnectTimeout = 20 * time.Second
	}
	if settings.IdleConnTimeout <= 0 {
		settings.IdleConnTimeout = 90 * time.Second
	}
	return &Pool{
		health:     map[string]*Health{},
		transports: map[string]*http.Transport{},
		settings:   settings,
		direct:     buildTransport(settings, ""),
	}
}

// Update replaces the proxy set, keeping health history and closing transports
// belonging to proxies that are gone or whose URL changed.
func (p *Pool) Update(enabled bool, entries []Entry) {
	p.mu.Lock()
	defer p.mu.Unlock()

	next := map[string]*http.Transport{}
	nextHealth := map[string]*Health{}
	for _, e := range entries {
		if strings.TrimSpace(e.ID) == "" || strings.TrimSpace(e.URL) == "" {
			continue
		}
		if prev, ok := p.health[e.ID]; ok {
			nextHealth[e.ID] = prev
		} else {
			nextHealth[e.ID] = &Health{}
		}
		if tr, ok := p.transports[e.ID]; ok && p.sameURL(e.ID, e.URL) {
			next[e.ID] = tr
		}
	}

	for id, tr := range p.transports {
		if _, keep := next[id]; !keep {
			tr.CloseIdleConnections()
		}
	}

	p.transports = next
	p.health = nextHealth
	p.entries = append([]Entry{}, entries...)
	p.enabled = enabled
	if p.rr >= uint64(len(entries)) {
		p.rr = 0
	}
}

// sameURL reports whether the cached transport for id already points at rawURL.
func (p *Pool) sameURL(id, rawURL string) bool {
	for _, e := range p.entries {
		if e.ID == id {
			return strings.TrimSpace(e.URL) == strings.TrimSpace(rawURL)
		}
	}
	return false
}

// SetProbeTargets overrides the URLs used by Test. Any HTTP status counts as a
// live tunnel; the list is tried in order.
func (p *Pool) SetProbeTargets(targets []string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.settings.ProbeTargets = append([]string{}, targets...)
}

// SetProxyLocalHosts makes loopback/private upstreams go through the proxy too.
// Off by default; mainly useful for tests and for tunnelling local traffic.
func (p *Pool) SetProxyLocalHosts(on bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.settings.ProxyLocalHosts = on
}

// Enabled reports whether proxy routing is active at all.
func (p *Pool) Enabled() bool {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return p.enabled
}

// Entries returns a copy of the configured proxies.
func (p *Pool) Entries() []Entry {
	p.mu.RLock()
	defer p.mu.RUnlock()
	return append([]Entry{}, p.entries...)
}

// HealthOf returns a copy of one proxy's health.
func (p *Pool) HealthOf(id string) Health {
	p.mu.RLock()
	defer p.mu.RUnlock()
	if h, ok := p.health[id]; ok {
		return *h
	}
	return Health{}
}

// Snapshot returns health for every configured proxy.
func (p *Pool) Snapshot() map[string]Health {
	p.mu.RLock()
	defer p.mu.RUnlock()
	out := make(map[string]Health, len(p.health))
	for id, h := range p.health {
		out[id] = *h
	}
	return out
}

// Close releases idle connections for every transport.
func (p *Pool) Close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for _, tr := range p.transports {
		tr.CloseIdleConnections()
	}
	p.direct.CloseIdleConnections()
}

func (p *Pool) liveEntries() []Entry {
	out := make([]Entry, 0, len(p.entries))
	for _, e := range p.entries {
		if e.Enabled && strings.TrimSpace(e.URL) != "" {
			out = append(out, e)
		}
	}
	return out
}

// RoundTrip routes the request through the next enabled proxy, falling forward
// to the following proxy when one is unreachable.
func (p *Pool) RoundTrip(req *http.Request) (*http.Response, error) {
	p.mu.RLock()
	enabled := p.enabled
	p.mu.RUnlock()

	if !enabled || p.isBypassed(req) {
		return p.direct.RoundTrip(req)
	}

	p.mu.Lock()
	start := int(p.rr)
	live := p.liveEntries()
	if len(live) == 0 {
		p.mu.Unlock()
		// The user turned every proxy off on purpose, so there is nothing to
		// rotate through: fall back to a direct connection.
		return p.direct.RoundTrip(req)
	}
	// Rotate the starting point so concurrent requests spread across proxies.
	p.rr++
	p.mu.Unlock()

	var lastErr error
	for i := 0; i < len(live); i++ {
		entry := live[(start+i)%len(live)]

		if i > 0 {
			if req.Body != nil && req.GetBody == nil {
				// Body already consumed by the failed attempt and cannot be replayed.
				break
			}
			if req.GetBody != nil {
				body, err := req.GetBody()
				if err != nil {
					break
				}
				req.Body = body
			}
		}

		tr, err := p.transportFor(entry)
		if err != nil {
			p.recordFailure(entry.ID, err, true)
			lastErr = err
			continue
		}

		resp, err := tr.RoundTrip(req)
		if err == nil {
			p.recordSuccess(entry.ID)
			return resp, nil
		}
		if ctxErr := req.Context().Err(); ctxErr != nil {
			return nil, err
		}
		if isDialFailure(err) {
			p.recordFailure(entry.ID, err, true)
			lastErr = err
			continue
		}
		// Upstream-level failure (TLS, timeout, reset after connect): surface it.
		p.recordFailure(entry.ID, err, false)
		return nil, err
	}

	if lastErr != nil {
		// Every proxy failed to dial. Refuse to fall back to a direct connection:
		// that would silently expose the user's real IP while proxy mode is on.
		return nil, fmt.Errorf("%w: %v", ErrAllProxiesDown, lastErr)
	}
	return nil, ErrNoProxyEnabled
}

func (p *Pool) transportFor(entry Entry) (*http.Transport, error) {
	if _, err := ParseProxyURL(entry.URL); err != nil {
		return nil, err
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if tr, ok := p.transports[entry.ID]; ok {
		return tr, nil
	}
	tr := buildTransport(p.settings, entry.URL)
	p.transports[entry.ID] = tr
	return tr, nil
}

func (p *Pool) recordSuccess(id string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	h := p.health[id]
	if h == nil {
		h = &Health{}
		p.health[id] = h
	}
	h.Alive = true
	h.SuccessCount++
	h.FailCount = 0
	h.LastError = ""
	h.CheckedAt = time.Now().UTC()
}

func (p *Pool) recordFailure(id string, err error, hard bool) {
	p.mu.Lock()
	h := p.health[id]
	if h == nil {
		h = &Health{}
		p.health[id] = h
	}
	h.FailCount++
	h.LastError = trimErr(err)
	h.CheckedAt = time.Now().UTC()
	disabled := false
	if hard {
		h.Alive = false
		h.LatencyMs = 0
		// Only auto-disable when another enabled proxy can take over. Keeping the
		// last one enabled lets a single-proxy setup recover by itself instead of
		// dead-ending on "no proxy enabled".
		others := 0
		for i := range p.entries {
			if p.entries[i].Enabled && p.entries[i].ID != id && strings.TrimSpace(p.entries[i].URL) != "" {
				others++
			}
		}
		if others > 0 {
			for i := range p.entries {
				if p.entries[i].ID == id && p.entries[i].Enabled {
					p.entries[i].Enabled = false
					disabled = true
					break
				}
			}
		}
	}
	onDisable := p.OnDisable
	reason := h.LastError
	p.mu.Unlock()

	if disabled && onDisable != nil {
		go onDisable(id, reason)
	}
}

// Test performs a probe through the given proxy URL and reports reachability.
// Any HTTP response (including 4xx) proves the tunnel works.
func (p *Pool) Test(ctx context.Context, rawURL string) (Health, error) {
	p.mu.Lock()
	settings := p.settings
	p.mu.Unlock()

	tr := buildTransport(settings, rawURL)
	defer tr.CloseIdleConnections()

	targets := settings.ProbeTargets
	if len(targets) == 0 {
		targets = []string{
			"https://api.openai.com/v1/models",
			"https://www.google.com/generate_204",
		}
	}
	client := &http.Client{
		Transport: tr,
		Timeout:   15 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	var lastErr error
	start := time.Now()
	for _, target := range targets {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return Health{}, err
		}
		req.Header.Set("User-Agent", "agymodel-proxy-probe/1")
		resp, err := client.Do(req)
		if err != nil {
			lastErr = err
			continue
		}
		drainAndClose(resp)
		return Health{
			Alive:     true,
			LatencyMs: time.Since(start).Milliseconds(),
			CheckedAt: time.Now().UTC(),
		}, nil
	}
	if lastErr == nil {
		lastErr = errors.New("proxy probe failed")
	}
	return Health{Alive: false, LastError: trimErr(lastErr), CheckedAt: time.Now().UTC()}, lastErr
}

func buildTransport(s Settings, proxyURL string) *http.Transport {
	tr := &http.Transport{
		MaxIdleConns:          32,
		MaxIdleConnsPerHost:   16,
		IdleConnTimeout:       s.IdleConnTimeout,
		ResponseHeaderTimeout: s.HeaderTimeout,
		DialContext: (&net.Dialer{
			Timeout:   s.ConnectTimeout,
			KeepAlive: 30 * time.Second,
		}).DialContext,
		ForceAttemptHTTP2:   true,
		TLSHandshakeTimeout: 15 * time.Second,
	}
	raw := strings.TrimSpace(proxyURL)
	if raw == "" {
		return tr
	}
	result, err := ParseProxyURL(raw)
	if err != nil {
		return tr
	}
	u := result
	tr.Proxy = http.ProxyURL(u)
	return tr
}

// ParseProxyURL normalises the many proxy spellings users paste.
func ParseProxyURL(raw string) (*url.URL, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, errors.New("proxy url is empty")
	}
	if !strings.Contains(raw, "://") {
		// Bare "host:port" (optionally user:pass@host:port) means an HTTP proxy.
		raw = "http://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return nil, fmt.Errorf("invalid proxy url: %w", err)
	}
	scheme := strings.ToLower(u.Scheme)
	switch scheme {
	case "http", "https", "socks5", "socks5h", "socks":
		if scheme == "socks" || scheme == "socks5h" {
			u.Scheme = "socks5"
		}
	default:
		return nil, fmt.Errorf("unsupported proxy scheme %q (use http, https, or socks5)", u.Scheme)
	}
	if strings.TrimSpace(u.Host) == "" {
		return nil, errors.New("proxy url is missing host:port")
	}
	if u.Port() == "" {
		switch strings.ToLower(u.Scheme) {
		case "https":
			u.Host = net.JoinHostPort(u.Hostname(), "443")
		case "socks5":
			u.Host = net.JoinHostPort(u.Hostname(), "1080")
		default:
			u.Host = net.JoinHostPort(u.Hostname(), "8080")
		}
	}
	return u, nil
}

// MaskProxyURL hides the password while keeping the shape readable in the UI.
func MaskProxyURL(raw string) string {
	raw = strings.TrimSpace(raw)
	u, err := url.Parse(raw)
	if err != nil || u.User == nil {
		return raw
	}
	if _, ok := u.User.Password(); !ok {
		return raw
	}
	user := u.User.Username()
	tail := u.Host
	if u.Path != "" && u.Path != "/" {
		tail += u.Path
	}
	if u.RawQuery != "" {
		tail += "?" + u.RawQuery
	}
	return u.Scheme + "://" + user + ":" + maskMark + "@" + tail
}

const maskMark = "••••"

// HasMaskedPassword reports whether a value came back masked from the UI.
func HasMaskedPassword(raw string) bool {
	return strings.Contains(raw, maskMark)
}

// bypassLocal reports whether private/loopback hosts skip the proxy.
func (p *Pool) isBypassed(req *http.Request) bool {
	if req == nil || req.URL == nil {
		return true
	}
	p.mu.RLock()
	localThrough := p.settings.ProxyLocalHosts
	p.mu.RUnlock()
	if localThrough {
		return false
	}
	return shouldBypassProxy(req)
}

func shouldBypassProxy(req *http.Request) bool {
	if req == nil || req.URL == nil {
		return true
	}
	host := req.URL.Hostname()
	if host == "" {
		return true
	}
	if strings.EqualFold(host, "localhost") {
		return true
	}
	ip := net.ParseIP(host)
	if ip != nil && (ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified()) {
		return true
	}
	return false
}

// isDialFailure reports whether err happened while opening the tunnel, which is
// the only class of error we treat as "this proxy is dead".
func isDialFailure(err error) bool {
	if err == nil {
		return false
	}
	var opErr *net.OpError
	if errors.As(err, &opErr) && strings.Contains(strings.ToLower(opErr.Op), "dial") {
		return true
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return true
	}
	msg := strings.ToLower(err.Error())
	for _, needle := range []string{
		"proxyconnect",
		"connection refused",
		"no route to host",
		"network is unreachable",
		"socks connect",
		"proxy authentication",
		"407",
	} {
		if strings.Contains(msg, needle) {
			return true
		}
	}
	return false
}

func trimErr(err error) string {
	if err == nil {
		return ""
	}
	msg := err.Error()
	if len(msg) > 300 {
		msg = msg[:300]
	}
	return msg
}

func drainAndClose(resp *http.Response) {
	if resp == nil || resp.Body == nil {
		return
	}
	buf := make([]byte, 4096)
	for i := 0; i < 4; i++ {
		if _, err := resp.Body.Read(buf); err != nil {
			break
		}
	}
	_ = resp.Body.Close()
}
