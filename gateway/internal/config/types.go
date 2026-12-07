package config

import (
	"encoding/json"
	"net/url"
	"strings"
	"time"
)

const (
	DefaultListenHost = "127.0.0.1"
	DefaultListenPort = 24180
	CurrentSchemaVer  = 1
)

type Config struct {
	SchemaVersion int               `json:"schemaVersion"`
	Server        ServerConfig      `json:"server"`
	Providers     []ProviderConfig  `json:"providers"`
	Proxies       []ProxyConfig     `json:"proxies,omitempty"`
	Routing       RoutingConfig     `json:"routing"`
	Guardrails    GuardrailConfig   `json:"guardrails"`
	Antigravity   AntigravityConfig `json:"antigravity"`
	UpdatedAt     time.Time         `json:"updatedAt,omitempty"`
}

// ProxyConfig is one outbound proxy the gateway can rotate through.
type ProxyConfig struct {
	ID      string `json:"id"`
	Label   string `json:"label,omitempty"`
	URL     string `json:"url"`     // http://, https://, socks5:// (creds allowed)
	Enabled bool   `json:"enabled"` // participating in rotation
	Notes   string `json:"notes,omitempty"`
}

// MarshalJSON masks any embedded proxy password so local API clients and the
// Studio UI never receive a plaintext credential. UpdateFromAPI restores the
// stored value whenever a masked URL comes back.
func (p ProxyConfig) MarshalJSON() ([]byte, error) {
	type proxyAlias ProxyConfig
	out := proxyAlias(p)
	out.URL = maskProxyPassword(p.URL)
	return json.Marshal(out)
}

const proxyMaskMark = "••••"

// maskProxyPassword keeps scheme/user/host readable but hides the password.
func maskProxyPassword(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.User == nil {
		return raw
	}
	if _, ok := u.User.Password(); !ok {
		return raw
	}
	tail := u.Host
	if u.Path != "" && u.Path != "/" {
		tail += u.Path
	}
	if u.RawQuery != "" {
		tail += "?" + u.RawQuery
	}
	return u.Scheme + "://" + u.User.Username() + ":" + proxyMaskMark + "@" + tail
}

// ProxyPoolEnabled reports whether the master switch is on and at least one
// proxy is enabled.
func (c Config) ProxyPoolEnabled() bool {
	if !c.Server.ProxyEnabled {
		return false
	}
	for _, p := range c.Proxies {
		if p.Enabled && strings.TrimSpace(p.URL) != "" {
			return true
		}
	}
	return false
}

type ServerConfig struct {
	Host             string `json:"host"`
	Port             int    `json:"port"`
	AllowInsecureLAN bool   `json:"allowInsecureLan,omitempty"` // Explicit opt-in for http:// LAN upstreams
	ProxyEnabled     bool   `json:"proxyEnabled,omitempty"`     // Master switch for outbound proxy rotation
	ReadTimeoutSec   int    `json:"readTimeoutSec"`
	WriteTimeoutSec  int    `json:"writeTimeoutSec"`
	UpstreamTimeout  int    `json:"upstreamTimeoutSec"`
	LogPrompts       bool   `json:"logPrompts"` // Always false by default for privacy
}

type ProviderConfig struct {
	ID            string            `json:"id"`
	Name          string            `json:"name"`
	Enabled       bool              `json:"enabled"`
	API           string            `json:"api"`                 // "anthropic-messages", "openai-compatible", or "openai-responses"
	BaseURL       string            `json:"baseUrl"`             // e.g., https://api.example.com
	AuthType      string            `json:"auth"`                // "apiKey", "bearer", "none", or "chatgpt-oauth"
	APIKey        SecretString      `json:"apiKey"`              // Redacted on standard MarshalJSON
	AccountID     string            `json:"accountId,omitempty"` // Linked OAuth account ID (for chatgpt-oauth)
	CustomHeaders map[string]string `json:"customHeaders,omitempty"`
	Source        string            `json:"source,omitempty"` // "manual", "local", or "chatgpt"
	Models        []ModelConfig     `json:"models"`
}

// MarshalJSON redacts CustomHeaders values alongside SecretString APIKey so
// public API/JSON responses never disclose bearer tokens or custom auth headers.
func (p ProviderConfig) MarshalJSON() ([]byte, error) {
	type providerAlias ProviderConfig
	out := providerAlias(p)
	if len(p.CustomHeaders) > 0 {
		masked := make(map[string]string, len(p.CustomHeaders))
		for k, v := range p.CustomHeaders {
			if strings.TrimSpace(v) != "" {
				masked[k] = NewSecret(v).Masked()
			} else {
				masked[k] = v
			}
		}
		out.CustomHeaders = masked
	}
	return json.Marshal(out)
}

// NormalizeAPIType maps common provider API dialect aliases to the canonical
// values accepted by ValidateConfig ("anthropic-messages", "openai-compatible", or "openai-responses").
func NormalizeAPIType(api string) string {
	switch strings.ToLower(strings.TrimSpace(api)) {
	case "", "anthropic", "anthropic-messages":
		return "anthropic-messages"
	case "openai", "openai-compatible", "openai-completions", "chat-completions":
		return "openai-compatible"
	case "openai-responses", "responses":
		return "openai-responses"
	default:
		return strings.TrimSpace(api)
	}
}

type ThinkingConfig struct {
	Mode         string   `json:"mode"`         // "anthropic-adaptive", "enabled", "off"
	Efforts      []string `json:"efforts"`      // e.g., ["minimal","low","medium","high","xhigh","max"]
	DefaultLevel string   `json:"defaultLevel"` // e.g., "high"
	BudgetTokens int      `json:"budgetTokens,omitempty"`
}

type ModelConfig struct {
	ID            string         `json:"id"`    // Upstream model ID, e.g., "MiniMax-M3.1-Flash"
	Alias         string         `json:"alias"` // Short alias exposed to Antigravity, e.g., "minimax-m3.1-flash"
	Name          string         `json:"name"`  // Human-readable name
	Enabled       bool           `json:"enabled"`
	Inputs        []string       `json:"inputs"` // ["text"], ["text","image","video"]
	Reasoning     bool           `json:"reasoning"`
	Thinking      ThinkingConfig `json:"thinking"`
	ContextWindow int            `json:"contextWindow"`
	MaxTokens     int            `json:"maxTokens"`
	DefaultMaxOut int            `json:"defaultMaxOut"` // Safe default max_tokens when client omits it
	SupportsTools bool           `json:"supportsTools"`
	Roles         []string       `json:"roles,omitempty"`    // Optional: ["orchestrator","executor"]; empty allows both
	Priority      int            `json:"priority,omitempty"` // Lower = preferred for tie-break
	Tags          []string       `json:"tags,omitempty"`     // e.g., ["unlimited", "fast"]
}

// AllowsRole reports whether the model is permitted in the given Orchestrator
// role ("orchestrator" or "executor"). When Roles is empty, both are allowed.
func (m ModelConfig) AllowsRole(role string) bool {
	if len(m.Roles) == 0 {
		return true
	}
	for _, r := range m.Roles {
		if strings.EqualFold(strings.TrimSpace(r), role) {
			return true
		}
	}
	return false
}

func (m ModelConfig) SupportsMedia(kind string) bool {
	for _, in := range m.Inputs {
		if in == kind {
			return true
		}
	}
	return false
}

type RoutingConfig struct {
	DefaultModel        string            `json:"defaultModel"`        // "provider/model" or alias
	TierMap             map[string]string `json:"tierMap"`             // flash, flash_lite, pro -> "provider/model"
	BackgroundGuard     bool              `json:"backgroundGuard"`     // Detect title/compact/btw -> route to fast model + low effort
	BackgroundModel     string            `json:"backgroundModel"`     // e.g., "minimax/MiniMax-M3.1-Flash"
	BackgroundEffort    string            `json:"backgroundEffort"`    // e.g., "minimal"
	MultimodalAutoRoute bool              `json:"multimodalAutoRoute"` // Auto-route image/video requests to multimodal model
	MultimodalModel     string            `json:"multimodalModel"`     // e.g., "qwen/qwen4-max"
	FallbackEnabled     bool              `json:"fallbackEnabled"`
	FallbackOrder       []string          `json:"fallbackOrder"`      // Ordered list of "provider/model"
	PromptCacheControl  bool              `json:"promptCacheControl"` // Inject Anthropic ephemeral cache_control breakpoints
}

type GuardrailConfig struct {
	MaxRequestsPerMinute int `json:"maxRequestsPerMinute"` // Anti-runaway-loop protection per minute
	MaxConcurrent        int `json:"maxConcurrent"`        // Concurrent upstream requests cap
	BreakerFailureLimit  int `json:"breakerFailureLimit"`  // Consecutive 5xx/network failures before tripping breaker
	BreakerCooldownSec   int `json:"breakerCooldownSec"`   // Cooldown duration before half-open probe
	MaxRetries           int `json:"maxRetries"`           // Transient retry count (5xx/429)
}

type AntigravityConfig struct {
	SettingsPath      string `json:"settingsPath"`              // Default: ~/.gemini/antigravity-cli/settings.json
	IDESettingsPath   string `json:"ideSettingsPath,omitempty"` // Antigravity IDE user settings.json (auto-detected when empty)
	ExposeTierAliases bool   `json:"exposeTierAliases"`         // Also register agymodel-fast / agymodel-pro smart aliases
	ModelPrefix       string `json:"modelPrefix"`               // Prefix in Antigravity model picker, e.g., "agymodel/"
	// UnlockOrchestrator injects Antigravity's tier-gated "Orchestrator" mode
	// selector (gemini-pro-orchestrator) into the model catalog so accounts
	// whose catalog lacks it (e.g., free tiers) can use Orchestrator/Executor
	// with AgyModel models. Opt-in; off by default. When on, AgyModel models also lead
	// the orchestrator/executor role lists so they become the silent defaults.
	UnlockOrchestrator bool     `json:"unlockOrchestrator"`
	SyncedModels       []string `json:"syncedModels,omitempty"`
}

func DefaultConfig() Config {
	return Config{
		SchemaVersion: CurrentSchemaVer,
		Server: ServerConfig{
			Host:             DefaultListenHost,
			Port:             DefaultListenPort,
			AllowInsecureLAN: false,
			ReadTimeoutSec:   60,
			WriteTimeoutSec:  600,
			UpstreamTimeout:  300,
			LogPrompts:       false,
		},
		Providers: []ProviderConfig{},
		Routing: RoutingConfig{
			TierMap: map[string]string{
				"flash":      "",
				"flash_lite": "",
				"pro":        "",
			},
			BackgroundGuard:     true,
			BackgroundEffort:    "minimal",
			MultimodalAutoRoute: true,
			FallbackEnabled:     true,
			FallbackOrder:       []string{},
			PromptCacheControl:  true,
		},
		Guardrails: GuardrailConfig{
			MaxRequestsPerMinute: 120,
			MaxConcurrent:        12,
			BreakerFailureLimit:  5,
			BreakerCooldownSec:   30,
			MaxRetries:           1,
		},
		Antigravity: AntigravityConfig{
			ExposeTierAliases: false,
			ModelPrefix:       "",
		},
	}
}

// AutoConfigureSmartRouting picks sensible tier, background, multimodal, and
// fallback routes based on the available enabled models.
func AutoConfigureSmartRouting(cfg *Config) {
	var fastRef, proRef, multiRef string
	var allRefs []string

	for _, p := range cfg.Providers {
		if !p.Enabled {
			continue
		}
		for _, m := range p.Models {
			if !m.Enabled {
				continue
			}
			ref := p.ID + "/" + m.ID
			allRefs = append(allRefs, ref)
			lower := strings.ToLower(m.ID + " " + m.Name)

			if m.SupportsMedia("image") || m.SupportsMedia("video") {
				if multiRef == "" {
					multiRef = ref
				}
			}
			isFast := strings.Contains(lower, "flash") || strings.Contains(lower, "lite") || strings.Contains(lower, "fast") || strings.Contains(lower, "haiku")
			isPro := !isFast && (strings.Contains(lower, "-max") || strings.Contains(lower, " max") || strings.Contains(lower, "pro") || strings.Contains(lower, "opus") || strings.Contains(lower, "sonnet"))
			if isFast {
				if fastRef == "" {
					fastRef = ref
				}
			}
			if isPro {
				if proRef == "" {
					proRef = ref
				}
			}
		}
	}

	if len(allRefs) == 0 {
		return
	}
	if fastRef == "" {
		fastRef = allRefs[0]
	}
	if proRef == "" {
		if len(allRefs) > 1 {
			proRef = allRefs[1]
		} else {
			proRef = allRefs[0]
		}
	}
	if multiRef == "" {
		multiRef = proRef
	}

	if cfg.Routing.TierMap == nil {
		cfg.Routing.TierMap = map[string]string{}
	}
	if cfg.Routing.DefaultModel == "" {
		cfg.Routing.DefaultModel = fastRef
	}
	if cfg.Routing.TierMap["flash"] == "" {
		cfg.Routing.TierMap["flash"] = fastRef
	}
	if cfg.Routing.TierMap["flash_lite"] == "" {
		cfg.Routing.TierMap["flash_lite"] = fastRef
	}
	if cfg.Routing.TierMap["pro"] == "" {
		cfg.Routing.TierMap["pro"] = proRef
	}
	if cfg.Routing.BackgroundModel == "" {
		cfg.Routing.BackgroundModel = fastRef
	}
	if cfg.Routing.BackgroundEffort == "" {
		cfg.Routing.BackgroundEffort = "minimal"
	}
	if cfg.Routing.MultimodalModel == "" {
		cfg.Routing.MultimodalModel = multiRef
	}
	if len(cfg.Routing.FallbackOrder) == 0 {
		cfg.Routing.FallbackOrder = allRefs
	}
}
