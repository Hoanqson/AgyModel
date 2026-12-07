package server

import (
	"time"

	"agymodel/internal/config"
)

// proxySummary is a compact proxy digest for the overview payload.
func (s *Server) proxySummary(cfg config.Config) map[string]any {
	health := s.proxies.Snapshot()
	active := 0
	alive := 0
	for i := range cfg.Proxies {
		if cfg.Proxies[i].Enabled {
			active++
		}
		if h, ok := health[cfg.Proxies[i].ID]; ok && h.Alive {
			alive++
		}
	}
	return map[string]any{
		"enabled":  cfg.Server.ProxyEnabled,
		"rotating": cfg.ProxyPoolEnabled() && active > 1,
		"active":   active,
		"alive":    alive,
		"total":    len(cfg.Proxies),
		"health":   health,
		"at":       time.Now().UTC(),
	}
}
