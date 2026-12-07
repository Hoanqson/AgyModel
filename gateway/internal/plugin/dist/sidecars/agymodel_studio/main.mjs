import { SidecarApp, Response } from 'sidecar_sdk';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const GATEWAY = (process.env.AGYMODEL_URL || 'http://127.0.0.1:24180').replace(/\/+$/, '');

async function proxyGateway(path, opts = {}, timeoutMs = 20000) {
  try {
    const res = await fetch(`${GATEWAY}${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
    return new Response(JSON.stringify(data), {
      status: res.status,
      contentType: 'application/json; charset=utf-8',
    });
  } catch (err) {
    return new Response(JSON.stringify({ offline: true, error: String(err?.message || err) }), {
      status: 503,
      contentType: 'application/json; charset=utf-8',
    });
  }
}

/* ---------- Gateway lifecycle (start the engine from the panel) ---------- */
const GATEWAY_PORT = Number((GATEWAY.match(/:(\d+)$/) || [])[1] || 24180);

function resolveAgymodelExe() {
  const cands = [];
  if (process.env.AGYMODEL_BIN) cands.push(process.env.AGYMODEL_BIN);
  if (process.env.LOCALAPPDATA) cands.push(path.join(process.env.LOCALAPPDATA, 'agymodel', 'bin', 'agymodel.exe'));
  if (process.env.USERPROFILE) cands.push(path.join(process.env.USERPROFILE, '.local', 'bin', 'agymodel'));
  cands.push('/usr/local/bin/agymodel', '/opt/homebrew/bin/agymodel');
  for (const c of cands) {
    try { if (fs.existsSync(c)) return c; } catch { /* ignore */ }
  }
  return '';
}

async function gatewayAlive(timeoutMs = 1500) {
  try {
    const res = await fetch(GATEWAY + '/api/v1/overview', { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

let startingGateway = null;

async function ensureGateway() {
  if (await gatewayAlive()) return { ok: true, already: true };
  if (startingGateway) return startingGateway;
  startingGateway = (async () => {
    const exe = resolveAgymodelExe();
    if (!exe) {
      return { ok: false, error: 'Không tìm thấy tệp thực thi agymodel. Hãy cài đặt lại AgyModel hoặc thiết lập biến AGYMODEL_BIN.' };
    }
    try {
      const args = ['serve'];
      if (GATEWAY_PORT !== 24180) args.push('--port', String(GATEWAY_PORT));
      const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
    } catch (err) {
      return { ok: false, error: String(err?.message || err), exe };
    }
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 400));
      if (await gatewayAlive(1200)) return { ok: true, started: true, exe };
    }
    return { ok: false, error: 'Gateway không phản hồi trong 20 giây.', exe };
  })().finally(() => { startingGateway = null; });
  return startingGateway;
}

const HTML = `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>AgyModel Studio</title>
<script src="/preload.js"></script>
<style>
  /*
   * Host-native styling modeled on Antigravity's Swarm aux pane.
   * Colors come from /preload.js host theme tokens (--background, --foreground,
   * --card, --secondary, --muted, --secondary-foreground, --muted-foreground,
   * --placeholder, --border, --card-border, --primary, --primary-foreground,
   * --error, --font-family, --editor-font-family) with light/dark fallbacks.
   * Monochrome hierarchy, 4px spacing scale, 11/12/13/14px type, hairlines.
   */
  :root {
    color-scheme: light;
    /* Surfaces */
    --by-bg: var(--background, #f7f7f8);
    --by-card: var(--card, #ffffff);
    --by-secondary: var(--secondary, #e6e7e9);
    --by-muted: var(--muted, #eff0f1);
    /* Text */
    --by-fg: var(--foreground, #1d1f21);
    --by-fg-2: var(--secondary-foreground, #3d4348);
    --by-fg-muted: var(--muted-foreground, #5d676f);
    --by-fg-faint: var(--placeholder, #9da5ab);
    /* Lines + accents */
    --by-border: var(--border, rgba(0, 0, 0, 0.08));
    --by-card-border: var(--card-border, rgba(0, 0, 0, 0.1));
    --by-primary: var(--primary, #007acc);
    --by-primary-fg: var(--primary-foreground, #ffffff);
    --by-error: var(--error, #cb3d3d);
    /* Status hues (no host token exists for these) */
    --by-success: #63984f;
    --by-warning: #bca136;
    /* Derived monochrome surfaces */
    --by-hover: color-mix(in srgb, var(--by-fg) 5%, transparent);
    --by-press: color-mix(in srgb, var(--by-fg) 9%, transparent);
    --by-ring: color-mix(in srgb, var(--by-primary) 70%, transparent);
    --by-line: color-mix(in srgb, var(--by-fg) 8%, transparent);
    --by-fill: color-mix(in srgb, var(--by-fg) 6%, transparent);
    --by-field: color-mix(in srgb, var(--by-fg) 4.5%, transparent);
    --by-success-soft: color-mix(in srgb, var(--by-success) 13%, transparent);
    --by-warning-soft: color-mix(in srgb, var(--by-warning) 14%, transparent);
    --by-error-soft: color-mix(in srgb, var(--by-error) 12%, transparent);
    --by-primary-soft: color-mix(in srgb, var(--by-primary) 12%, transparent);
    /* Type */
    --by-font: var(--font-family, "Google Sans Flex", "Google Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif);
    --by-mono: var(--editor-font-family, "Google Sans Code", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace);
    --text-2xs: 11px;
    --text-xs: 12px;
    --text-sm: 13px;
    --text-base: 14px;
    /* Radii */
    --r-sm: 4px;
    --r-md: 6px;
    --r-lg: 8px;
    /* Layout: 4px spacing scale, centered column on wide panes */
    --pad-x: 16px;
    --col: 760px;
    --inline: max(var(--pad-x), calc((100% - var(--col)) / 2));
  }
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme-override]) {
      --by-bg: var(--background, #141517);
      --by-card: var(--card, #1c1e22);
      --by-secondary: var(--secondary, #272a30);
      --by-muted: var(--muted, #212429);
      --by-fg: var(--foreground, #e8eaed);
      --by-fg-2: var(--secondary-foreground, #c4c9d0);
      --by-fg-muted: var(--muted-foreground, #9299a3);
      --by-fg-faint: var(--placeholder, #68707a);
      --by-border: var(--border, rgba(255, 255, 255, 0.09));
      --by-card-border: var(--card-border, rgba(255, 255, 255, 0.12));
      --by-primary: var(--primary, #4ea1f3);
      --by-primary-fg: var(--primary-foreground, #0b1220);
      --by-error: var(--error, #e06363);
    }
  }
  :root[data-theme="dark"] {
    color-scheme: dark;
    --by-success: #7aae66;
    --by-warning: #cab43e;
    --by-hover: color-mix(in srgb, var(--by-fg) 6%, transparent);
    --by-press: color-mix(in srgb, var(--by-fg) 11%, transparent);
    --by-line: color-mix(in srgb, var(--by-fg) 9%, transparent);
    --by-fill: color-mix(in srgb, var(--by-fg) 8%, transparent);
    --by-field: color-mix(in srgb, var(--by-fg) 6.5%, transparent);
    --by-success-soft: color-mix(in srgb, var(--by-success) 15%, transparent);
    --by-warning-soft: color-mix(in srgb, var(--by-warning) 15%, transparent);
    --by-error-soft: color-mix(in srgb, var(--by-error) 15%, transparent);
    --by-primary-soft: color-mix(in srgb, var(--by-primary) 16%, transparent);
  }
  :root[data-theme-override="light"] {
    color-scheme: light;
    --by-bg: #f7f7f8;
    --by-card: #ffffff;
    --by-secondary: #e6e7e9;
    --by-muted: #eff0f1;
    --by-fg: #1d1f21;
    --by-fg-2: #3d4348;
    --by-fg-muted: #5d676f;
    --by-fg-faint: #9da5ab;
    --by-border: rgba(0, 0, 0, 0.08);
    --by-card-border: rgba(0, 0, 0, 0.1);
    --by-primary: #007acc;
    --by-primary-fg: #ffffff;
    --by-error: #cb3d3d;
  }
  :root[data-theme-override="dark"] {
    color-scheme: dark;
    --by-bg: #141517;
    --by-card: #1c1e22;
    --by-secondary: #272a30;
    --by-muted: #212429;
    --by-fg: #e8eaed;
    --by-fg-2: #c4c9d0;
    --by-fg-muted: #9299a3;
    --by-fg-faint: #68707a;
    --by-border: rgba(255, 255, 255, 0.09);
    --by-card-border: rgba(255, 255, 255, 0.12);
    --by-primary: #4ea1f3;
    --by-primary-fg: #0b1220;
    --by-error: #e06363;
  }

  * { box-sizing: border-box; }
  html { background: var(--by-bg) !important; }
  body {
    margin: 0 !important;
    padding: 0 !important;
    background: var(--by-bg) !important;
    color: var(--by-fg) !important;
    font-family: var(--by-font) !important;
    font-size: var(--text-sm);
    line-height: 1.5;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }
  .hidden { display: none !important; }
  .spacer { flex: 1 1 auto; }
  button, input, select, textarea { font: inherit; color: inherit; }
  button { cursor: pointer; }
  :focus { outline: none; }
  :focus-visible { outline: 2px solid var(--by-ring); outline-offset: 1px; }
  ::selection { background: color-mix(in srgb, var(--by-primary) 28%, transparent); }

  /* Thin scrollbars matching host */
  * { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--by-fg) 22%, transparent) transparent; }
  ::-webkit-scrollbar { width: 10px; height: 10px; }
  ::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--by-fg) 20%, transparent);
    border: 3px solid transparent;
    background-clip: padding-box;
    border-radius: 10px;
  }
  ::-webkit-scrollbar-track { background: transparent; }

  code, pre { font-family: var(--by-mono); }
  code {
    font-size: var(--text-2xs);
    padding: 1px 4px;
    border-radius: var(--r-sm);
    background: var(--by-fill);
    color: var(--code-foreground, var(--by-fg-2));
  }
  pre {
    margin: 0;
    padding: 12px;
    font-size: var(--text-xs);
    line-height: 1.55;
    overflow-x: auto;
    border-radius: var(--r-md);
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    color: var(--by-fg-2);
  }
  a { color: var(--by-primary); text-decoration: none; }
  a:hover { text-decoration: underline; }

  .icon {
    width: 15px;
    height: 15px;
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .studio { display: flex; flex-direction: column; min-height: 100vh; }

  /* Sticky Header + Underline Tabs (modeled on Swarm) */
  .header {
    position: sticky;
    top: 0;
    z-index: 20;
    background: var(--by-bg);
    border-bottom: 1px solid var(--by-border);
    padding: 12px var(--inline) 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }
  .studio-brand {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .studio-logo {
    width: 20px;
    height: 20px;
    border-radius: 5px;
    flex: none;
  }
  .studio-title {
    margin: 0;
    font-size: var(--text-base);
    font-weight: 600;
    line-height: 20px;
    letter-spacing: -0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .header-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .live {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 6px;
    font-size: var(--text-xs);
    color: var(--by-fg-muted);
    white-space: nowrap;
  }
  .live-dot {
    position: relative;
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--by-fg-faint);
  }
  .live.is-live .live-dot { background: var(--by-success); }
  .live.is-live .live-dot::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: inherit;
    opacity: 0.45;
    animation: ping 2.6s cubic-bezier(0.22, 1, 0.36, 1) infinite;
  }
  .live.is-warn { color: var(--by-fg-2); }
  .live.is-warn .live-dot { background: var(--by-warning); }
  .live.is-off { color: var(--by-error); }
  .live.is-off .live-dot { background: var(--by-error); }
  @keyframes ping { 0% { transform: scale(1); opacity: 0.45; } 70%, 100% { transform: scale(2.5); opacity: 0; } }

  .tabs {
    display: flex;
    gap: 20px;
    margin-top: 4px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs::-webkit-scrollbar { display: none; }
  .tab {
    position: relative;
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--by-fg-muted);
    font-size: var(--text-sm);
    font-weight: 500;
    transition: color 0.12s ease;
  }
  .tab::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    border-radius: 2px 2px 0 0;
    background: transparent;
    transition: background-color 0.12s ease;
  }
  .tab:hover { color: var(--by-fg); }
  .tab.active { color: var(--by-fg); font-weight: 600; }
  .tab.active::after { background: var(--by-fg); }
  .tab:focus-visible { outline-offset: -2px; border-radius: var(--r-sm); }
  .tab-count {
    font-size: var(--text-xs);
    font-weight: 400;
    font-variant-numeric: tabular-nums;
    color: var(--by-fg-muted);
  }
  .tab-count:empty { display: none; }

  .main {
    padding: 12px var(--inline) 32px;
    flex: 1;
  }
  .panel { display: none; }
  .panel.active { display: block; animation: fade-in 0.14s ease-out; }
  @keyframes fade-in { from { opacity: 0; } }

  /* More subviews bar */
  .subnav {
    display: flex;
    gap: 4px;
    padding-bottom: 12px;
    margin-bottom: 12px;
    border-bottom: 1px solid var(--by-border);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .subnav::-webkit-scrollbar { display: none; }
  .subtab {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-md);
    background: transparent;
    color: var(--by-fg-muted);
    font-size: var(--text-xs);
    font-weight: 500;
    white-space: nowrap;
    transition: background-color 0.12s ease, color 0.12s ease;
  }
  .subtab:hover { background: var(--by-hover); color: var(--by-fg); }
  .subtab.active { background: var(--by-fill); color: var(--by-fg); font-weight: 600; }
  .subview { display: none; }
  .subview.active { display: block; animation: fade-in 0.12s ease-out; }

  /* Actionable Alerts Stack */
  .alerts { display: flex; flex-direction: column; gap: 8px; margin-bottom: 12px; }
  .alerts:not(:has(.notice:not(.hidden))) { display: none; }
  .notice {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--r-lg);
    border: 1px solid var(--by-border);
    background: var(--by-card);
    font-size: var(--text-xs);
  }
  .notice-warn {
    background: var(--by-warning-soft);
    border-color: color-mix(in srgb, var(--by-warning) 30%, transparent);
  }
  .notice-err {
    background: var(--by-error-soft);
    border-color: color-mix(in srgb, var(--by-error) 30%, transparent);
  }
  .notice-body { flex: 1 1 auto; min-width: 0; }
  .notice-title { font-size: var(--text-sm); font-weight: 600; color: var(--by-fg); line-height: 1.35; }
  .notice-text { color: var(--by-fg-2); margin-top: 2px; line-height: 1.45; }
  .notice-actions { display: flex; align-items: center; gap: 4px; flex: none; align-self: center; }

  /* Buttons */
  .btn, .icon-btn, .ghost-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border-radius: var(--r-md);
    font-size: var(--text-xs);
    font-weight: 500;
    white-space: nowrap;
    transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
  }
  .btn {
    height: 28px;
    padding: 0 10px;
    border: 1px solid var(--by-card-border);
    background: var(--by-card);
    color: var(--by-fg);
  }
  .btn:hover:not(:disabled) { background: var(--by-secondary); border-color: color-mix(in srgb, var(--by-fg) 22%, transparent); }
  .btn:active:not(:disabled) { background: var(--by-press); }
  .btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .btn-sm { height: 24px; padding: 0 8px; font-size: var(--text-xs); }
  .btn-primary {
    background: var(--by-primary);
    border-color: var(--by-primary);
    color: var(--by-primary-fg);
    font-weight: 600;
  }
  .btn-primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--by-primary) 88%, var(--by-fg));
    border-color: transparent;
  }
  .btn-danger {
    background: transparent;
    border-color: color-mix(in srgb, var(--by-error) 35%, transparent);
    color: var(--by-error);
  }
  .btn-danger:hover:not(:disabled) {
    background: var(--by-error-soft);
    border-color: var(--by-error);
  }
  .ghost-btn {
    height: 26px;
    padding: 0 8px;
    border: 0;
    background: transparent;
    color: var(--by-fg-muted);
  }
  .ghost-btn:hover:not(:disabled) { background: var(--by-hover); color: var(--by-fg); }
  .ghost-btn:active:not(:disabled) { background: var(--by-press); }
  .ghost-btn:disabled { opacity: 0.45; cursor: default; }
  .ghost-btn.sm { height: 24px; padding: 0 8px; font-size: var(--text-2xs); }
  .ghost-btn.danger:hover:not(:disabled) { background: var(--by-error-soft); color: var(--by-error); }
  .icon-btn {
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--by-fg-muted);
  }
  .icon-btn.sm { width: 24px; height: 24px; }
  .icon-btn:hover:not(:disabled) { background: var(--by-hover); color: var(--by-fg); }
  .icon-btn:active:not(:disabled) { background: var(--by-press); }
  .icon-btn.active { color: var(--by-fg); background: var(--by-fill); }
  .icon-btn:disabled { opacity: 0.4; cursor: default; }

  /* Compact Switch (Swarm-inspired accessible full-hit-area track) */
  .switch {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    user-select: none;
    flex: none;
  }
  .switch input {
    position: absolute;
    inset: -4px;
    z-index: 1;
    opacity: 0;
    margin: 0;
    cursor: pointer;
  }
  .switch input:disabled { cursor: wait; }
  .switch-track {
    position: relative;
    flex: none;
    width: 28px;
    height: 16px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--by-fg) 20%, transparent);
    transition: background-color 0.15s ease, opacity 0.15s ease;
    pointer-events: none;
  }
  .switch-track::after {
    content: "";
    position: absolute;
    left: 2px;
    top: 2px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--by-card);
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
    transition: transform 0.15s ease;
  }
  .switch input:checked + .switch-track { background: var(--by-fg-2); }
  .switch input:checked + .switch-track::after { transform: translateX(12px); }
  .switch input:disabled + .switch-track { opacity: 0.45; }
  .switch input:focus-visible + .switch-track { outline: 2px solid var(--by-ring); outline-offset: 2px; }

  /* Search bar (modeled on Swarm) */
  .search {
    flex: 1 1 180px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--r-lg);
    background: var(--by-field);
    border: 1px solid transparent;
    color: var(--by-fg-muted);
    transition: border-color 0.12s ease, background-color 0.12s ease;
  }
  .search .icon { width: 14px; height: 14px; }
  .search:focus-within {
    background: var(--by-card);
    border-color: color-mix(in srgb, var(--by-primary) 55%, transparent);
  }
  .search input {
    flex: 1;
    min-width: 0;
    height: 100%;
    border: 0;
    outline: none;
    background: transparent;
    font-size: var(--text-sm);
    color: var(--by-fg);
    padding: 0;
  }
  .search input::placeholder { color: var(--by-fg-faint); }
  .search input::-webkit-search-cancel-button { filter: grayscale(1); opacity: 0.6; cursor: pointer; }

  /* Cards & Sections */
  .card {
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-radius: var(--r-lg);
    padding: 12px 16px;
    margin-bottom: 12px;
    min-width: 0;
  }
  .card-flush { padding: 0; overflow: hidden; }
  .ch {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    flex-wrap: wrap;
  }
  .ch-title {
    font-weight: 600;
    font-size: var(--text-sm);
    color: var(--by-fg);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .mut { color: var(--by-fg-muted); font-size: var(--text-xs); }
  .mono { font-family: var(--by-mono); font-size: var(--text-2xs); }
  .divider { height: 1px; background: var(--by-line); margin: 12px 0; }

  /* Quiet badges (monochrome by default; semantic hues only for exceptions/status) */
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 18px;
    padding: 0 6px;
    border-radius: var(--r-sm);
    font-size: var(--text-2xs);
    font-weight: 500;
    white-space: nowrap;
    background: var(--by-fill);
    color: var(--by-fg-muted);
  }
  .b-ok { background: var(--by-success-soft); color: var(--by-success); }
  .b-warn { background: var(--by-warning-soft); color: var(--by-warning); }
  .b-err { background: var(--by-error-soft); color: var(--by-error); }
  .b-primary { background: var(--by-primary-soft); color: var(--by-primary); }
  .b-gray { background: var(--by-fill); color: var(--by-fg-muted); }

  /* Models Catalog */
  .catalog-tools {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .catalog-count {
    font-size: var(--text-xs);
    color: var(--by-fg-muted);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .catalog-group { border-bottom: 1px solid var(--by-border); }
  .catalog-group:last-child { border-bottom: 0; }
  .catalog-group-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 16px;
    background: var(--by-muted);
    border-bottom: 1px solid var(--by-line);
  }
  .catalog-group-title {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--by-fg);
  }
  .catalog-group-meta {
    font-size: var(--text-2xs);
    font-weight: 400;
    color: var(--by-fg-muted);
  }
  .catalog-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 16px;
    border-bottom: 1px solid var(--by-line);
    transition: background-color 0.12s ease;
  }
  .catalog-row:last-child { border-bottom: 0; }
  .catalog-row:hover { background: var(--by-hover); }
  .catalog-row.is-dim .cat-name { color: var(--by-fg-muted); }
  .catalog-row .cat-name {
    font-weight: 500;
    font-size: var(--text-sm);
    color: var(--by-fg);
    overflow-wrap: anywhere;
  }
  .m-test-res {
    font-size: var(--text-2xs);
    font-family: var(--by-mono);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .m-test-res.ok { color: var(--by-success); }
  .m-test-res.err { color: var(--by-error); }

  /* Forms */
  .toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }
  .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; }
  .grid-1 { display: grid; grid-template-columns: 1fr; gap: 8px; }
  .field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .field.span-2 { grid-column: 1 / -1; }
  .field label { font-size: var(--text-xs); color: var(--by-fg-muted); font-weight: 500; }
  input[type="text"], input[type="number"], input[type="password"], select, textarea {
    width: 100%;
    min-height: 30px;
    background: var(--by-field);
    border: 1px solid var(--by-border);
    color: var(--by-fg);
    border-radius: var(--r-md);
    padding: 4px 8px;
    font-size: var(--text-sm);
    transition: border-color 0.12s ease, background-color 0.12s ease;
  }
  select option { background: var(--by-card); color: var(--by-fg); }
  input::placeholder, textarea::placeholder { color: var(--by-fg-faint); opacity: 1; }
  input:focus, select:focus, textarea:focus {
    background: var(--by-card);
    border-color: color-mix(in srgb, var(--by-primary) 60%, transparent);
  }
  textarea { font-family: var(--by-mono); font-size: var(--text-xs); padding: 8px; resize: vertical; }

  .toggle-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    padding: 6px 0;
  }
  .toggle-label { font-size: var(--text-sm); font-weight: 500; color: var(--by-fg); }

  /* Progressive disclosure (<details>) */
  details.disclosure {
    margin-top: 8px;
    border-top: 1px solid var(--by-line);
    padding-top: 8px;
  }
  details.disclosure > summary {
    display: flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    list-style: none;
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--by-fg-muted);
    user-select: none;
    padding: 2px 0;
  }
  details.disclosure > summary::-webkit-details-marker { display: none; }
  details.disclosure > summary::before {
    content: "";
    width: 6px;
    height: 6px;
    flex: none;
    border-right: 1.5px solid currentColor;
    border-bottom: 1.5px solid currentColor;
    transform: rotate(-45deg);
    transition: transform 0.14s ease;
    margin-right: 2px;
  }
  details.disclosure[open] > summary::before { transform: rotate(45deg); }
  details.disclosure > summary:hover { color: var(--by-fg); }
  .disclosure-body { padding-top: 8px; }

  /* Connect: Provider Cards & Model Items */
  .prov-card {
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-radius: var(--r-lg);
    padding: 12px 16px;
    margin-bottom: 12px;
    scroll-margin-top: 100px;
  }
  .prov-card.target-flash { animation: target-flash 1.6s ease-out; }
  @keyframes target-flash {
    from {
      border-color: var(--by-primary);
      box-shadow: 0 0 0 3px var(--by-primary-soft);
    }
  }
  .prov-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .prov-title {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }
  .prov-name { font-weight: 600; font-size: var(--text-sm); color: var(--by-fg); }
  .prov-actions { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
  .prov-body {
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--by-line);
  }
  .hdr-row {
    display: grid;
    grid-template-columns: 1fr 1.2fr auto;
    gap: 6px;
    margin-top: 6px;
    align-items: center;
  }
  .quick-add-bar {
    display: flex;
    gap: 6px;
    align-items: center;
    margin-top: 12px;
  }
  .quick-add-bar input { flex: 1; min-width: 0; }
  .model-rows { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
  .model-item {
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    border-radius: var(--r-md);
    padding: 6px 10px;
  }
  .model-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .model-row .m-label {
    font-weight: 500;
    font-size: var(--text-xs);
    font-family: var(--by-mono);
    color: var(--by-fg);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .model-item details.disclosure {
    margin-top: 6px;
    padding-top: 6px;
  }
  .model-item details.disclosure > summary { font-size: var(--text-2xs); }
  .model-adv { padding-top: 8px; }
  .pills { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 8px; }
  .pill-chk {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: var(--r-sm);
    border: 1px solid var(--by-border);
    background: var(--by-card);
    font-size: var(--text-2xs);
    color: var(--by-fg-2);
    cursor: pointer;
  }
  .picker-box {
    margin-top: 8px;
    padding: 8px 10px;
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    border-radius: var(--r-md);
  }
  .picker-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-top: 8px;
    max-height: 200px;
    overflow-y: auto;
  }
  .picker-chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: var(--r-sm);
    border: 1px solid var(--by-border);
    background: var(--by-card);
    font-size: var(--text-2xs);
    font-family: var(--by-mono);
    color: var(--by-fg);
  }
  .picker-chip:hover:not(.added) { border-color: var(--by-primary); background: var(--by-hover); }
  .picker-chip.added { opacity: 0.55; cursor: default; color: var(--by-success); }

  .acct-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    padding: 8px 0;
    border-top: 1px solid var(--by-line);
  }
  .acct-name {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--by-fg);
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .signin-bar {
    margin: 8px 0;
    padding: 8px 10px;
    border-radius: var(--r-md);
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    font-size: var(--text-xs);
    color: var(--by-fg-2);
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    word-break: break-all;
  }

  /* Usage KPIs, Context Bar, Chart, Tables */
  .meta-line {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 12px;
    font-size: var(--text-xs);
    color: var(--by-fg-muted);
    font-variant-numeric: tabular-nums;
  }
  .meta-line strong { color: var(--by-fg); font-weight: 600; }
  .kpi-strip {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-radius: var(--r-lg);
    overflow: hidden;
    margin-bottom: 12px;
  }
  .kpi-cell {
    padding: 12px 14px;
    border-bottom: 1px solid var(--by-line);
    border-right: 1px solid var(--by-line);
  }
  .kpi-cell:nth-child(2n) { border-right: none; }
  .kpi-cell:nth-last-child(-n+2) { border-bottom: none; }
  .kl { font-size: var(--text-2xs); color: var(--by-fg-muted); font-weight: 500; }
  .kv {
    font-family: var(--by-mono);
    font-size: var(--text-base);
    font-weight: 600;
    color: var(--by-fg);
    margin: 2px 0;
    font-variant-numeric: tabular-nums;
  }
  .kv.ok { color: var(--by-success); }
  .ks { font-size: var(--text-2xs); color: var(--by-fg-muted); font-variant-numeric: tabular-nums; }

  .track {
    position: relative;
    height: 6px;
    background: var(--by-fill);
    border-radius: 999px;
    overflow: hidden;
  }
  .fill { height: 100%; background: var(--by-success); transition: width 0.25s ease; }
  .fill.warn { background: var(--by-warning); }
  .fill.danger { background: var(--by-error); }
  .tick { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--by-border); }

  .chart-wrap { position: relative; min-height: 148px; }
  .chart-svg { width: 100%; height: 148px; display: block; overflow: visible; }
  .chart-hit { cursor: crosshair; transition: opacity 0.12s ease; }
  .chart-hit:hover { opacity: 1 !important; }
  .chart-tip {
    position: absolute;
    pointer-events: none;
    z-index: 20;
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-radius: var(--r-md);
    padding: 6px 8px;
    font-size: var(--text-2xs);
    color: var(--by-fg);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.14);
    opacity: 0;
    transition: opacity 0.1s ease;
    white-space: nowrap;
  }
  .chart-tip.visible { opacity: 1; }
  .legend { display: flex; align-items: center; gap: 10px; font-size: var(--text-2xs); color: var(--by-fg-muted); }
  .legend span { display: inline-flex; align-items: center; gap: 4px; }
  .lg-dot { width: 7px; height: 7px; border-radius: 2px; display: inline-block; }

  .segmented {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--r-md);
    background: var(--by-fill);
  }
  .seg-btn {
    height: 24px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--r-sm);
    background: transparent;
    color: var(--by-fg-muted);
    font-size: var(--text-2xs);
    font-weight: 500;
  }
  .seg-btn:hover { color: var(--by-fg); }
  .seg-btn.active {
    background: var(--by-card);
    color: var(--by-fg);
    font-weight: 600;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }

  .list-rows { display: flex; flex-direction: column; }
  .list-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 10px;
    padding: 8px 0;
    border-bottom: 1px solid var(--by-line);
  }
  .list-row:first-child { padding-top: 2px; }
  .list-row:last-child { border-bottom: none; padding-bottom: 2px; }

  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: var(--text-xs); }
  th {
    text-align: left;
    color: var(--by-fg-muted);
    font-weight: 500;
    font-size: var(--text-2xs);
    padding: 6px 6px 8px;
    border-bottom: 1px solid var(--by-line);
  }
  td { padding: 8px 6px; border-bottom: 1px solid var(--by-line); vertical-align: middle; }
  tr:last-child td { border-bottom: none; }
  .num { text-align: right; font-variant-numeric: tabular-nums; font-family: var(--by-mono); }

  .pipe-strip {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: var(--text-2xs);
    color: var(--by-fg-muted);
    margin-bottom: 12px;
  }
  .pipe-node {
    padding: 2px 8px;
    border-radius: var(--r-sm);
    background: var(--by-card);
    border: 1px solid var(--by-border);
    color: var(--by-fg-2);
    font-weight: 500;
  }

  .empty-state {
    padding: 20px 16px;
    text-align: center;
    color: var(--by-fg-muted);
    font-size: var(--text-xs);
  }
  .empty-state strong { color: var(--by-fg); font-size: var(--text-sm); display: block; margin-bottom: 4px; }

  /* Quiet Toasts (Swarm-inspired) */
  .toasts {
    position: fixed;
    right: 16px;
    bottom: 16px;
    z-index: 60;
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: min(340px, calc(100vw - 32px));
  }
  .toast {
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-left: 3px solid var(--by-fg-2);
    color: var(--by-fg);
    padding: 8px 12px;
    border-radius: var(--r-md);
    font-size: var(--text-xs);
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.14);
  }
  .toast.ok { border-left-color: var(--by-success); }
  .toast.err { border-left-color: var(--by-error); }

  /* In-DOM Confirm Dialog (sandboxed sidecar frames block native confirm()) */
  .dlg-overlay {
    position: fixed;
    inset: 0;
    z-index: 80;
    background: color-mix(in srgb, #000 45%, transparent);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
  }
  .dlg-box {
    width: min(420px, 100%);
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-radius: var(--r-lg);
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.28);
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .dlg-title { font-size: var(--text-sm); font-weight: 600; color: var(--by-fg); line-height: 1.35; }
  .dlg-msg { color: var(--by-fg-2); font-size: var(--text-xs); line-height: 1.5; overflow-wrap: anywhere; }
  .dlg-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 4px; }

  /* Provider Usage Accordion & Per-Account Quota Bars */
  .usage-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    margin: 14px 0 8px;
  }
  .usage-section-title {
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--by-fg-2);
    letter-spacing: 0.01em;
  }
  .usage-prov-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 12px;
  }
  .usage-prov {
    background: var(--by-card);
    border: 1px solid var(--by-card-border);
    border-radius: var(--r-lg);
    overflow: hidden;
  }
  .usage-prov > summary {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 14px;
    cursor: pointer;
    list-style: none;
    user-select: none;
    flex-wrap: wrap;
    transition: background-color 0.12s ease;
  }
  .usage-prov > summary::-webkit-details-marker { display: none; }
  .usage-prov > summary:hover { background: var(--by-hover); }
  .usage-prov-chev {
    width: 6px;
    height: 6px;
    flex: none;
    border-right: 1.5px solid var(--by-fg-muted);
    border-bottom: 1.5px solid var(--by-fg-muted);
    transform: rotate(-45deg);
    transition: transform 0.14s ease;
    margin-right: 2px;
  }
  .usage-prov[open] > summary .usage-prov-chev { transform: rotate(45deg); }
  .usage-prov-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
    background: var(--by-fg-faint);
  }
  .usage-prov-dot.ok { background: var(--by-success); }
  .usage-prov-dot.warn { background: var(--by-warning); }
  .usage-prov-dot.err { background: var(--by-error); }
  .usage-prov-main {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    flex-wrap: wrap;
  }
  .usage-prov-name {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--by-fg);
  }
  .usage-prov-kind {
    font-size: var(--text-xs);
    color: var(--by-fg-muted);
  }
  .usage-prov-metrics {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-family: var(--by-mono);
    font-size: var(--text-xs);
    color: var(--by-fg-muted);
    font-variant-numeric: tabular-nums;
  }
  .usage-prov-metrics strong { color: var(--by-fg); font-weight: 600; }
  .usage-prov-body {
    padding: 12px 14px;
    border-top: 1px solid var(--by-line);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .usage-mini-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .usage-mini {
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    border-radius: var(--r-md);
    padding: 8px 10px;
    min-width: 0;
  }
  .usage-mini-k {
    font-size: var(--text-2xs);
    color: var(--by-fg-muted);
    font-weight: 500;
  }
  .usage-mini-v {
    font-family: var(--by-mono);
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--by-fg);
    font-variant-numeric: tabular-nums;
    margin-top: 2px;
  }
  .usage-mini-s {
    font-size: var(--text-2xs);
    color: var(--by-fg-muted);
    font-variant-numeric: tabular-nums;
    margin-top: 1px;
  }
  .usage-subhead {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
    font-weight: 600;
    color: var(--by-fg-2);
  }
  .usage-acct-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .usage-acct-card {
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    border-radius: var(--r-md);
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .usage-acct-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .quota-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px 14px;
  }
  .quota-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .quota-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
  }
  .quota-label { color: var(--by-fg-2); font-weight: 500; }
  .quota-val { font-family: var(--by-mono); color: var(--by-fg); font-weight: 600; }
  .quota-track {
    position: relative;
    height: 5px;
    border-radius: 999px;
    background: var(--by-fill);
    overflow: hidden;
  }
  .quota-fill {
    height: 100%;
    border-radius: 999px;
    background: var(--by-success);
    transition: width 0.2s ease;
  }
  .quota-fill.warn { background: var(--by-warning); }
  .quota-fill.err { background: var(--by-error); }
  .quota-meta {
    font-size: var(--text-2xs);
    color: var(--by-fg-muted);
    font-variant-numeric: tabular-nums;
  }
  .usage-acct-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 6px;
    border-top: 1px solid var(--by-line);
    font-family: var(--by-mono);
    font-size: var(--text-2xs);
    color: var(--by-fg-muted);
    font-variant-numeric: tabular-nums;
  }
  .usage-prov-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 4px;
  }

  /* ---------- Proxy tab ---------- */
  .px-head {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: space-between;
  }
  .px-add {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: center;
    margin-top: 10px;
  }
  .px-add input[type="text"] { flex: 1 1 260px; min-width: 180px; }
  .px-add input.px-label { flex: 0 1 150px; min-width: 110px; }
  .px-list { display: flex; flex-direction: column; gap: 8px; margin-top: 12px; }
  .px-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
    background: var(--by-muted);
    border: 1px solid var(--by-border);
    border-radius: var(--r-md);
    padding: 9px 12px;
  }
  .px-row.is-off { opacity: 0.6; }
  .px-id {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1 1 220px;
  }
  .px-name {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--by-fg);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .px-url {
    font-family: var(--by-mono);
    font-size: var(--text-2xs);
    color: var(--by-fg-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .px-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: var(--text-2xs);
  }
  .px-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .px-edit {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
    width: 100%;
  }
  .px-edit input[type="text"] { flex: 1 1 220px; min-width: 150px; }
  .px-edit input.px-label { flex: 0 1 140px; min-width: 100px; }
  .px-empty {
    padding: 18px 4px;
    text-align: center;
    color: var(--by-fg-muted);
    font-size: var(--text-sm);
  }
  .px-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    flex: none;
    background: var(--by-fg-faint);
  }
  .px-dot.ok { background: var(--by-success); }
  .px-dot.err { background: var(--by-error); }
  .px-dot.warn { background: var(--by-warning); }

  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after { transition: none !important; animation: none !important; }
  }
  @media (max-width: 560px) {
    .usage-mini-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 460px) {
    :root { --pad-x: 12px; }
    .grid-2, .kpi-strip, .quota-grid { grid-template-columns: 1fr; }
    .kpi-cell { border-right: none; }
    .kpi-cell:nth-last-child(-n+2) { border-bottom: 1px solid var(--by-line); }
    .kpi-cell:last-child { border-bottom: none; }
    .hdr-row { grid-template-columns: 1fr; }
  }
</style>
</head>
<body>
<div class="studio">
  <header class="header">
    <div class="header-row">
      <div class="studio-brand">
        <svg class="studio-logo" viewBox="0 0 64 64" aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#141519"/>
          <path d="M11 49.5L26.5 15.5c.7-1.5 2-2.3 3.7-2.3h3.6c1.7 0 3 .8 3.7 2.3l6.1 13.4c-2.6.6-5.2 1.4-7.6 2.5L32 22.8 20.6 47.6c-.7 1.4-2 2.2-3.6 2.2h-4.6c-1.1 0-1.9-.9-1.4-1.9z" fill="#FAF9F6"/>
          <path d="M19.8 48.2c5.4-10.3 16.6-17.6 32.8-18.9-10.7 2.8-20.1 8.8-27.2 17.4-1.7 1.9-3.9 2.6-5.6 1.5z" fill="#FF6B4A"/>
          <path d="M38.2 35.1c2.5-1.1 5.1-2 7.8-2.6l7.3 15.5c.5 1-.2 2.1-1.3 2.1h-5.6c-1.5 0-2.8-.8-3.4-2.2l-4.8-12.8z" fill="#FF6B4A"/>
        </svg>
        <h1 class="studio-title">AgyModel Studio</h1>
      </div>
      <div class="header-actions">
        <span class="live" id="status-pill" role="status" title="Đang kết nối tới AgyModel Gateway…">
          <span class="live-dot" aria-hidden="true"></span>
          <span id="status-label">Đang kết nối</span>
        </span>
        <button type="button" class="btn btn-primary btn-sm hidden" id="btn-save">Lưu &amp; Áp dụng</button>
        <button type="button" class="icon-btn" id="btn-refresh" title="Làm mới" aria-label="Làm mới trạng thái">
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.67L13.5 5.5"/><path d="M13.5 2.5v3h-3"/></svg>
        </button>
        <button type="button" class="icon-btn" id="btn-theme" title="Giao diện: theo ứng dụng" aria-label="Chuyển đổi giao diện sáng/tối">
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.75"/><path d="M8 1.75v1.5M8 12.75v1.5M3.58 3.58l1.06 1.06M11.36 11.36l1.06 1.06M1.75 8h1.5M12.75 8h1.5M3.58 12.42l1.06-1.06M11.36 4.64l1.06-1.06"/></svg>
        </button>
      </div>
    </div>
    <nav class="tabs" id="tabs" role="tablist" aria-label="Các mục trong AgyModel Studio">
      <button type="button" role="tab" id="tabbtn-models" class="tab active" data-tab="models" aria-controls="panel-models" aria-selected="true">Mô hình <span class="tab-count" id="cnt-models"></span></button>
      <button type="button" role="tab" id="tabbtn-usage" class="tab" data-tab="usage" aria-controls="panel-usage" aria-selected="false" tabindex="-1">Sử dụng</button>
      <button type="button" role="tab" id="tabbtn-connect" class="tab" data-tab="connect" aria-controls="panel-connect" aria-selected="false" tabindex="-1">Kết nối <span class="tab-count" id="cnt-prov"></span></button>
      <button type="button" role="tab" id="tabbtn-proxy" class="tab" data-tab="proxy" aria-controls="panel-proxy" aria-selected="false" tabindex="-1">Proxy <span class="tab-count" id="cnt-proxy"></span></button>
      <button type="button" role="tab" id="tabbtn-more" class="tab" data-tab="more" aria-controls="panel-more" aria-selected="false" tabindex="-1">Thêm</button>
      <button type="button" role="tab" id="tabbtn-advanced" class="tab" data-tab="advanced" aria-controls="panel-advanced" aria-selected="false" tabindex="-1">Nâng cao</button>
    </nav>
  </header>

  <main class="main">
    <div id="alerts" class="alerts" aria-live="polite">
      <div id="alert-offline" class="notice notice-err hidden" role="alert">
        <div class="notice-body">
          <div class="notice-title">Gateway ngoại tuyến</div>
          <div class="notice-text" id="alert-offline-msg">Không thể kết nối tới AgyModel Gateway cục bộ. Hãy chạy <code>agymodel serve</code> hoặc cài dịch vụ chạy nền bằng <code>./install.sh</code>.</div>
        </div>
        <div class="notice-actions">
          <button type="button" class="btn btn-sm" id="btn-retry-offline">Thử lại</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-start-gateway">Khởi động gateway</button>
        </div>
      </div>

      <div id="alert-welcome" class="notice hidden">
        <div class="notice-body">
          <div class="notice-title">Chào mừng đến với AgyModel Studio</div>
          <div class="notice-text">Thêm nhà cung cấp API (URL &amp; API key) hoặc đăng nhập ChatGPT để sử dụng mô hình tuỳ chỉnh trong Antigravity.</div>
        </div>
        <div class="notice-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btn-welcome-connect">Kết nối</button>
        </div>
      </div>

      <div id="alert-pending" class="notice notice-warn hidden">
        <div class="notice-body">
          <div class="notice-title" id="alert-pending-title">Thay đổi chưa lưu</div>
          <div class="notice-text" id="alert-pending-text"></div>
        </div>
        <div class="notice-actions">
          <button type="button" class="btn btn-primary btn-sm" id="btn-pending-apply">Áp dụng ngay</button>
        </div>
      </div>

      <div id="alert-restart" class="notice hidden" role="status">
        <div class="notice-body">
          <div class="notice-title">Đã cập nhật cài đặt Antigravity</div>
          <div class="notice-text" id="alert-restart-text">Nếu mô hình mới hoặc vừa thay đổi chưa hiện trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).</div>
        </div>
        <div class="notice-actions">
          <button type="button" class="icon-btn sm" id="btn-dismiss-restart" title="Đóng" aria-label="Đóng thông báo khởi động lại">
            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>
          </button>
        </div>
      </div>
    </div>

    <!-- TAB 1: MODELS -->
    <section class="panel active" id="panel-models" role="tabpanel" aria-labelledby="tabbtn-models">
      <div class="catalog-tools">
        <label class="search">
          <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3.25 3.25"/></svg>
          <input type="search" id="model-search" placeholder="Tìm mô hình hoặc nhà cung cấp…" aria-label="Tìm mô hình hoặc nhà cung cấp" autocomplete="off" />
        </label>
        <span class="catalog-count" id="catalog-count" aria-live="polite"></span>
        <button type="button" class="btn btn-sm" id="btn-connect-models">+ Kết nối</button>
      </div>
      <div class="card card-flush hidden" id="models-catalog"></div>
    </section>

    <!-- TAB 2: USAGE -->
    <section class="panel" id="panel-usage" role="tabpanel" aria-labelledby="tabbtn-usage">
      <div class="meta-line">
        <span>Gateway <code id="meta-endpoint">127.0.0.1:24180</code> · <strong id="meta-inflight">0</strong> đang xử lý · chạy <strong id="meta-uptime">0s</strong></span>
        <div style="display:flex;align-items:center;gap:6px;">
          <button type="button" class="ghost-btn sm hidden" id="btn-refresh-quota" title="Lấy quota trực tiếp cho tất cả tài khoản ChatGPT đã kết nối">Làm mới quota</button>
          <button type="button" class="ghost-btn sm" id="btn-reset-breakers">Đặt lại breaker</button>
          <button type="button" class="ghost-btn sm" id="btn-reset-metrics">Xoá số liệu</button>
        </div>
      </div>

      <div class="kpi-strip">
        <div class="kpi-cell">
          <div class="kl">Yêu cầu</div>
          <div class="kv" id="k-req">—</div>
          <div class="ks" id="k-err">—</div>
        </div>
        <div class="kpi-cell">
          <div class="kl">Tỉ lệ trúng cache</div>
          <div class="kv ok" id="k-cache">—</div>
          <div class="ks" id="k-ctok">—</div>
        </div>
        <div class="kpi-cell">
          <div class="kl">Độ trễ trung bình</div>
          <div class="kv" id="k-lat">—</div>
          <div class="ks" id="k-ttft">TTFT: —</div>
        </div>
        <div class="kpi-cell">
          <div class="kl">Giá trị API ước tính</div>
          <div class="kv" id="k-save">$0.00</div>
          <div class="ks" id="k-csave">Cache tiết kiệm $0.00</div>
        </div>
      </div>

      <div class="usage-section-head">
        <span class="usage-section-title">Nhà cung cấp (bấm để xem chi tiết)</span>
        <span class="mut" id="usage-prov-summary"></span>
      </div>
      <div class="usage-prov-list" id="usage-providers"></div>

      <div class="card">
        <div class="ch">
          <span class="ch-title">Cửa sổ ngữ cảnh <span class="badge b-gray" id="ctx-mod">Nhàn rỗi</span></span>
          <span class="mono" id="ctx-txt">0 / 1.0M (0%)</span>
        </div>
        <div class="track">
          <div class="fill" id="ctx-bar" style="width:0%"></div>
          <span class="tick" style="left:50%"></span>
          <span class="tick" style="left:80%"></span>
        </div>
      </div>

      <div class="card">
        <div class="ch">
          <span class="ch-title">Lưu lượng &amp; tỉ lệ cache</span>
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <div class="legend">
              <span><i class="lg-dot" style="background:var(--by-primary)"></i>Yêu cầu</span>
              <span><i class="lg-dot" style="background:var(--by-success)"></i>Từ cache</span>
              <span><i class="lg-dot" style="background:var(--by-error)"></i>Lỗi</span>
            </div>
            <div class="segmented" id="chart-range">
              <button type="button" class="seg-btn active" data-range="hourly">24g</button>
              <button type="button" class="seg-btn" data-range="daily">14n</button>
            </div>
          </div>
        </div>
        <div class="chart-wrap" id="chart-wrap"></div>
      </div>
    </section>

    <!-- TAB 3: CONNECT -->
    <section class="panel" id="panel-connect" role="tabpanel" aria-labelledby="tabbtn-connect">
      <div class="card">
        <div class="ch">
          <span class="ch-title" id="connect-api-heading" tabindex="-1">Thêm nhà cung cấp API</span>
        </div>
        <div class="mut" style="margin-bottom:8px;">Chọn preset hoặc quét runtime cục bộ, sau đó nhập Base URL và API key.</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
          <select id="preset-select" aria-label="Preset nhà cung cấp API" style="flex:1;min-width:170px;">
            <option value="custom">Tuỳ chỉnh (Customize)</option>
            <option value="openai" selected>OpenAI (Chat Completions)</option>
            <option value="openai-responses">OpenAI (Responses API / GPT-5+)</option>
            <option value="anthropic">Anthropic Messages API (/v1/messages)</option>
            <option value="openrouter">OpenRouter (openrouter.ai/api/v1)</option>
            <option value="deepseek">DeepSeek (api.deepseek.com/v1)</option>
            <option value="groq">Groq (api.groq.com/openai/v1)</option>
            <option value="together">Together AI</option>
            <option value="fireworks">Fireworks AI</option>
            <option value="gemini">Google AI Studio</option>
            <option value="qwen">Qwen / DashScope</option>
            <option value="zai">Z.ai / GLM</option>
            <option value="kimi">Moonshot / Kimi</option>
            <option value="ollama">Ollama (Cục bộ :11434)</option>
            <option value="lmstudio">LM Studio (Cục bộ :1234)</option>
          </select>
          <button type="button" class="btn btn-primary btn-sm" id="btn-add-provider">Thêm nhà cung cấp</button>
          <button type="button" class="btn btn-sm" id="btn-detect-local" title="Quét Ollama, LM Studio, vLLM hoặc llama.cpp trên máy">Quét cục bộ</button>
        </div>
      </div>

      <div class="card">
        <div class="ch">
          <span class="ch-title">Đăng nhập ChatGPT <span class="badge b-gray" id="chatgpt-pool-ready">0/0 sẵn sàng</span></span>
        </div>
        <div class="mut" style="margin-bottom:8px;">Đăng nhập bằng gói ChatGPT của bạn (tách biệt với OpenAI API key). Các tài khoản đang bật sẽ tự động xoay vòng khi gặp giới hạn tần suất.</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">
          <button type="button" class="btn btn-sm" id="btn-chatgpt-signin" aria-label="Đăng nhập tài khoản ChatGPT">+ Thêm tài khoản</button>
          <button type="button" class="btn btn-sm" id="btn-chatgpt-import-codex" title="Nhập phiên đăng nhập Codex CLI có sẵn từ ~/.codex/auth.json">Nhập ~/.codex</button>
          <button type="button" class="btn btn-primary btn-sm" id="btn-chatgpt-models">Lấy &amp; thêm mô hình</button>
          <button type="button" class="btn btn-sm hidden" id="btn-chatgpt-reset-cooldowns" title="Xoá toàn bộ thời gian chờ cooldown của các tài khoản">Xoá cooldown</button>
        </div>
        <div id="chatgpt-signin-url" class="signin-bar hidden">
          <span>Đang chờ đăng nhập trên trình duyệt…</span>
          <a id="chatgpt-signin-link" href="#" target="_blank" rel="noopener">Mở liên kết đăng nhập</a>
          <button type="button" class="btn btn-sm" id="btn-chatgpt-copy-url">Sao chép URL</button>
          <button type="button" class="btn btn-sm btn-danger" id="btn-chatgpt-cancel">Huỷ</button>
        </div>
        <div id="chatgpt-accounts" class="mut">Đang kiểm tra tài khoản ChatGPT…</div>
        <details class="disclosure" id="chatgpt-options-details">
          <summary>Chế độ OAuth &amp; chiến lược pool</summary>
          <div class="disclosure-body grid-2">
            <div class="field">
              <label for="chatgpt-auth-mode">Chế độ OAuth</label>
              <select id="chatgpt-auth-mode" aria-label="Chế độ OAuth ChatGPT">
                <option value="codex" selected>Codex OAuth (Free/Plus/Pro)</option>
                <option value="siwc">SIWC (sharing beta)</option>
              </select>
            </div>
            <div class="field">
              <label for="chatgpt-pool-strategy">Chiến lược xoay vòng pool</label>
              <select id="chatgpt-pool-strategy" aria-label="Chiến lược xoay vòng tài khoản">
                <option value="fill-first">Fill-First</option>
                <option value="round-robin">Round-Robin</option>
              </select>
            </div>
            <div class="field hidden" id="chatgpt-sticky-wrap">
              <label for="chatgpt-pool-sticky">Số yêu cầu liên tiếp mỗi tài khoản</label>
              <input type="number" id="chatgpt-pool-sticky" min="1" max="50" value="3" title="Số yêu cầu liên tiếp trên cùng một tài khoản trước khi xoay sang tài khoản khác" />
            </div>
          </div>
        </details>
      </div>

      <div id="providers-list"></div>
    </section>

    <!-- TAB 3b: PROXY -->
    <section class="panel" id="panel-proxy" role="tabpanel" aria-labelledby="tabbtn-proxy">
      <div class="card">
        <div class="px-head">
          <div style="min-width:0;">
            <div class="ch-title" style="margin-bottom:4px;">Proxy đầu ra</div>
            <div class="mut">Định tuyến lưu lượng tới nhà cung cấp qua một proxy hoặc xoay vòng qua nhiều proxy. Proxy ngừng phản hồi sẽ tự động bị bỏ qua và tắt.</div>
          </div>
          <label class="switch" title="Bật định tuyến qua proxy">
            <input type="checkbox" id="px-enabled" aria-label="Bật định tuyến qua proxy" />
            <span class="switch-track" aria-hidden="true"></span>
          </label>
        </div>
        <div class="px-add">
          <input type="text" class="px-label" id="px-new-label" placeholder="Nhãn (tuỳ chọn)" aria-label="Nhãn proxy" autocomplete="off" />
          <input type="text" id="px-new-url" placeholder="host:port · user:pass@host:port · http:// · socks5://" aria-label="URL proxy" autocomplete="off" />
          <button type="button" class="btn btn-primary btn-sm" id="px-add">Thêm proxy</button>
          <button type="button" class="btn btn-sm" id="px-test-all">Kiểm tra tất cả</button>
        </div>
        <div class="px-list" id="px-list"></div>
      </div>

      <div class="card">
        <div class="ch"><span class="ch-title">Cơ chế xoay vòng proxy</span></div>
        <div class="mut" style="line-height:1.7;">
          • Mỗi yêu cầu sẽ xoay vòng lần lượt qua từng proxy <strong>đang bật</strong> theo thứ tự danh sách.<br />
          • Nếu không kết nối được tới một proxy, yêu cầu sẽ tự động thử lại qua proxy tiếp theo. Khi tất cả proxy đều chết, yêu cầu sẽ báo lỗi rõ ràng thay vì để lộ IP thật của bạn.<br />
          • Proxy lỗi kết nối sẽ <strong>tự động bị tắt</strong> và gắn ghi chú — hãy bật lại sau khi proxy hoạt động trở lại.<br />
          • Các runtime cục bộ (Ollama, LM Studio, máy chủ LAN) luôn kết nối trực tiếp để không bị gián đoạn.<br />
          • Nếu bạn tắt toàn bộ proxy, hệ thống sẽ tự chuyển về kết nối trực tiếp.<br />
          • Thông tin đăng nhập được lưu trong kho cấu hình bảo mật và luôn được che ẩn trên giao diện này.
        </div>
      </div>
    </section>

    <!-- TAB 4: MORE (Activity, Routing, Integration) -->
    <section class="panel" id="panel-more" role="tabpanel" aria-labelledby="tabbtn-more">
      <nav class="subnav" id="more-tabs" role="tablist" aria-label="Các mục mở rộng">
        <button type="button" role="tab" id="subbtn-activity" class="subtab active" data-sub="activity" aria-controls="sub-activity" aria-selected="true">Hoạt động <span class="tab-count" id="cnt-reqs"></span></button>
        <button type="button" role="tab" id="subbtn-routing" class="subtab" data-sub="routing" aria-controls="sub-routing" aria-selected="false" tabindex="-1">Định tuyến</button>
        <button type="button" role="tab" id="subbtn-integration" class="subtab" data-sub="integration" aria-controls="sub-integration" aria-selected="false" tabindex="-1">Tích hợp</button>
      </nav>

      <!-- SUBVIEW 1: ACTIVITY (Feed) -->
      <div class="subview active" id="sub-activity" role="tabpanel" aria-labelledby="subbtn-activity">
        <div class="toolbar">
          <div class="segmented" id="feed-qf">
            <button type="button" class="seg-btn active" data-q="">Tất cả</button>
            <button type="button" class="seg-btn" data-q="err">Lỗi</button>
            <button type="button" class="seg-btn" data-q="cached">Từ cache</button>
            <button type="button" class="seg-btn" data-q="reroute">Chuyển hướng</button>
          </div>
          <label class="search" style="max-width:240px;">
            <svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25"/><path d="m10.25 10.25 3.25 3.25"/></svg>
            <input type="search" id="feed-search" placeholder="Lọc mô hình, tuyến, trạng thái…" aria-label="Lọc hoạt động yêu cầu" autocomplete="off" />
          </label>
        </div>
        <div class="card" style="padding:4px 16px;">
          <div class="list-rows" id="feed-list"></div>
        </div>
      </div>

      <!-- SUBVIEW 3: ROUTING -->
      <div class="subview" id="sub-routing" role="tabpanel" aria-labelledby="subbtn-routing">
        <div class="pipe-strip">
          <span class="pipe-node">Lọc tác vụ nền</span><span>›</span>
          <span class="pipe-node">Tra cứu trực tiếp</span><span>›</span>
          <span class="pipe-node">Ánh xạ phân tầng</span><span>›</span>
          <span class="pipe-node">Định tuyến đa phương thức</span><span>›</span>
          <span class="pipe-node">Dự phòng</span>
        </div>

        <div class="card">
          <div class="ch"><span class="ch-title">Định tuyến thông minh</span></div>
          <div class="grid-2">
            <div class="field"><label for="rt-default">Mô hình mặc định</label><select id="rt-default"></select></div>
            <div class="field"><label for="rt-flash">Tầng Flash (nhanh)</label><select id="rt-flash"></select></div>
            <div class="field"><label for="rt-flash-lite">Tầng Flash Lite</label><select id="rt-flash-lite"></select></div>
            <div class="field"><label for="rt-pro">Tầng Pro (suy luận sâu)</label><select id="rt-pro"></select></div>
          </div>
          <div class="divider"></div>
          <div class="toggle-row">
            <div><div class="toggle-label">Lọc yêu cầu chạy nền</div><div class="mut">Chuyển các yêu cầu phụ như tạo tiêu đề, tóm tắt sang mô hình nhanh</div></div>
            <label class="switch"><input type="checkbox" id="rt-bg-guard" aria-label="Lọc yêu cầu chạy nền" /><span class="switch-track" aria-hidden="true"></span></label>
          </div>
          <div class="grid-2" style="margin-top:8px;">
            <div class="field"><label for="rt-bg-model">Mô hình chạy nền</label><select id="rt-bg-model"></select></div>
            <div class="field"><label for="rt-bg-effort">Mức suy luận nền</label>
              <select id="rt-bg-effort"><option value="minimal">minimal</option><option value="low">low</option><option value="medium">medium</option></select>
            </div>
          </div>
          <div class="divider"></div>
          <div class="toggle-row">
            <div><div class="toggle-label">Tự động định tuyến đa phương thức</div><div class="mut">Chuyển các yêu cầu có hình ảnh hoặc video sang mô hình hỗ trợ phù hợp</div></div>
            <label class="switch"><input type="checkbox" id="rt-mm-route" aria-label="Tự động định tuyến đa phương thức" /><span class="switch-track" aria-hidden="true"></span></label>
          </div>
          <div class="grid-1" style="margin-top:8px;">
            <div class="field"><label for="rt-mm-model">Mô hình đích đa phương thức</label><select id="rt-mm-model"></select></div>
            <div class="field"><label for="rt-fallback-order">Thứ tự dự phòng (mỗi dòng một <code>provider/model</code>)</label><textarea id="rt-fallback-order" rows="3"></textarea></div>
          </div>
          <div class="divider"></div>
          <div class="toggle-row">
            <div class="toggle-label">Tự động chuyển dự phòng khi gặp 429 / 5xx</div>
            <label class="switch"><input type="checkbox" id="rt-fallback-enabled" aria-label="Tự động chuyển dự phòng khi gặp 429 hoặc 5xx" /><span class="switch-track" aria-hidden="true"></span></label>
          </div>
          <div class="toggle-row">
            <div><div class="toggle-label">Kiểm soát prompt cache Anthropic</div><div class="mut">Đặt điểm dừng tạm trượt chỉ cho mô hình AgyModel. Không can thiệp cơ chế cache gốc của Google/Claude/GPT.</div></div>
            <label class="switch"><input type="checkbox" id="rt-prompt-cache" aria-label="Kiểm soát prompt cache Anthropic" /><span class="switch-track" aria-hidden="true"></span></label>
          </div>
        </div>

        <div class="card">
          <div class="ch"><span class="ch-title">Giới hạn an toàn &amp; mạng</span></div>
          <div class="grid-2">
            <div class="field"><label for="gd-rpm">Yêu cầu tối đa / phút</label><input type="number" id="gd-rpm" min="0" max="10000" /></div>
            <div class="field"><label for="gd-concurrent">Yêu cầu đồng thời tối đa</label><input type="number" id="gd-concurrent" min="1" max="128" /></div>
            <div class="field"><label for="gd-breaker-limit">Ngưỡng lỗi mở breaker</label><input type="number" id="gd-breaker-limit" min="1" max="50" /></div>
            <div class="field"><label for="gd-breaker-cooldown">Thời gian cooldown (giây)</label><input type="number" id="gd-breaker-cooldown" min="5" max="600" /></div>
            <div class="field"><label for="gd-retries">Số lần thử lại (0–5)</label><input type="number" id="gd-retries" min="0" max="5" /></div>
            <div class="field"><label for="srv-port">Cổng lắng nghe (cần khởi động lại)</label><input type="number" id="srv-port" min="1024" max="65535" /></div>
          </div>
          <div class="divider"></div>
          <div class="toggle-row">
            <div><div class="toggle-label">Cho phép upstream HTTP trong mạng LAN riêng</div><div class="mut">Bật nếu bạn tự host Ollama / vLLM trên địa chỉ IP LAN cục bộ</div></div>
            <label class="switch"><input type="checkbox" id="srv-allow-lan" aria-label="Cho phép upstream HTTP trong mạng LAN riêng" /><span class="switch-track" aria-hidden="true"></span></label>
          </div>
        </div>
      </div>

      <!-- SUBVIEW 4: INTEGRATION (Antigravity Sync) -->
      <div class="subview" id="sub-integration" role="tabpanel" aria-labelledby="subbtn-integration">
        <div class="card">
          <div class="ch"><span class="ch-title">Tích hợp Antigravity</span></div>
          <div id="sync-status-box" style="margin-bottom:12px;">Đang kiểm tra…</div>
          <div class="grid-1">
            <div class="field"><label for="agy-settings-path">Đường dẫn settings.json của CLI</label><input type="text" id="agy-settings-path" placeholder="~/.gemini/antigravity-cli/settings.json" /></div>
            <div class="field"><label for="agy-ide-settings-path">Đường dẫn settings.json của IDE (tự nhận diện)</label><input type="text" id="agy-ide-settings-path" placeholder="~/.config/Antigravity IDE/User/settings.json" /></div>
            <div class="field"><label for="agy-prefix">Tiền tố tên hiển thị (tuỳ chọn)</label><input type="text" id="agy-prefix" placeholder="Để trống để giữ tên gọn" /></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">
            <button type="button" class="btn btn-primary btn-sm" id="btn-agy-apply">Áp dụng tích hợp</button>
            <button type="button" class="btn btn-danger btn-sm" id="btn-agy-remove">Gỡ tích hợp</button>
          </div>
        </div>

        <div class="card">
          <div class="ch">
            <span class="ch-title">Đoạn cấu hình settings.json được tạo</span>
            <button type="button" class="btn btn-sm" id="btn-copy-snippet">Sao chép JSON</button>
          </div>
          <pre id="agy-snippet">{}</pre>
        </div>
      </div>
    </section>
    <section class="panel" id="panel-advanced" role="tabpanel" aria-labelledby="tabbtn-advanced">
      <div class="card">
        <div class="ch"><span class="ch-title">Chế độ Orchestrator</span></div>
        <div class="toggle-row">
          <div><div class="toggle-label">Mở khoá chế độ Orchestrator (gói miễn phí)</div><div class="mut">Chèn bộ chọn Orchestrator bị giới hạn theo gói để tài khoản chưa có mục này vẫn chạy được Orchestrator/Executor trên mô hình AgyModel, mặc định gán cả hai ô bằng mô hình AgyModel của bạn. Hãy khởi động lại Antigravity sau khi áp dụng.</div></div>
          <label class="switch"><input type="checkbox" id="agy-unlock-orch" aria-label="Mở khoá chế độ Orchestrator" /><span class="switch-track" aria-hidden="true"></span></label>
        </div>
      </div>
    </section>
  </main>
</div>

<div class="toasts" id="toasts" role="status" aria-live="polite" aria-atomic="false"></div>

<script>
const THEME_KEY = 'agymodel-sidecar-theme';

const state = {
  tab: 'models',
  subview: 'activity',
  modelSearch: '',
  chartRange: 'hourly',
  overview: null,
  config: null,
  offline: false,
  offlineError: '',
  autoStartTried: false,
  dirty: false,
  savingConfig: false,
  savingModelKey: '',
  restartHintVisible: false,
  restartHintText: '',
  openSettings: {},      // provider ID -> provider drawer open
  openProvAdvanced: {},  // provider ID -> <details> dialect/headers open
  openModel: {},         // provider ID::model ID -> <details> model parameters open
  openUsageProv: {},     // provider ID -> Usage <details> card open
  chatgptUsage: null,    // map of accountId -> ChatGPTAccountUsage
  chatgptUsageLoading: false,
  chatgptUsageError: '',
  chatgptUsageFetchedAt: 0,
  discovered: {},        // provider ID -> { models: [], filter: '' }
  modelTest: {},         // provider ID::model ID -> { ok, ms, err }
  feedQF: '',
  feedSearch: '',
  lastProvidersSig: '',
  lastFormSig: '',
  proxy: { enabled: false, proxies: [], active: 0, rotating: false },
  proxyEditing: '',      // proxy ID currently in inline edit mode
  proxyTest: {},         // proxy ID -> { alive, latencyMs, error }
  proxyBusy: '',         // proxy ID or 'all' while a test is running
  proxyLoaded: false,
};

const $ = (s) => document.querySelector(s);
const $$ = (s) => Array.from(document.querySelectorAll(s));
const fmt = (n) => {
  n = Number(n || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
  return String(n);
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtUp = (s) => {
  s = Number(s || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? h + 'h ' + m + 'm' : m ? m + 'm ' + (s % 60) + 's' : s + 's';
};

/* ---------- Host-native theme sync ---------- */
function getThemeOverride() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return (v === 'light' || v === 'dark') ? v : '';
  } catch {
    return '';
  }
}

function detectHostTheme() {
  const hostBg = getComputedStyle(document.documentElement).getPropertyValue('--background').trim();
  if (!hostBg) {
    return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  }
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;color:var(--background, #f7f7f8)';
  document.documentElement.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  const nums = (c.match(/[\\d.]+/g) || []).map(Number);
  if (nums.length < 3) return 'light';
  const scale = c.startsWith('color(') ? 1 : 255;
  const r = nums[0] / scale;
  const g = nums[1] / scale;
  const b = nums[2] / scale;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum < 0.5 ? 'dark' : 'light';
}

function updateThemeButton(override, resolved) {
  const btn = $('#btn-theme');
  if (!btn) return;
  btn.classList.toggle('active', !!override);
  const themeName = (t) => (t === 'dark' ? 'tối' : 'sáng');
  const msg = override
    ? ('Giao diện tuỳ chọn: ' + themeName(override) + ' (bấm để theo ứng dụng)')
    : ('Giao diện: theo ứng dụng (' + themeName(resolved) + ') — bấm để đổi');
  btn.title = msg;
  btn.setAttribute('aria-label', msg);
}

function syncTheme() {
  const override = getThemeOverride();
  const root = document.documentElement;
  if (override) {
    root.dataset.themeOverride = override;
    root.dataset.theme = override;
  } else {
    delete root.dataset.themeOverride;
    const next = detectHostTheme();
    if (root.dataset.theme !== next) root.dataset.theme = next;
  }
  updateThemeButton(override, root.dataset.theme || 'light');
}

function toggleThemeOverride() {
  const override = getThemeOverride();
  const hostTheme = detectHostTheme();
  try {
    if (override) {
      localStorage.removeItem(THEME_KEY);
    } else {
      localStorage.setItem(THEME_KEY, hostTheme === 'dark' ? 'light' : 'dark');
    }
  } catch { /* ignore storage errors */ }
  syncTheme();
}

/* ---------- Feedback & Dirty State ---------- */
function toast(msg, kind = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind;
  el.setAttribute('role', kind === 'err' ? 'alert' : 'status');
  el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

/* ---------- In-DOM Confirm (sandboxed frames block native confirm()) ---------- */
let dlgOpen = false;
function confirmDialog(opts = {}) {
  return new Promise((resolve) => {
    if (dlgOpen) { resolve(false); return; }
    dlgOpen = true;

    const overlay = document.createElement('div');
    overlay.className = 'dlg-overlay';

    const box = document.createElement('div');
    box.className = 'dlg-box';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-labelledby', 'dlg-title');
    box.setAttribute('aria-describedby', 'dlg-msg');

    const title = document.createElement('div');
    title.className = 'dlg-title';
    title.id = 'dlg-title';
    title.textContent = opts.title || 'Xác nhận thao tác';

    const msg = document.createElement('div');
    msg.className = 'dlg-msg';
    msg.id = 'dlg-msg';
    msg.textContent = opts.message || '';

    const actions = document.createElement('div');
    actions.className = 'dlg-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-sm';
    cancelBtn.textContent = opts.cancelLabel || 'Huỷ';

    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn btn-sm ' + (opts.danger ? 'btn-danger' : 'btn-primary');
    okBtn.textContent = opts.confirmLabel || 'Xác nhận';

    actions.appendChild(cancelBtn);
    actions.appendChild(okBtn);
    box.appendChild(title);
    box.appendChild(msg);
    box.appendChild(actions);
    overlay.appendChild(box);

    const prevFocus = document.activeElement;
    let settled = false;

    function finish(value) {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      dlgOpen = false;
      try { if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus(); } catch (e) { /* ignore */ }
      resolve(value);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    }

    cancelBtn.addEventListener('click', () => finish(false));
    okBtn.addEventListener('click', () => finish(true));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) finish(false); });
    document.addEventListener('keydown', onKey, true);

    document.body.appendChild(overlay);
    if (opts.danger) cancelBtn.focus(); else okBtn.focus();
  });
}

function extractSettingsChanged(res) {
  return Boolean(res && (res.settingsChanged === true || res.antigravity?.settingsChanged === true));
}

function showRestartHint(text) {
  state.restartHintVisible = true;
  state.restartHintText = text || 'Nếu mô hình mới hoặc vừa thay đổi chưa hiện trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).';
  renderHeaderAndAlerts();
}

function dismissRestartHint() {
  state.restartHintVisible = false;
  renderHeaderAndAlerts();
}

function markDirty(v = true, rerenderCatalog = true) {
  state.dirty = v;
  const saveBtn = $('#btn-save');
  if (saveBtn) {
    saveBtn.classList.toggle('hidden', !v);
    saveBtn.setAttribute('aria-label', v ? 'Lưu và áp dụng các thay đổi cấu hình đang chờ' : 'Đã lưu cấu hình');
  }
  renderHeaderAndAlerts();
  if (rerenderCatalog) renderModelCatalog();
}

/* ---------- API Client ---------- */
async function api(path, method = 'GET', body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  };
  let res;
  if (window.sidecar && typeof window.sidecar.fetch === 'function') {
    res = await window.sidecar.fetch(path, opts);
  } else {
    const tok = new URLSearchParams(location.search).get('token');
    const sep = path.includes('?') ? '&' : '?';
    res = await fetch(path + (tok ? sep + 'token=' + encodeURIComponent(tok) : ''), opts);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.offline) {
    const err = new Error(data.error || ('HTTP ' + res.status));
    err.status = res.status;
    err.data = data;
    err.offline = !!(data.offline || res.status === 503);
    throw err;
  }
  return data;
}

async function loadAll(preserveDraft = false) {
  try {
    const skipConfig = (preserveDraft && (state.dirty || state.savingConfig)) && !!state.config;
    const [ov, cfgRes] = await Promise.all([
      api('/api/overview', 'GET'),
      skipConfig ? Promise.resolve(null) : api('/api/config', 'GET'),
    ]);
    state.offline = false;
    state.offlineError = '';
    state.overview = ov;
    if (cfgRes && cfgRes.config && !state.savingConfig && !(preserveDraft && state.dirty)) {
      state.config = cfgRes.config;
      state.dirty = false;
      $('#btn-save')?.classList.add('hidden');
    }
    renderAll(preserveDraft);
  } catch (err) {
    state.offline = true;
    state.offlineError = err.message || 'Không thể kết nối Gateway';
    renderHeaderAndAlerts();
    if (!preserveDraft) toast(err.message, 'err');
    if (!state.autoStartTried) {
      state.autoStartTried = true;
      autoStartGateway();
    }
  }
}

/* Bring the local engine up automatically the first time the panel sees it down. */
async function autoStartGateway() {
  try {
    const out = await api('/api/gateway/ensure', 'POST', {});
    if (out && out.ok) {
      toast(out.already ? 'Gateway đang chạy.' : 'Đã khởi động Gateway.');
      await loadAll(false);
    } else if (out && out.error) {
      toast(out.error, 'err');
    }
  } catch {
    /* leave the offline banner with its manual buttons */
  }
}

/* ---------- Header Status & Actionable Alerts ---------- */
function getPendingSyncSummary() {
  const provs = state.config?.providers || [];
  const agy = state.overview?.antigravity || {};
  if (!provs.length) return { pending: false, detail: '' };
  const pendingCount = (agy.pendingKeys || []).length;
  const hookOk = agy.desktopHook?.installed;
  const idePending = !!(agy.ide?.installed && !agy.ide?.inSync);
  if (pendingCount === 0 && hookOk && !idePending) return { pending: false, detail: '' };
  const parts = [];
  if (pendingCount > 0) parts.push(pendingCount + ' mô hình chờ đồng bộ');
  if (idePending) parts.push('cài đặt IDE chờ đồng bộ');
  if (!hookOk) parts.push('chưa kích hoạt desktop hook');
  return {
    pending: true,
    detail: parts.length ? (parts.join(' · ') + '. Áp dụng để cập nhật Antigravity.') : 'Cần áp dụng tích hợp Antigravity.',
  };
}

function renderHeaderAndAlerts() {
  const pill = $('#status-pill');
  const label = $('#status-label');
  const ov = state.overview;
  const ep = (ov?.endpoint || '').replace(/^https?:\\/\\//, '') || '127.0.0.1:24180';
  const syncInfo = getPendingSyncSummary();

  if (state.offline) {
    pill.className = 'live is-off';
    label.textContent = 'Ngoại tuyến';
    pill.title = 'Gateway ngoại tuyến (' + ep + '): ' + (state.offlineError || 'không thể kết nối');
  } else if (!ov) {
    pill.className = 'live';
    label.textContent = 'Đang kết nối';
    pill.title = 'Đang kết nối tới Gateway (' + ep + ')…';
  } else if (state.dirty || syncInfo.pending) {
    pill.className = 'live is-warn';
    label.textContent = 'Cần áp dụng';
    pill.title = state.dirty
      ? 'Bản nháp cấu hình chưa lưu · ' + ep
      : (syncInfo.detail + ' · ' + ep);
  } else {
    pill.className = 'live is-live';
    const inFlight = Number(ov.inFlight || 0);
    label.textContent = inFlight > 0 ? ('Đang chạy · ' + inFlight + ' tác vụ') : 'Đang chạy';
    pill.title = 'Gateway ' + ep + ' · ' + inFlight + ' đang xử lý · chạy ' + fmtUp(ov.uptimeSec);
  }

  const saveBtn = $('#btn-save');
  if (saveBtn) saveBtn.classList.toggle('hidden', !state.dirty || state.offline);

  const offEl = $('#alert-offline');
  const welEl = $('#alert-welcome');
  const penEl = $('#alert-pending');
  const rstEl = $('#alert-restart');

  if (state.offline) {
    offEl.classList.remove('hidden');
    const detail = state.offlineError ? (' (' + state.offlineError + ')') : '';
    $('#alert-offline-msg').innerHTML =
      'Không thể kết nối tới AgyModel Gateway cục bộ' + esc(detail) + '. Bấm <strong>Khởi động gateway</strong> để bật ngay tại đây, hoặc chạy <code>agymodel serve</code> trong terminal.';
    welEl.classList.add('hidden');
    penEl.classList.add('hidden');
  } else {
    offEl.classList.add('hidden');
    const provs = state.config?.providers || [];
    const showWelcome = !!state.config && provs.length === 0 && state.tab !== 'connect';
    welEl.classList.toggle('hidden', !showWelcome);

    if (state.config && (state.dirty || (provs.length > 0 && syncInfo.pending))) {
      penEl.classList.remove('hidden');
      if (state.dirty) {
        $('#alert-pending-title').textContent = 'Thay đổi chưa lưu';
        $('#alert-pending-text').textContent = 'Lưu và áp dụng thay đổi để cập nhật Antigravity.';
        $('#btn-pending-apply').textContent = 'Lưu & Áp dụng';
      } else {
        $('#alert-pending-title').textContent = 'Đang chờ đồng bộ Antigravity';
        $('#alert-pending-text').textContent = syncInfo.detail;
        $('#btn-pending-apply').textContent = 'Áp dụng ngay';
      }
    } else {
      penEl.classList.add('hidden');
    }
  }

  if (state.restartHintVisible) {
    $('#alert-restart-text').textContent = state.restartHintText ||
      'Nếu mô hình mới hoặc vừa thay đổi chưa hiện trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).';
    rstEl.classList.remove('hidden');
  } else {
    rstEl.classList.add('hidden');
  }

  const anyAlert = [offEl, welEl, penEl, rstEl].some((el) => el && !el.classList.contains('hidden'));
  $('#alerts')?.classList.toggle('hidden', !anyAlert);
}

/* ---------- Navigation ---------- */
function setTab(tab, subview) {
  if (tab === 'providers') tab = 'connect';
  if (tab === 'overview') tab = 'usage';
  if (tab === 'feed' || tab === 'routing' || tab === 'sync') {
    const map = { feed: 'activity', routing: 'routing', sync: 'integration' };
    subview = map[tab];
    tab = 'more';
  }
  state.tab = tab;
  $$('#tabs .tab').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.tabIndex = active ? 0 : -1;
  });
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tab));
  if (tab === 'more' && subview) setSubview(subview);
  if (tab === 'usage') maybeLoadChatGPTUsage(false);
  if (tab === 'proxy') loadProxies();
  renderHeaderAndAlerts();
}

function setSubview(sub) {
  state.subview = sub;
  $$('#more-tabs .subtab').forEach((btn) => {
    const active = btn.dataset.sub === sub;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', active ? 'true' : 'false');
    btn.tabIndex = active ? 0 : -1;
  });
  $$('#panel-more .subview').forEach((el) => el.classList.toggle('active', el.id === 'sub-' + sub));
}

function bindTablistKeys(containerSelector, itemSelector, onSelect) {
  const nav = $(containerSelector);
  if (!nav) return;
  nav.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    const tabs = Array.from(nav.querySelectorAll(itemSelector));
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    let next = idx;
    if (e.key === 'ArrowRight') next = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    tabs[next].focus();
    onSelect(tabs[next]);
  });
}

/* ---------- Render Coordinator ---------- */
function renderAll(isBackgroundPoll = false) {
  renderHeaderAndAlerts();
  if (!state.overview) return;
  const ov = state.overview;
  const ep = (ov.endpoint || '').replace(/^https?:\\/\\//, '') || '127.0.0.1:24180';
  $('#meta-endpoint').textContent = ep;
  $('#meta-inflight').textContent = ov.inFlight ?? 0;
  $('#meta-uptime').textContent = fmtUp(ov.uptimeSec);

  const reqCount = ov.summary?.totalRequests ?? 0;
  const provCount = (state.config?.providers || ov.health || []).length;
  const modelCount = (state.config?.providers || []).reduce((n, p) => n + (p.models || []).length, 0);
  $('#cnt-reqs').textContent = reqCount > 0 ? String(reqCount) : '';
  $('#cnt-prov').textContent = provCount > 0 ? String(provCount) : '';
  $('#cnt-models').textContent = modelCount > 0 ? String(modelCount) : '';

  const catHost = $('#models-catalog');
  const catBusy = state.savingConfig || (isBackgroundPoll && catHost && (catHost.contains(document.activeElement) || !!catHost.querySelector('.cat-test:disabled')));
  if (!catBusy) renderModelCatalog();

  renderUsage();
  renderActivity();
  renderIntegration();
  renderChatGPTAccounts();

  if (state.tab === 'proxy' && state.proxyLoaded) {
    const active = document.activeElement;
    const listHost = $('#px-list');
    const busyInList = !!(active && listHost && listHost.contains(active));
    if (!busyInList && !state.proxyEditing && !state.proxyBusy) renderProxy();
  }

  if (!state.dirty && state.config) {
    const provHost = $('#providers-list');
    const provBusy = isBackgroundPoll && provHost && (provHost.contains(document.activeElement) || !!provHost.querySelector('button:disabled'));
    const provSig = JSON.stringify({ p: state.config.providers, a: (ov.chatgptAccounts || []).map((a) => [a.id, a.email, a.status, a.disabled, a.cooldownUntil]) });
    if (!provBusy && (!isBackgroundPoll || provSig !== state.lastProvidersSig)) {
      state.lastProvidersSig = provSig;
      renderProviders();
    }

    const formBusy = isBackgroundPoll && (
      $('#sub-routing')?.contains(document.activeElement) ||
      $('#sub-integration')?.contains(document.activeElement)
    );
    const formSig = JSON.stringify({
      r: state.config.routing,
      g: state.config.guardrails,
      s: state.config.server,
      a: state.config.antigravity,
      m: (state.config.providers || []).map((p) => [p.id, (p.models || []).map((m) => [m.id, m.name])]),
    });
    if (!formBusy && (!isBackgroundPoll || formSig !== state.lastFormSig)) {
      state.lastFormSig = formSig;
      renderRoutingForm();
    }
  }
}

/* ---------- Models Catalog ---------- */
function providerHost(url) {
  try { return new URL(url).host; } catch { return ''; }
}

function providerKindLabel(p) {
  if (p.auth === 'chatgpt-oauth') {
    const accounts = state.overview?.chatgptAccounts || [];
    if (p.accountId) {
      const pinned = accounts.find((a) => a.id === p.accountId);
      return 'ChatGPT OAuth · ' + (pinned ? (pinned.email || pinned.name || pinned.id) : p.accountId);
    }
    const now = Date.now();
    const ready = accounts.filter((a) => !a.disabled && a.status === 'connected' && !(a.cooldownUntil > now)).length;
    return 'ChatGPT OAuth · Pool (' + ready + '/' + accounts.length + ' sẵn sàng)';
  }
  if (p.auth === 'none') {
    const host = providerHost(p.baseUrl);
    return host ? 'Cục bộ · ' + host : 'Cục bộ';
  }
  const host = providerHost(p.baseUrl);
  return host ? 'API Key · ' + host : 'API Key';
}

function renderModelCatalog() {
  const host = $('#models-catalog');
  if (!host) return;
  const query = (state.modelSearch || '').trim().toLowerCase();
  const providers = state.config?.providers || [];
  const prefix = state.config?.antigravity?.modelPrefix || '';
  const syncKeys = state.overview?.antigravity?.syncedKeys || [];

  if (!providers.length) {
    $('#catalog-count').textContent = '0 mô hình';
    host.classList.add('hidden');
    host.innerHTML = '';
    return;
  }
  host.classList.remove('hidden');

  let total = 0;
  let configuredTotal = 0;
  const groups = providers.map((p) => {
    configuredTotal += (p.models || []).length;
    const kind = providerKindLabel(p);
    const models = (p.models || []).filter((m) =>
      ((p.name || '') + ' ' + p.id + ' ' + kind + ' ' + m.id + ' ' + (m.name || '') + ' ' + (m.alias || '')).toLowerCase().includes(query)
    );
    if (!models.length) return '';
    total += models.length;
    const rows = models.map((m) => {
      const key = p.id + '::' + m.id;
      const test = state.modelTest[key];
      const displayName = m.name || m.id;
      const showIdCode = !!(m.name && m.name !== m.id);
      const label = prefix + displayName;
      const labelOwners = providers.flatMap((provider) =>
        provider.enabled
          ? (provider.models || []).filter((model) => model.enabled && (prefix + (model.name || model.id)) === label)
          : []
      );
      const currentlySynced = syncKeys.includes(label);
      const willRemoveFromSync = currentlySynced && labelOwners.length === 0;
      const isSavingThis = state.savingConfig && state.savingModelKey === key;

      /* Show only exceptions (omit routine synced-state badges) */
      let statusBadge = '';
      if (isSavingThis) {
        statusBadge = '<span class="badge b-gray">Đang lưu…</span>';
      } else if (!p.enabled) {
        statusBadge = '<span class="badge b-gray">Nhà cung cấp đang tắt</span>' +
          (willRemoveFromSync ? '<span class="badge b-warn">Chờ áp dụng</span>' : '');
      } else if (!m.enabled) {
        statusBadge = willRemoveFromSync ? '<span class="badge b-warn">Chờ áp dụng</span>' : '';
      } else if (!state.dirty && labelOwners.length > 1) {
        statusBadge = '<span class="badge b-warn" title="Nhiều mô hình đang bật có cùng tên hiển thị">Trùng tên</span>';
      } else if (state.dirty || !currentlySynced) {
        statusBadge = '<span class="badge b-warn">Chờ áp dụng</span>';
      }

      const testBadge = test
        ? (test.ok
            ? '<span class="m-test-res ok" role="status" aria-live="polite" title="Lần kiểm tra gần nhất thành công">✓ ' + (Number(test.ms) || 0) + 'ms</span>'
            : '<span class="badge b-err" role="status" aria-live="polite" title="' + esc(test.err || 'Kiểm tra thất bại') + '">Lỗi kiểm tra</span>')
        : '';

      const rowDim = (!p.enabled || !m.enabled) ? ' is-dim' : '';
      return '<div class="catalog-row' + rowDim + '">' +
        '<label class="switch">' +
          '<input type="checkbox" class="cat-en" aria-label="Bật ' + esc(displayName) + ' trên ' + esc(p.name || p.id) + '" data-p="' + esc(p.id) + '" data-m="' + esc(m.id) + '" ' + (m.enabled ? 'checked' : '') + (state.savingConfig ? ' disabled' : '') + ' />' +
          '<span class="switch-track" aria-hidden="true"></span>' +
        '</label>' +
        '<span class="cat-name">' + esc(displayName) + '</span>' +
        (showIdCode ? '<code>' + esc(m.id) + '</code>' : '') +
        statusBadge + testBadge +
        '<span class="spacer"></span>' +
        '<button type="button" class="ghost-btn sm cat-test" aria-label="Kiểm tra ' + esc(displayName) + ' trên ' + esc(p.name || p.id) + '" data-p="' + esc(p.id) + '" data-m="' + esc(m.id) + '">Kiểm tra</button>' +
        '<button type="button" class="ghost-btn sm cat-configure" aria-label="Cấu hình nhà cung cấp ' + esc(p.name || p.id) + '" data-p="' + esc(p.id) + '">Cấu hình</button>' +
      '</div>';
    }).join('');
    return '<div class="catalog-group">' +
      '<div class="catalog-group-head">' +
        '<div class="catalog-group-title">' +
          '<span>' + esc(p.name || p.id) + '</span>' +
          '<span class="catalog-group-meta">' + esc(kind) + '</span>' +
          (!p.enabled ? '<span class="badge b-gray">Đang tắt</span>' : '') +
        '</div>' +
      '</div>' +
      rows +
    '</div>';
  }).join('');

  $('#catalog-count').textContent = total + ' mô hình';
  if (groups) {
    host.innerHTML = groups;
  } else if (configuredTotal === 0) {
    host.innerHTML = '<div class="empty-state"><strong>Chưa có mô hình nào</strong>Hãy thêm hoặc lấy danh sách mô hình cho nhà cung cấp đã kết nối trong tab Kết nối.<div style="margin-top:8px;"><button type="button" class="btn btn-sm" id="catalog-open-connect">Mở tab Kết nối</button></div></div>';
    const openBtn = $('#catalog-open-connect');
    if (openBtn) openBtn.onclick = () => { setTab('connect'); $('#connect-api-heading')?.focus(); };
  } else {
    host.innerHTML = '<div class="empty-state">Không tìm thấy mô hình phù hợp.</div>';
  }

  host.querySelectorAll('.cat-en').forEach((el) => {
    el.onchange = () => toggleCatalogModel(el.dataset.p, el.dataset.m, el);
  });
  host.querySelectorAll('.cat-configure').forEach((b) => {
    b.onclick = () => {
      const pid = b.dataset.p;
      state.openSettings[pid] = true;
      setTab('connect');
      renderProviders();
      requestAnimationFrame(() => {
        const card = Array.from(document.querySelectorAll('.prov-card')).find((x) => x.dataset.pid === pid);
        if (card) {
          card.scrollIntoView({ behavior: 'smooth', block: 'start' });
          card.classList.remove('target-flash');
          void card.offsetWidth;
          card.classList.add('target-flash');
          const firstInput = card.querySelector('.p-name, .p-url, .p-key');
          if (firstInput) firstInput.focus({ preventScroll: true });
        }
      });
    };
  });
  host.querySelectorAll('.cat-test').forEach((b) => {
    b.onclick = () => {
      const p = providers.find((x) => x.id === b.dataset.p);
      if (p) runProbe(p, b.dataset.m, b);
    };
  });
}

async function toggleCatalogModel(pid, mid, checkboxEl) {
  if (!state.config || state.savingConfig) return;
  const p = (state.config.providers || []).find((x) => x.id === pid);
  const m = p && (p.models || []).find((x) => x.id === mid);
  if (!m) return;

  const key = pid + '::' + mid;
  const displayName = m.name || m.id;
  const prevEnabled = !!m.enabled;
  const nextEnabled = !!checkboxEl.checked;

  collectRoutingAndSync();
  m.enabled = nextEnabled;
  state.savingConfig = true;
  state.savingModelKey = key;
  checkboxEl.disabled = true;
  renderModelCatalog();

  try {
    const res = await api('/api/config', 'PUT', state.config);
    state.config = res.config || state.config;
    if (res.antigravity) {
      state.overview = { ...(state.overview || {}), antigravity: res.antigravity };
    }
    state.savingConfig = false;
    state.savingModelKey = '';
    markDirty(false, false);

    const changed = extractSettingsChanged(res);
    if (res.syncError) {
      toast('Đã lưu ' + displayName + ', lưu ý đồng bộ: ' + res.syncError, 'err');
    } else if (changed) {
      showRestartHint('Đã cập nhật cài đặt Antigravity. Nếu mô hình mới hoặc vừa thay đổi chưa hiện trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).');
      toast('Đã áp dụng ' + displayName + '. Hãy khởi động lại Antigravity nếu chưa thấy hiển thị.');
    } else {
      toast('Đã áp dụng ' + displayName + '.');
    }

    await loadAll(false);
    renderProviders();
  } catch (err) {
    /* Rollback checkbox + model state and mark dirty on failure */
    m.enabled = prevEnabled;
    checkboxEl.checked = prevEnabled;
    state.savingConfig = false;
    state.savingModelKey = '';
    if (err.offline) {
      state.offline = true;
      state.offlineError = err.message || 'Không thể kết nối Gateway';
    }
    markDirty(true, false);
    renderModelCatalog();
    renderProviders();
    toast('Không thể áp dụng ' + displayName + ': ' + err.message, 'err');
  } finally {
    const ref = Array.from(document.querySelectorAll('#models-catalog .cat-en')).find(
      (x) => x.dataset.p === pid && x.dataset.m === mid
    );
    if (ref) ref.focus();
  }
}

/* ---------- Usage (Per-Provider & ChatGPT Per-Account Quota) ---------- */
function fmtResetIn(iso) {
  if (!iso) return '';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((ts - Date.now()) / 1000));
  if (diffSec === 0) return 'sắp đặt lại';
  const d = Math.floor(diffSec / 86400);
  const h = Math.floor((diffSec % 86400) / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  if (d > 0) return 'đặt lại sau ' + d + 'n ' + h + 'g';
  if (h > 0) return 'đặt lại sau ' + h + 'g ' + m + 'p';
  return 'đặt lại sau ' + Math.max(1, m) + 'p';
}

function fmtRelativeTime(iso) {
  if (!iso) return 'chưa có';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return diffSec + ' giây trước';
  if (diffSec < 3600) return Math.floor(diffSec / 60) + ' phút trước';
  if (diffSec < 86400) return Math.floor(diffSec / 3600) + ' giờ trước';
  return Math.floor(diffSec / 86400) + ' ngày trước';
}

function maybeLoadChatGPTUsage(force = false) {
  const accounts = state.overview?.chatgptAccounts || [];
  if (!accounts.length || state.offline || state.chatgptUsageLoading) return;
  const stale = !state.chatgptUsageFetchedAt || (Date.now() - state.chatgptUsageFetchedAt) > 60000;
  if (!force && !stale) return;
  loadChatGPTUsage(force);
}

async function loadChatGPTUsage(force = false) {
  if (state.chatgptUsageLoading) return;
  state.chatgptUsageLoading = true;
  state.chatgptUsageError = '';
  const btn = $('#btn-refresh-quota');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang làm mới…'; }
  renderProviderUsageCards();
  try {
    const res = await api('/api/chatgpt/usage', 'POST', { force: !!force });
    const map = {};
    (res.accounts || []).forEach((u) => {
      if (u && u.accountId) map[u.accountId] = u;
    });
    state.chatgptUsage = map;
    state.chatgptUsageFetchedAt = Date.now();
    if (force) toast('Đã làm mới quota tài khoản ChatGPT.');
  } catch (err) {
    state.chatgptUsageError = err.message || 'Kiểm tra quota thất bại';
    if (force) toast('Kiểm tra quota thất bại: ' + state.chatgptUsageError, 'err');
  } finally {
    state.chatgptUsageLoading = false;
    if (btn) { btn.disabled = false; btn.textContent = 'Làm mới quota'; }
    renderProviderUsageCards();
  }
}

function fmtWindowLabel(fallbackLabel, win) {
  const sec = Number(win?.windowSeconds || 0);
  if (!sec) return fallbackLabel;
  if (sec >= 2419200 && sec <= 2764800) return 'Theo tháng (' + Math.round(sec / 86400) + 'n)';
  if (sec === 604800) return 'Theo tuần (7n)';
  if (sec >= 86400) return 'Khung ' + Math.round(sec / 86400) + 'n';
  if (sec >= 3600) return 'Phiên ' + Math.round(sec / 3600) + 'g';
  return fallbackLabel;
}

function fmtWindowShort(win) {
  const sec = Number(win?.windowSeconds || 0);
  if (!sec) return 'Quota';
  if (sec >= 86400) return Math.round(sec / 86400) + 'n';
  if (sec >= 3600) return Math.round(sec / 3600) + 'g';
  return Math.max(1, Math.round(sec / 60)) + 'p';
}

function renderQuotaWindow(label, win) {
  if (!win) return '';
  const rem = Math.max(0, Math.min(100, Number(win.remainingPct ?? (100 - Number(win.usedPct || 0)))));
  const used = Math.max(0, Math.min(100, Number(win.usedPct ?? (100 - rem))));
  const fillCls = rem <= 15 ? ' err' : rem <= 40 ? ' warn' : '';
  const resetTxt = fmtResetIn(win.resetAt);
  return '<div class="quota-item">' +
    '<div class="quota-row">' +
      '<span class="quota-label">' + esc(label) + '</span>' +
      '<span class="quota-val">còn ' + rem.toFixed(0) + '%</span>' +
    '</div>' +
    '<div class="quota-track" role="progressbar" aria-label="' + esc(label) + '" aria-valuenow="' + Math.round(rem) + '" aria-valuemin="0" aria-valuemax="100">' +
      '<div class="quota-fill' + fillCls + '" style="width:' + rem.toFixed(1) + '%"></div>' +
    '</div>' +
    '<div class="quota-meta">đã dùng ' + used.toFixed(0) + '%' + (resetTxt ? ' · ' + esc(resetTxt) : '') + '</div>' +
  '</div>';
}

function renderChatGPTQuotaSection(providerId) {
  const accounts = state.overview?.chatgptAccounts || [];
  const pool = state.overview?.chatgptPool || { strategy: 'fill-first', stickyLimit: 3 };
  const byAcct = state.overview?.summary?.byAccount || [];
  const acctStatsMap = {};
  byAcct.forEach((a) => {
    if (a.providerId === providerId || !providerId) acctStatsMap[a.accountId] = a;
  });
  const now = Date.now();
  const usageMap = state.chatgptUsage || {};
  const fetchedNote = state.chatgptUsageLoading
    ? 'Đang kiểm tra quota trực tiếp…'
    : state.chatgptUsageFetchedAt
      ? 'Cập nhật ' + fmtRelativeTime(new Date(state.chatgptUsageFetchedAt).toISOString())
      : 'Bấm Làm mới quota để xem giới hạn 5g/tuần trực tiếp';

  if (!accounts.length) {
    return '<div class="mut">Chưa kết nối tài khoản ChatGPT nào. Mở tab <strong>Kết nối</strong> để đăng nhập.</div>';
  }

  const cards = accounts.map((a) => {
    const q = usageMap[a.id];
    const st = acctStatsMap[a.id];
    const cooling = a.cooldownUntil > now;
    const plan = q?.planType || a.planType || '';
    let statusBadge;
    if (a.disabled) statusBadge = '<span class="badge b-gray">Đang tắt</span>';
    else if (a.status === 'reauth_required') statusBadge = '<span class="badge b-err">Cần đăng nhập lại</span>';
    else if (q?.limitReached) statusBadge = '<span class="badge b-err">Hết hạn mức</span>';
    else if (cooling) statusBadge = '<span class="badge b-warn" data-cooldown-until="' + (Number(a.cooldownUntil) || 0) + '" title="' + esc(a.cooldownReason || 'đạt giới hạn tần suất') + '">Cooldown ' + fmtCooldown(a.cooldownUntil - now) + '</span>';
    else statusBadge = '<span class="badge b-ok">Sẵn sàng</span>';

    let quotaHTML = '';
    if (q && q.status === 'ok') {
      const qs = q.quotas || {};
      const items = [
        renderQuotaWindow(fmtWindowLabel('Phiên', qs.session), qs.session),
        renderQuotaWindow(fmtWindowLabel('Tuần', qs.weekly), qs.weekly),
        renderQuotaWindow('Code Review (' + fmtWindowShort(qs.review_session) + ')', qs.review_session),
        renderQuotaWindow('Code Review (' + fmtWindowShort(qs.review_weekly) + ')', qs.review_weekly),
        renderQuotaWindow('Spark (' + fmtWindowShort(qs.spark_session) + ')', qs.spark_session),
        renderQuotaWindow('Spark (' + fmtWindowShort(qs.spark_weekly) + ')', qs.spark_weekly),
      ].filter(Boolean);
      quotaHTML = items.length
        ? '<div class="quota-grid">' + items.join('') + '</div>'
        : '<div class="mut">Đã kết nối — chưa có khung giới hạn nào được báo cáo (sẽ hiện sau yêu cầu đầu tiên).</div>';
    } else if (q && (q.status === 'unsupported' || q.status === 'unavailable' || q.status === 'error')) {
      quotaHTML = '<div class="mut">' + esc(q.message || 'Không hỗ trợ xem quota trực tiếp cho tài khoản này.') + '</div>';
    } else if (state.chatgptUsageLoading) {
      quotaHTML = '<div class="mut">Đang tải quota trực tiếp…</div>';
    } else if (state.chatgptUsageError) {
      quotaHTML = '<div class="mut" style="color:var(--by-error);">' + esc(state.chatgptUsageError) + '</div>';
    }

    const reqs = Number(st?.requests ?? a.requestCount ?? 0);
    const errs = Number(st?.errors || 0);
    const tokIn = Number(st?.inputTokens || 0);
    const tokCache = Number(st?.cacheReadTokens || 0);
    const tokOut = Number(st?.outputTokens || 0);
    const avgMs = Number(st?.avgLatencyMs || 0);
    const lastTxt = st?.lastRequestAt ? (' · gần nhất ' + fmtRelativeTime(st.lastRequestAt)) : '';
    const creditsBadge = (q && Number(q.resetCredits) > 0)
      ? '<span class="badge b-primary">' + Number(q.resetCredits) + ' lượt đặt lại</span>'
      : '';

    return '<div class="usage-acct-card">' +
      '<div class="usage-acct-head">' +
        '<span class="acct-name">' + esc(a.email || a.name || a.id) + '</span>' +
        '<span class="badge b-gray">' + esc(a.authMode || 'codex') + (plan ? ' · ' + esc(plan) : '') + '</span>' +
        statusBadge +
        creditsBadge +
      '</div>' +
      quotaHTML +
      '<div class="usage-acct-foot">' +
        '<span>' + fmt(reqs) + ' yêu cầu' + (errs > 0 ? ' · <span style="color:var(--by-error);">' + errs + ' lỗi</span>' : '') + (avgMs > 0 ? ' · TB ' + avgMs + 'ms' : '') + esc(lastTxt) + '</span>' +
        '<span>Vào ' + fmt(tokIn) + ' · Cache ' + fmt(tokCache) + ' · Ra ' + fmt(tokOut) + '</span>' +
      '</div>' +
    '</div>';
  }).join('');

  return '<div>' +
    '<div class="usage-subhead" style="margin-bottom:8px;">' +
      '<span>Tài khoản ChatGPT (' + accounts.length + ') · <span class="mut" style="font-weight:400;">' + esc(pool.strategy || 'fill-first') + ' · ' + esc(fetchedNote) + '</span></span>' +
      '<button type="button" class="btn btn-sm btn-refresh-quota-inline"' + (state.chatgptUsageLoading ? ' disabled' : '') + '>' + (state.chatgptUsageLoading ? 'Đang làm mới…' : 'Làm mới quota') + '</button>' +
    '</div>' +
    '<div class="usage-acct-list">' + cards + '</div>' +
  '</div>';
}

function renderProviderUsageCards() {
  const host = $('#usage-providers');
  if (!host || !state.overview) return;
  if (host.querySelector('.usage-probe:disabled')) return;

  const sum = state.overview.summary || {};
  const provs = state.config?.providers || [];
  const healthList = state.overview.health || [];
  const byProv = sum.byProvider || [];
  const byModel = sum.byModel || [];
  const accounts = state.overview.chatgptAccounts || [];

  const healthMap = {};
  healthList.forEach((h) => { healthMap[h.providerId] = h; });
  const statsMap = {};
  byProv.forEach((ps) => { statsMap[ps.providerId] = ps; });

  // Merge configured providers with any telemetry-only providers so nothing is hidden
  const ordered = [];
  const seen = new Set();
  provs.forEach((p) => { ordered.push({ id: p.id, cfg: p }); seen.add(p.id); });
  byProv.forEach((ps) => { if (!seen.has(ps.providerId)) { ordered.push({ id: ps.providerId, cfg: null }); seen.add(ps.providerId); } });

  const sumEl = $('#usage-prov-summary');
  if (sumEl) sumEl.textContent = ordered.length + ' nhà cung cấp';

  const refreshBtn = $('#btn-refresh-quota');
  if (refreshBtn) refreshBtn.classList.toggle('hidden', accounts.length === 0);

  if (!ordered.length) {
    host.innerHTML = '<div class="card"><div class="empty-state">Chưa cấu hình nhà cung cấp nào. Mở tab <strong>Kết nối</strong> để thêm mới.</div></div>';
    return;
  }

  host.innerHTML = ordered.map(({ id, cfg }) => {
    const ps = statsMap[id] || {
      providerId: id, requests: 0, errors: 0, inputTokens: 0, outputTokens: 0,
      cacheReadTokens: 0, cacheCreateTokens: 0, cacheHitRatePct: 0, avgLatencyMs: 0, avgTtftMs: 0, equivUsd: 0, cacheSavedUsd: 0,
    };
    const h = healthMap[id];
    const isOAuth = cfg?.auth === 'chatgpt-oauth' || id === 'chatgpt-sub';
    const isOpen = !!state.openUsageProv[id];
    const name = cfg ? (cfg.name || cfg.id) : id;
    const kind = cfg ? providerKindLabel(cfg) : 'Dữ liệu lịch sử';
    const dotCls = !cfg || cfg.enabled === false
      ? ''
      : !h || h.state === 'closed'
        ? ' ok'
        : h.state === 'half-open'
          ? ' warn'
          : ' err';

    const totalTok = Number(ps.inputTokens || 0) + Number(ps.cacheReadTokens || 0) + Number(ps.outputTokens || 0);
    const cachePct = Number(ps.cacheHitRatePct || 0);

    // Compact live quota pill on ChatGPT summary row if loaded
    let quotaPill = '';
    if (isOAuth && state.chatgptUsage) {
      const vals = Object.values(state.chatgptUsage).filter((u) => u && u.status === 'ok' && u.quotas?.session);
      if (vals.length) {
        const bestObj = vals.reduce((a, b) => (Number(b.quotas.session.remainingPct || 0) > Number(a.quotas.session.remainingPct || 0) ? b : a));
        const best = Number(bestObj.quotas.session.remainingPct || 0);
        const winTag = fmtWindowShort(bestObj.quotas.session);
        const cls = best <= 15 ? 'b-err' : best <= 40 ? 'b-warn' : 'b-ok';
        quotaPill = '<span class="badge ' + cls + '" title="Quota ' + esc(winTag) + ' còn lại cao nhất trong các tài khoản ChatGPT đã kết nối">' + esc(winTag) + ' ' + Math.round(best) + '%</span>';
      }
    }

    // Per-model rows for this provider (combine configured models + telemetry)
    const modelStatsForProv = byModel.filter((m) => m.providerId === id);
    const mStatMap = {};
    modelStatsForProv.forEach((m) => { mStatMap[m.modelId] = m; });
    const modelRows = [];
    const seenModels = new Set();
    modelStatsForProv.forEach((m) => {
      seenModels.add(m.modelId);
      const cfgM = cfg && (cfg.models || []).find((x) => x.id === m.modelId);
      modelRows.push({ id: m.modelId, label: (cfgM && cfgM.name) || m.modelId, st: m });
    });
    if (cfg) {
      (cfg.models || []).forEach((cm) => {
        if (!seenModels.has(cm.id)) {
          modelRows.push({
            id: cm.id,
            label: cm.name || cm.id,
            st: { requests: 0, errors: 0, cacheHitRatePct: 0, avgLatencyMs: 0, inputTokens: 0, cacheReadTokens: 0, outputTokens: 0 },
          });
        }
      });
    }

    const modelsTable = '<div class="table-wrap"><table>' +
      '<thead><tr><th>Mô hình</th><th class="num">Yêu cầu / Lỗi</th><th class="num">Cache</th><th class="num">Độ trễ</th><th class="num">Token (Vào / Cache / Ra)</th></tr></thead>' +
      '<tbody>' +
        (modelRows.map((row) => {
          const m = row.st;
          return '<tr>' +
            '<td><strong>' + esc(row.label) + '</strong>' + (row.label !== row.id ? '<div class="mut mono">' + esc(row.id) + '</div>' : '') + '</td>' +
            '<td class="num">' + fmt(m.requests) + (Number(m.errors) > 0 ? ' / <span style="color:var(--by-error)">' + Number(m.errors) + '</span>' : '') + '</td>' +
            '<td class="num"><span class="badge ' + (Number(m.cacheHitRatePct) >= 50 ? 'b-ok' : 'b-gray') + '">' + Number(m.cacheHitRatePct || 0).toFixed(1) + '%</span></td>' +
            '<td class="num">' + (Number(m.avgLatencyMs) ? Number(m.avgLatencyMs) + 'ms' : '—') + '</td>' +
            '<td class="num">' + fmt(m.inputTokens) + ' / ' + fmt(m.cacheReadTokens) + ' / ' + fmt(m.outputTokens) + '</td>' +
          '</tr>';
        }).join('') || '<tr><td colspan="5" class="mut" style="text-align:center;padding:12px;">Chưa ghi nhận mô hình nào cho nhà cung cấp này.</td></tr>') +
      '</tbody></table></div>';

    const errRate = ps.requests > 0 ? ((Number(ps.errors || 0) * 100) / Number(ps.requests)).toFixed(1) : '0.0';
    const healthBadge = h
      ? '<span class="badge ' + (h.state === 'closed' ? 'b-ok' : h.state === 'half-open' ? 'b-warn' : 'b-err') + '">' +
          (h.state === 'closed' ? 'Ổn định' : h.state === 'half-open' ? 'Đang thăm dò' : 'Đã ngắt mạch') +
        '</span>'
      : '';

    return '<details class="usage-prov" data-pid="' + esc(id) + '"' + (isOpen ? ' open' : '') + '>' +
      '<summary>' +
        '<span class="usage-prov-chev" aria-hidden="true"></span>' +
        '<span class="usage-prov-dot' + dotCls + '" aria-hidden="true"></span>' +
        '<span class="usage-prov-main">' +
          '<span class="usage-prov-name">' + esc(name) + '</span>' +
          '<span class="usage-prov-kind">' + esc(kind) + '</span>' +
        '</span>' +
        quotaPill +
        '<span class="spacer"></span>' +
        '<span class="usage-prov-metrics">' +
          '<span><strong>' + fmt(ps.requests) + '</strong> yc</span>' +
          '<span><strong>' + fmt(totalTok) + '</strong> tok</span>' +
          '<span>' + cachePct.toFixed(0) + '% cache</span>' +
          (Number(ps.avgLatencyMs) > 0 ? '<span>' + Number(ps.avgLatencyMs) + 'ms</span>' : '') +
        '</span>' +
      '</summary>' +
      '<div class="usage-prov-body">' +
        '<div class="usage-mini-grid">' +
          '<div class="usage-mini"><div class="usage-mini-k">Yêu cầu</div><div class="usage-mini-v">' + fmt(ps.requests) + '</div><div class="usage-mini-s">' + Number(ps.errors || 0) + ' lỗi (' + errRate + '%)</div></div>' +
          '<div class="usage-mini"><div class="usage-mini-k">Token</div><div class="usage-mini-v">' + fmt(totalTok) + '</div><div class="usage-mini-s">Vào ' + fmt(ps.inputTokens) + ' · Ra ' + fmt(ps.outputTokens) + '</div></div>' +
          '<div class="usage-mini"><div class="usage-mini-k">Prompt cache</div><div class="usage-mini-v">' + cachePct.toFixed(1) + '%</div><div class="usage-mini-s">' + fmt(ps.cacheReadTokens) + ' từ cache</div></div>' +
          '<div class="usage-mini"><div class="usage-mini-k">Độ trễ / Giá trị</div><div class="usage-mini-v">' + (Number(ps.avgLatencyMs) ? Number(ps.avgLatencyMs) + 'ms' : '—') + '</div><div class="usage-mini-s">~$' + Number(ps.equivUsd || 0).toFixed(2) + (Number(ps.avgTtftMs) ? ' · TTFT ' + Number(ps.avgTtftMs) + 'ms' : '') + '</div></div>' +
        '</div>' +
        (isOAuth ? renderChatGPTQuotaSection(id) : '') +
        '<div>' +
          '<div class="usage-subhead" style="margin-bottom:6px;"><span>Mô hình</span>' + healthBadge + '</div>' +
          modelsTable +
        '</div>' +
        '<div class="usage-prov-foot">' +
          '<span class="mut mono" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(cfg ? (cfg.baseUrl || '') : '') + (h && h.lastError ? ' · ' + esc(h.lastError) : '') + '</span>' +
          (cfg ? '<button type="button" class="btn btn-sm usage-probe" data-p="' + esc(id) + '">Thăm dò</button>' : '') +
        '</div>' +
      '</div>' +
    '</details>';
  }).join('');

  host.querySelectorAll('details.usage-prov').forEach((d) => {
    d.addEventListener('toggle', () => {
      const pid = d.dataset.pid;
      state.openUsageProv[pid] = d.open;
      const p = (state.config?.providers || []).find((x) => x.id === pid);
      if (d.open && (p?.auth === 'chatgpt-oauth' || pid === 'chatgpt-sub')) {
        maybeLoadChatGPTUsage(false);
      }
    });
  });
  host.querySelectorAll('.usage-probe').forEach((b) => {
    b.onclick = () => runProbe(b.dataset.p, '', b);
  });
  host.querySelectorAll('.btn-refresh-quota-inline').forEach((b) => {
    b.onclick = () => loadChatGPTUsage(true);
  });
}

function renderUsage() {
  const sum = state.overview.summary || {};
  const tot = sum.totalRequests || 0;
  const errs = sum.totalErrors || 0;
  const pctErr = tot > 0 ? ((errs * 100) / tot).toFixed(1) : '0.0';
  $('#k-req').textContent = fmt(tot);
  $('#k-err').textContent = errs + ' lỗi (' + pctErr + '%)';
  $('#k-cache').textContent = Number(sum.overallCacheHitPct || 0).toFixed(1) + '%';
  $('#k-ctok').textContent = fmt(sum.totalCacheReadTokens) + ' token từ cache';
  $('#k-lat').textContent = (sum.avgLatencyMs || 0) + ' ms';

  const models = sum.byModel || [];
  let ttftSum = 0;
  let ttftCnt = 0;
  models.forEach((m) => { if (m.avgTtftMs > 0) { ttftSum += m.avgTtftMs; ttftCnt++; } });
  $('#k-ttft').textContent = 'TTFT: ' + (ttftCnt ? Math.round(ttftSum / ttftCnt) + ' ms' : '—');

  const sav = sum.savings || {};
  $('#k-save').textContent = '$' + Number(sav.totalEquivUsd || 0).toFixed(2);
  $('#k-csave').textContent = 'Cache tiết kiệm $' + Number(sav.cacheSavedUsd || 0).toFixed(2);

  const ctx = sum.latestContext;
  if (ctx) {
    const pct = Math.min(100, Number(ctx.fillPct || 0));
    $('#ctx-mod').textContent = ctx.modelRef;
    $('#ctx-mod').className = 'badge b-primary';
    $('#ctx-txt').textContent = fmt(ctx.promptTokens) + ' / ' + fmt(ctx.contextWindow) + ' (' + pct.toFixed(1) + '%)';
    const bar = $('#ctx-bar');
    bar.style.width = Math.max(1.5, pct) + '%';
    bar.className = 'fill' + (ctx.advice === 'compact' ? ' danger' : ctx.advice === 'watch' ? ' warn' : '');
  } else {
    $('#ctx-mod').textContent = 'Nhàn rỗi';
    $('#ctx-mod').className = 'badge b-gray';
    $('#ctx-txt').textContent = '0 / 1.0M (0%)';
    $('#ctx-bar').style.width = '0%';
    $('#ctx-bar').className = 'fill';
  }

  renderProviderUsageCards();
  renderChart(state.chartRange === 'hourly' ? (sum.hourly || []) : (sum.daily || []));
}

function renderChart(buckets) {
  const wrap = $('#chart-wrap');
  if (!buckets.length) {
    wrap.innerHTML = '<div class="empty-state" style="padding:36px 8px;">Chưa ghi nhận lưu lượng nào. Hãy thăm dò một nhà cung cấp hoặc gửi yêu cầu thử.</div>';
    return;
  }
  const w = 480, h = 148, padL = 28, padR = 8, padT = 10, padB = 22;
  const maxReq = Math.max(1, ...buckets.map((b) => Number(b.requests || 0)));
  const step = (w - padL - padR) / buckets.length;
  const bw = Math.max(6, Math.min(26, step - 4));
  let bars = '', labels = '';
  buckets.forEach((b, i) => {
    const req = Number(b.requests || 0);
    const errCount = Number(b.errors || 0);
    const x = padL + i * step + (step - bw) / 2;
    const bh = (req / maxReq) * (h - padT - padB);
    const y = h - padB - bh;
    const totTok = Number(b.inputTokens || 0) + Number(b.cacheReadTokens || 0);
    const share = totTok > 0 ? Number(b.cacheReadTokens || 0) / totTok : 0;
    const ch = bh * share;
    const cy = h - padB - ch;
    const keyStr = String(b.key || '');
    const shortKey = keyStr.length > 10 ? keyStr.slice(11) + 'h' : keyStr.slice(5);
    bars += '<g class="chart-hit" opacity="0.9" data-key="' + esc(keyStr) + '" data-req="' + req + '" data-err="' + errCount + '" data-cache="' + esc(fmt(b.cacheReadTokens)) + '" data-pct="' + Math.round(share * 100) + '">' +
      '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, bh).toFixed(1) + '" rx="2.5" fill="' + (errCount > 0 ? 'var(--by-error)' : 'var(--by-primary)') + '" />' +
      (ch > 2 ? '<rect x="' + x.toFixed(1) + '" y="' + cy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + ch.toFixed(1) + '" rx="2" fill="var(--by-success)" opacity="0.9" />' : '') +
    '</g>';
    if (buckets.length <= 10 || i % Math.ceil(buckets.length / 6) === 0) {
      labels += '<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (h - 5) + '" text-anchor="middle" fill="var(--by-fg-muted)" font-size="9.5">' + esc(shortKey) + '</text>';
    }
  });
  const grid = [0, 0.5, 1].map((r) => {
    const y = h - padB - r * (h - padT - padB);
    return '<line x1="' + padL + '" y1="' + y + '" x2="' + (w - padR) + '" y2="' + y + '" stroke="var(--by-line)" stroke-dasharray="2,2" />' +
      '<text x="' + (padL - 5) + '" y="' + (y + 3) + '" text-anchor="end" fill="var(--by-fg-muted)" font-size="9.5">' + Math.round(maxReq * r) + '</text>';
  }).join('');
  wrap.innerHTML = '<svg class="chart-svg" viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">' + grid + bars + labels + '</svg><div class="chart-tip" id="chart-tip"></div>';
  const tip = $('#chart-tip');
  wrap.querySelectorAll('.chart-hit').forEach((g) => {
    g.onmousemove = (e) => {
      const r = wrap.getBoundingClientRect();
      tip.innerHTML = '<strong>' + esc(g.dataset.key) + '</strong><br/>' + esc(g.dataset.req) + ' yêu cầu · ' + esc(g.dataset.err) + ' lỗi<br/>Cache: ' + esc(g.dataset.cache) + ' (' + esc(g.dataset.pct) + '%)';
      tip.style.left = Math.min(r.width - 130, Math.max(4, e.clientX - r.left + 10)) + 'px';
      tip.style.top = Math.max(4, e.clientY - r.top - 44) + 'px';
      tip.classList.add('visible');
    };
    g.onmouseleave = () => tip.classList.remove('visible');
  });
}

/* ---------- Connect: Providers & Progressive Disclosure ---------- */
function renderProviders() {
  const list = state.config?.providers || [];
  if (!list.length) {
    $('#providers-list').innerHTML = '<div class="card"><div class="empty-state">Chưa cấu hình nhà cung cấp nào. Hãy thêm nhà cung cấp API phía trên hoặc đăng nhập ChatGPT.</div></div>';
    return;
  }
  const accounts = state.overview?.chatgptAccounts || [];
  $('#providers-list').innerHTML = list.map((p, pi) => {
    const pid = p.id;
    const settingsOpen = !!state.openSettings[pid];
    const advOpen = !!state.openProvAdvanced[pid];
    const hdrEntries = Object.entries(p.customHeaders || {});
    const disc = state.discovered[pid];
    const isOAuth = p.auth === 'chatgpt-oauth';
    const accountField = (isOAuth || p.api === 'openai-responses') ? (
      '<div class="field"><label>Tài khoản ChatGPT</label>' +
        '<select class="p-account">' +
          '<option value="" ' + (!p.accountId ? 'selected' : '') + '>Pool (tất cả tài khoản đang bật)</option>' +
          accounts.map((a) => '<option value="' + esc(a.id) + '" ' + (p.accountId === a.id ? 'selected' : '') + '>' + esc(a.email || a.name || a.id) + '</option>').join('') +
        '</select>' +
      '</div>'
    ) : '';
    const advSummary = 'Giao thức, xác thực & header tuỳ chỉnh' + (hdrEntries.length ? ' (' + hdrEntries.length + ')' : '');

    return '<div class="prov-card" data-pi="' + pi + '" data-pid="' + esc(pid) + '">' +
      '<div class="prov-head">' +
        '<div class="prov-title">' +
          '<label class="switch">' +
            '<input type="checkbox" class="p-en" aria-label="Bật nhà cung cấp ' + esc(p.name || p.id) + '" ' + (p.enabled ? 'checked' : '') + ' />' +
            '<span class="switch-track" aria-hidden="true"></span>' +
          '</label>' +
          '<span class="prov-name">' + esc(p.name || p.id) + '</span>' +
          '<span class="mut">' + esc(providerKindLabel(p)) + '</span>' +
          '<span class="badge b-gray">' + (p.models || []).length + ' mô hình</span>' +
        '</div>' +
        '<div class="prov-actions">' +
          '<button type="button" class="ghost-btn sm p-probe" aria-label="Kiểm tra nhà cung cấp ' + esc(p.name || p.id) + '">Kiểm tra</button>' +
          '<button type="button" class="ghost-btn sm p-test-tools" aria-label="Kiểm tra gọi tool cho ' + esc(p.name || p.id) + '">Thử tool</button>' +
          '<button type="button" class="btn btn-sm p-toggle">' + (settingsOpen ? 'Đóng' : 'Cài đặt') + '</button>' +
          '<button type="button" class="ghost-btn sm danger p-del" aria-label="Xoá nhà cung cấp ' + esc(p.name || p.id) + '">Xoá</button>' +
        '</div>' +
      '</div>' +
      (settingsOpen ? (
        '<div class="prov-body">' +
          '<div class="grid-2">' +
            '<div class="field"><label>Tên hiển thị</label><input type="text" class="p-name" value="' + esc(p.name || '') + '" placeholder="Nhập tên hiển thị…" /></div>' +
            '<div class="field"><label>Base URL</label><input type="text" class="p-url" value="' + esc(p.baseUrl || '') + '" placeholder="https://api.example.com/v1" /></div>' +
            '<div class="field span-2"><label>API key (giữ nguyên giá trị đã che để không đổi)</label><input type="password" class="p-key" value="' + esc(p.apiKey || '') + '" placeholder="' + (isOAuth ? 'Được quản lý qua ChatGPT OAuth' : 'Nhập API key…') + '" autocomplete="off" /></div>' +
          '</div>' +
          '<details class="disclosure p-adv-details"' + (advOpen ? ' open' : '') + '>' +
            '<summary>' + esc(advSummary) + '</summary>' +
            '<div class="disclosure-body">' +
              '<div class="grid-2">' +
                '<div class="field"><label>Provider ID</label><input type="text" class="p-id" value="' + esc(p.id || '') + '" placeholder="vd: my-provider" /></div>' +
                '<div class="field"><label>Chuẩn API</label>' +
                  '<select class="p-api">' +
                    '<option value="" ' + (!p.api ? 'selected' : '') + '>-- Chọn chuẩn API --</option>' +
                    '<option value="anthropic-messages" ' + (p.api === 'anthropic-messages' ? 'selected' : '') + '>anthropic-messages (/v1/messages)</option>' +
                    '<option value="openai-compatible" ' + (p.api === 'openai-compatible' ? 'selected' : '') + '>openai-compatible (/v1/chat/completions)</option>' +
                    '<option value="openai-responses" ' + (p.api === 'openai-responses' ? 'selected' : '') + '>openai-responses (/v1/responses)</option>' +
                  '</select>' +
                '</div>' +
                '<div class="field"><label>Kiểu header xác thực</label>' +
                  '<select class="p-auth">' +
                    '<option value="" ' + (!p.auth ? 'selected' : '') + '>-- Chọn kiểu xác thực --</option>' +
                    '<option value="apiKey" ' + (p.auth === 'apiKey' ? 'selected' : '') + '>x-api-key</option>' +
                    '<option value="bearer" ' + (p.auth === 'bearer' ? 'selected' : '') + '>Authorization: Bearer</option>' +
                    '<option value="none" ' + (p.auth === 'none' ? 'selected' : '') + '>Không cần (cục bộ)</option>' +
                    '<option value="chatgpt-oauth" ' + (p.auth === 'chatgpt-oauth' ? 'selected' : '') + '>ChatGPT Subscription (OAuth)</option>' +
                  '</select>' +
                '</div>' +
                accountField +
              '</div>' +
              '<div style="margin-top:10px;">' +
                '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">' +
                  '<label class="mut">Header tuỳ chỉnh (tự động che khi lưu)</label>' +
                  '<button type="button" class="btn btn-sm p-add-hdr">Thêm header</button>' +
                '</div>' +
                '<div class="hdr-list">' +
                  hdrEntries.map(([hk, hv], hi) =>
                    '<div class="hdr-row" data-hi="' + hi + '">' +
                      '<input type="text" class="h-k" placeholder="Tên-Header" value="' + esc(hk) + '" />' +
                      '<input type="text" class="h-v" placeholder="Giá trị" value="' + esc(hv) + '" />' +
                      '<button type="button" class="btn btn-sm btn-danger h-del">Gỡ</button>' +
                    '</div>'
                  ).join('') +
                '</div>' +
              '</div>' +
            '</div>' +
          '</details>' +
        '</div>'
      ) : '') +
      '<div class="quick-add-bar">' +
        '<input type="text" class="m-quick-id" placeholder="Thêm Model ID (vd: gpt-5.4, claude-sonnet-4-6)" aria-label="Thêm Model ID vào ' + esc(p.name || p.id) + '" />' +
        '<button type="button" class="btn btn-sm btn-primary m-quick-add">+ Thêm</button>' +
        '<button type="button" class="btn btn-sm p-fetch-models">Lấy danh sách</button>' +
      '</div>' +
      (disc ? renderModelPicker(p, disc) : '') +
      '<div class="model-rows">' + (p.models || []).map((m, mi) => renderModelRow(p, m, mi)).join('') + '</div>' +
    '</div>';
  }).join('');

  bindProviderEvents();
}

function renderModelPicker(p, disc) {
  const have = new Set((p.models || []).map((m) => m.id));
  const filter = (disc.filter || '').toLowerCase();
  const items = (disc.models || []).filter((dm) => !filter || String(dm.id || '').toLowerCase().includes(filter));
  return '<div class="picker-box">' +
    '<div style="display:flex;gap:6px;align-items:center;">' +
      '<input type="text" class="picker-filter" placeholder="Lọc các mô hình vừa tìm thấy…" value="' + esc(disc.filter || '') + '" style="flex:1;" />' +
      '<button type="button" class="btn btn-sm picker-add-all">Thêm tất cả</button>' +
      '<button type="button" class="btn btn-sm picker-close">Đóng</button>' +
    '</div>' +
    '<div class="picker-list">' +
      (items.map((dm) => {
        const added = have.has(dm.id);
        return '<button type="button" class="picker-chip' + (added ? ' added' : '') + '" data-mid="' + esc(dm.id) + '" ' + (added ? 'disabled' : '') + '>' + (added ? '✓ ' : '+ ') + esc(dm.id) + '</button>';
      }).join('') || '<span class="mut">Không có mô hình nào khớp.</span>') +
    '</div>' +
  '</div>';
}

function renderModelRow(p, m, mi) {
  const key = p.id + '::' + m.id;
  const advOpen = !!state.openModel[key];
  const test = state.modelTest[key];
  const mode = m.thinking?.mode || (m.reasoning ? 'anthropic-adaptive' : 'off');
  const pills =
    '<span class="badge b-gray">' + fmt(m.contextWindow || 0) + '</span>' +
    (m.reasoning ? '<span class="badge b-gray">suy luận</span>' : '') +
    ((m.inputs || []).includes('image') ? '<span class="badge b-gray">thị giác</span>' : '');
  const testRes = test
    ? '<span class="m-test-res ' + (test.ok ? 'ok' : 'err') + '" role="status" aria-live="polite" title="' + esc(test.err || '') + '">' + (test.ok ? '✓ ' + (Number(test.ms) || 0) + 'ms' : '✕ lỗi') + '</span>'
    : '';
  return '<div class="model-item" data-mi="' + mi + '" data-mkey="' + esc(key) + '">' +
    '<div class="model-row">' +
      '<label class="switch">' +
        '<input type="checkbox" class="m-en" aria-label="Bật mô hình ' + esc(m.id) + '" ' + (m.enabled ? 'checked' : '') + ' />' +
        '<span class="switch-track" aria-hidden="true"></span>' +
      '</label>' +
      '<span class="m-label" title="' + esc(m.name || m.id) + '">' + esc(m.id) + '</span>' +
      pills + testRes +
      '<span class="spacer"></span>' +
      '<button type="button" class="ghost-btn sm m-test" aria-label="Kiểm tra mô hình ' + esc(m.id) + '">Kiểm tra</button>' +
      '<button type="button" class="ghost-btn sm danger m-del" aria-label="Gỡ mô hình ' + esc(m.id) + '" title="Gỡ mô hình">×</button>' +
    '</div>' +
    '<details class="disclosure model-adv-details" data-mi="' + mi + '" data-mkey="' + esc(key) + '"' + (advOpen ? ' open' : '') + '>' +
      '<summary>Tham số mô hình</summary>' +
      '<div class="model-adv" data-mi="' + mi + '" data-mkey="' + esc(key) + '">' +
        '<div class="grid-2">' +
          '<div class="field"><label>Model ID nguồn (upstream)</label><input type="text" class="m-id" value="' + esc(m.id) + '" /></div>' +
          '<div class="field"><label>Bí danh (alias)</label><input type="text" class="m-alias" value="' + esc(m.alias || '') + '" /></div>' +
          '<div class="field"><label>Tên hiển thị</label><input type="text" class="m-name" value="' + esc(m.name || '') + '" /></div>' +
          '<div class="field"><label>Cửa sổ ngữ cảnh</label><input type="number" class="m-ctx" value="' + (Number(m.contextWindow) || 200000) + '" /></div>' +
          '<div class="field"><label>Token đầu ra tối đa</label><input type="number" class="m-max" value="' + (Number(m.maxTokens) || 32768) + '" /></div>' +
          '<div class="field"><label>Chế độ suy luận (thinking)</label>' +
            '<select class="m-think-mode">' +
              '<option value="anthropic-adaptive" ' + (mode === 'anthropic-adaptive' ? 'selected' : '') + '>anthropic-adaptive</option>' +
              '<option value="enabled" ' + (mode === 'enabled' ? 'selected' : '') + '>enabled (budgetTokens)</option>' +
              '<option value="off" ' + (mode === 'off' ? 'selected' : '') + '>off</option>' +
            '</select>' +
          '</div>' +
          '<div class="field"><label>Mức effort mặc định</label><input type="text" class="m-effort" value="' + esc(m.thinking?.defaultLevel || 'high') + '" /></div>' +
          '<div class="field"><label>Budget tokens (nếu bật)</label><input type="number" class="m-budget" value="' + (Number(m.thinking?.budgetTokens) || 0) + '" /></div>' +
        '</div>' +
        '<div class="field" style="margin-top:8px;"><label>Các mức effort hỗ trợ (cách nhau bằng dấu phẩy)</label><input type="text" class="m-efforts" value="' + esc((m.thinking?.efforts || []).join(', ')) + '" /></div>' +
        '<div class="pills">' +
          '<label class="pill-chk"><input type="checkbox" class="m-in-text" ' + ((m.inputs || ['text']).includes('text') ? 'checked' : '') + ' /> Văn bản</label>' +
          '<label class="pill-chk"><input type="checkbox" class="m-in-img" ' + ((m.inputs || []).includes('image') ? 'checked' : '') + ' /> Hình ảnh</label>' +
          '<label class="pill-chk"><input type="checkbox" class="m-in-vid" ' + ((m.inputs || []).includes('video') ? 'checked' : '') + ' /> Video</label>' +
          '<label class="pill-chk"><input type="checkbox" class="m-tools" ' + (m.supportsTools !== false ? 'checked' : '') + ' /> Công cụ (Tools)</label>' +
          '<label class="pill-chk"><input type="checkbox" class="m-role-orch" ' + (!m.roles?.length || m.roles.includes('orchestrator') ? 'checked' : '') + ' /> Orchestrator</label>' +
          '<label class="pill-chk"><input type="checkbox" class="m-role-exec" ' + (!m.roles?.length || m.roles.includes('executor') ? 'checked' : '') + ' /> Executor</label>' +
        '</div>' +
      '</div>' +
    '</details>' +
  '</div>';
}

function uniqueAlias(base, excludeProviderId = '', extraUsed = null) {
  const clean = String(base || 'model').toLowerCase().replace(/[^a-z0-9._:-]/g, '-');
  const used = new Set(extraUsed || []);
  for (const p of state.config?.providers || []) {
    if (excludeProviderId && p.id === excludeProviderId) continue;
    for (const m of p.models || []) {
      used.add((m.alias || m.id || '').toLowerCase());
    }
  }
  let out = clean;
  if (used.has(out)) {
    let n = 2;
    while (used.has(clean + '-' + n)) n++;
    out = clean + '-' + n;
  }
  if (extraUsed) extraUsed.add(out);
  return out;
}

function bindProviderEvents() {
  $$('.prov-card').forEach((card) => {
    const pi = Number(card.dataset.pi);
    const getP = () => state.config.providers[pi];

    const syncProvBody = (mark = true) => {
      const p = getP();
      if (!p) return;
      p.enabled = card.querySelector('.p-en').checked;
      const body = card.querySelector('.prov-body');
      if (body) {
        const idInput = body.querySelector('.p-id');
        if (idInput) {
          const newId = idInput.value.trim();
          if (newId && newId !== p.id) {
            if (state.openSettings[p.id]) { state.openSettings[newId] = true; delete state.openSettings[p.id]; }
            if (state.openProvAdvanced[p.id]) { state.openProvAdvanced[newId] = true; delete state.openProvAdvanced[p.id]; }
            if (state.discovered[p.id]) { state.discovered[newId] = state.discovered[p.id]; delete state.discovered[p.id]; }
            for (const m of p.models || []) {
              const oldKey = p.id + '::' + m.id;
              const nextKey = newId + '::' + m.id;
              if (state.openModel[oldKey]) { state.openModel[nextKey] = true; delete state.openModel[oldKey]; }
              if (state.modelTest[oldKey]) { state.modelTest[nextKey] = state.modelTest[oldKey]; delete state.modelTest[oldKey]; }
            }
            p.id = newId;
            card.dataset.pid = newId;
          }
        }
        p.name = body.querySelector('.p-name').value.trim();
        p.baseUrl = body.querySelector('.p-url').value.trim();
        p.api = body.querySelector('.p-api').value;
        p.auth = body.querySelector('.p-auth').value;
        p.apiKey = body.querySelector('.p-key').value.trim();
        const acctSel = body.querySelector('.p-account');
        if (acctSel) p.accountId = acctSel.value;

        const hdrs = {};
        body.querySelectorAll('.hdr-row').forEach((hr) => {
          const k = hr.querySelector('.h-k').value.trim();
          const v = hr.querySelector('.h-v').value;
          if (k) hdrs[k] = v;
        });
        p.customHeaders = hdrs;
      }
      if (mark) markDirty(true);
    };

    const syncModelAdv = (box) => {
      const p = getP();
      const mi = Number(box.dataset.mi);
      const m = p && p.models[mi];
      if (!m) return;
      const oldKey = p.id + '::' + m.id;
      const newId = box.querySelector('.m-id').value.trim();
      if (newId && newId !== m.id) {
        if (state.openModel[oldKey]) { state.openModel[p.id + '::' + newId] = true; delete state.openModel[oldKey]; }
        m.id = newId;
      }
      m.alias = box.querySelector('.m-alias').value.trim();
      m.name = box.querySelector('.m-name').value.trim();
      m.contextWindow = Number(box.querySelector('.m-ctx').value) || 200000;
      m.maxTokens = Number(box.querySelector('.m-max').value) || 32768;
      const mode = box.querySelector('.m-think-mode').value;
      m.reasoning = mode !== 'off';
      m.thinking = {
        mode,
        defaultLevel: box.querySelector('.m-effort').value.trim() || 'high',
        budgetTokens: Number(box.querySelector('.m-budget').value) || 0,
        efforts: box.querySelector('.m-efforts').value.split(',').map((s) => s.trim()).filter(Boolean),
      };
      const ins = [];
      if (box.querySelector('.m-in-text').checked) ins.push('text');
      if (box.querySelector('.m-in-img').checked) ins.push('image');
      if (box.querySelector('.m-in-vid').checked) ins.push('video');
      m.inputs = ins.length ? ins : ['text'];
      m.supportsTools = box.querySelector('.m-tools').checked;
      const rOrch = box.querySelector('.m-role-orch')?.checked ?? true;
      const rExec = box.querySelector('.m-role-exec')?.checked ?? true;
      if (rOrch && rExec) m.roles = [];
      else if (rOrch) m.roles = ['orchestrator'];
      else if (rExec) m.roles = ['executor'];
      else m.roles = ['none'];
      markDirty(true);
    };

    card.querySelector('.p-en').addEventListener('change', () => syncProvBody(true));
    card.querySelectorAll('.prov-body input, .prov-body select').forEach((el) => {
      el.addEventListener('change', () => syncProvBody(true));
      el.addEventListener('input', () => syncProvBody(true));
    });
    const provAdvDetails = card.querySelector('.p-adv-details');
    if (provAdvDetails) {
      provAdvDetails.addEventListener('toggle', () => {
        const p = getP();
        if (p) state.openProvAdvanced[p.id] = provAdvDetails.open;
      });
    }

    card.querySelectorAll('.model-item').forEach((item) => {
      const mi = Number(item.dataset.mi);
      item.querySelector('.m-en').addEventListener('change', (e) => {
        const p = getP();
        if (p && p.models[mi]) { p.models[mi].enabled = e.target.checked; markDirty(true); }
      });
      const advDetails = item.querySelector('.model-adv-details');
      if (advDetails) {
        advDetails.addEventListener('toggle', () => {
          const p = getP();
          const m = p && p.models[mi];
          if (m) state.openModel[p.id + '::' + m.id] = advDetails.open;
        });
      }
      const advBox = item.querySelector('.model-adv');
      if (advBox) {
        advBox.querySelectorAll('input, select').forEach((el) => {
          el.addEventListener('change', () => syncModelAdv(advBox));
          el.addEventListener('input', () => syncModelAdv(advBox));
        });
      }
      item.querySelector('.m-test').onclick = async (e) => {
        syncProvBody(false);
        const p = getP();
        const m = p && p.models[mi];
        if (!m) return;
        const key = p.id + '::' + m.id;
        const btn = e.currentTarget;
        btn.disabled = true;
        btn.textContent = '…';
        try {
          const res = await api('/api/test', 'POST', {
            providerId: p.id, modelId: m.id, baseUrl: p.baseUrl, api: p.api,
            auth: p.auth, apiKey: p.apiKey, accountId: p.accountId || '', customHeaders: p.customHeaders || {},
          });
          state.modelTest[key] = { ok: !!res.ok, ms: res.latencyMs || 0, err: res.error || '' };
          if (res.ok) toast(p.id + '/' + m.id + ' OK (' + (res.latencyMs || 0) + 'ms)');
          else toast(m.id + ' thất bại: ' + (res.error || 'lỗi không xác định'), 'err');
        } catch (err) {
          state.modelTest[key] = { ok: false, ms: 0, err: err.message };
          toast('Lỗi kiểm tra: ' + err.message, 'err');
        }
        renderProviders();
        renderModelCatalog();
      };
      item.querySelector('.m-del').onclick = async () => {
        const p = getP();
        const m = p && p.models[mi];
        if (m && !(await confirmDialog({ title: 'Gỡ mô hình', message: 'Gỡ mô hình “' + m.id + '” khỏi ' + (p.name || p.id) + '? Bản nháp này sẽ có hiệu lực sau khi bấm Lưu & Áp dụng.', confirmLabel: 'Gỡ', danger: true }))) return;
        if (m) {
          delete state.openModel[p.id + '::' + m.id];
          delete state.modelTest[p.id + '::' + m.id];
        }
        p.models.splice(mi, 1);
        markDirty(true);
        renderProviders();
        renderRoutingForm();
      };
    });

    card.querySelector('.p-toggle').onclick = () => {
      const p = getP();
      state.openSettings[p.id] = !state.openSettings[p.id];
      renderProviders();
    };
    card.querySelector('.p-probe').onclick = (e) => {
      syncProvBody(false);
      const p = getP();
      runProbe(p, p.models[0]?.id || '', e.currentTarget);
    };
    card.querySelector('.p-test-tools').onclick = (e) => {
      syncProvBody(false);
      const p = getP();
      runToolTest(p, p.models[0]?.id || '', e.currentTarget);
    };
    card.querySelector('.p-fetch-models').onclick = (e) => {
      syncProvBody(false);
      fetchModelsForProvider(pi, e.currentTarget);
    };
    card.querySelector('.p-del').onclick = async () => {
      const p = getP();
      if (!(await confirmDialog({ title: 'Xoá nhà cung cấp', message: 'Xoá nhà cung cấp “' + (p.name || p.id) + '” cùng ' + (p.models || []).length + ' mô hình của nó? Bản nháp này sẽ có hiệu lực sau khi bấm Lưu & Áp dụng.', confirmLabel: 'Xoá', danger: true }))) return;
      delete state.openSettings[p.id];
      delete state.openProvAdvanced[p.id];
      delete state.discovered[p.id];
      state.config.providers.splice(pi, 1);
      markDirty(true);
      renderProviders();
      renderRoutingForm();
    };

    const quickInput = card.querySelector('.m-quick-id');
    const quickAdd = () => {
      const p = getP();
      const id = quickInput.value.trim();
      if (!id) { toast('Vui lòng nhập Model ID trước.', 'err'); return; }
      p.models = p.models || [];
      if (p.models.some((m) => m.id === id)) { toast('Mô hình ' + id + ' đã tồn tại.', 'err'); return; }
      const isReasoning = p.api === 'anthropic-messages' || p.api === 'openai-responses';
      p.models.push({
        id, alias: uniqueAlias(id), name: id, enabled: true,
        inputs: ['text'], reasoning: isReasoning,
        thinking: { mode: isReasoning ? 'anthropic-adaptive' : 'off', efforts: ['low', 'medium', 'high'], defaultLevel: 'high' },
        contextWindow: 128000, maxTokens: 16384, defaultMaxOut: 8192, supportsTools: true,
      });
      quickInput.value = '';
      markDirty(true);
      renderProviders();
      renderRoutingForm();
      toast('Đã thêm ' + id + '. Bấm Lưu & Áp dụng để đồng bộ.');
    };
    card.querySelector('.m-quick-add').onclick = quickAdd;
    quickInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); quickAdd(); } });

    const picker = card.querySelector('.picker-box');
    if (picker) {
      const p = getP();
      const disc = state.discovered[p.id];
      const addDiscovered = (dm) => {
        p.models = p.models || [];
        if (p.models.some((m) => m.id === dm.id)) return false;
        const isReasoning = p.api === 'anthropic-messages' || p.api === 'openai-responses';
        const efforts = (dm.reasoningEfforts && dm.reasoningEfforts.length) ? dm.reasoningEfforts : ['low', 'medium', 'high'];
        p.models.push({
          id: dm.id, alias: uniqueAlias(dm.id), name: dm.name || dm.id, enabled: true,
          inputs: (dm.inputs && dm.inputs.length) ? dm.inputs : ['text'],
          reasoning: dm.reasoning !== undefined ? dm.reasoning !== false : isReasoning,
          thinking: { mode: isReasoning ? 'anthropic-adaptive' : 'off', efforts, defaultLevel: dm.defaultEffort || 'high' },
          contextWindow: dm.contextWindow || 128000, maxTokens: 16384, defaultMaxOut: 8192, supportsTools: true,
        });
        return true;
      };
      const bindPickerChips = () => {
        picker.querySelectorAll('.picker-chip:not(.added)').forEach((chip) => {
          chip.onclick = () => {
            const dm = (disc.models || []).find((x) => x.id === chip.dataset.mid);
            if (dm && addDiscovered(dm)) {
              markDirty(true);
              renderProviders();
              renderRoutingForm();
            }
          };
        });
      };
      picker.querySelector('.picker-filter').addEventListener('input', (e) => {
        disc.filter = e.target.value;
        const listEl = picker.querySelector('.picker-list');
        const have = new Set((p.models || []).map((m) => m.id));
        const filter = disc.filter.toLowerCase();
        const items = (disc.models || []).filter((dm) => !filter || String(dm.id || '').toLowerCase().includes(filter));
        listEl.innerHTML = items.map((dm) => {
          const added = have.has(dm.id);
          return '<button type="button" class="picker-chip' + (added ? ' added' : '') + '" data-mid="' + esc(dm.id) + '" ' + (added ? 'disabled' : '') + '>' + (added ? '✓ ' : '+ ') + esc(dm.id) + '</button>';
        }).join('') || '<span class="mut">Không có mô hình nào khớp.</span>';
        bindPickerChips();
      });
      bindPickerChips();
      picker.querySelector('.picker-add-all').onclick = () => {
        let n = 0;
        for (const dm of disc.models || []) if (addDiscovered(dm)) n++;
        markDirty(true);
        renderProviders();
        renderRoutingForm();
        toast(n ? 'Đã thêm ' + n + ' mô hình. Bấm Lưu & Áp dụng.' : 'Tất cả mô hình tìm thấy đều đã được thêm.');
      };
      picker.querySelector('.picker-close').onclick = () => {
        delete state.discovered[getP().id];
        renderProviders();
      };
    }

    const addHdrBtn = card.querySelector('.p-add-hdr');
    if (addHdrBtn) {
      addHdrBtn.onclick = () => {
        const p = getP();
        p.customHeaders = p.customHeaders || {};
        p.customHeaders['X-Custom-Header-' + (Object.keys(p.customHeaders).length + 1)] = '';
        state.openProvAdvanced[p.id] = true;
        markDirty(true);
        renderProviders();
      };
    }
    card.querySelectorAll('.h-del').forEach((b) => {
      b.onclick = () => {
        b.closest('.hdr-row').remove();
        syncProvBody(true);
      };
    });
  });
}

/* ---------- Routing & Integration Forms ---------- */
function modelOptions() {
  const opts = [];
  for (const p of state.config?.providers || []) {
    for (const m of p.models || []) {
      opts.push({ ref: p.id + '/' + m.id, label: (m.name || m.id) + ' (' + p.id + ')' });
    }
  }
  return opts;
}

function fillSelect(sel, val) {
  const opts = modelOptions();
  const hasVal = !val || opts.some((o) => o.ref === val);
  sel.innerHTML = '<option value="">Chưa thiết lập</option>' +
    opts.map((o) => '<option value="' + esc(o.ref) + '" ' + (o.ref === val ? 'selected' : '') + '>' + esc(o.label) + '</option>').join('') +
    (hasVal ? '' : '<option value="' + esc(val) + '" selected>' + esc(val) + '</option>');
}

function renderRoutingForm() {
  if (!state.config) return;
  const rt = state.config.routing || {};
  const gd = state.config.guardrails || {};
  const srv = state.config.server || {};
  const agy = state.config.antigravity || {};
  fillSelect($('#rt-default'), rt.defaultModel || '');
  fillSelect($('#rt-flash'), rt.tierMap?.flash || '');
  fillSelect($('#rt-flash-lite'), rt.tierMap?.flash_lite || '');
  fillSelect($('#rt-pro'), rt.tierMap?.pro || '');
  fillSelect($('#rt-bg-model'), rt.backgroundModel || '');
  fillSelect($('#rt-mm-model'), rt.multimodalModel || '');

  $('#rt-bg-guard').checked = !!rt.backgroundGuard;
  $('#rt-bg-effort').value = rt.backgroundEffort || 'minimal';
  $('#rt-mm-route').checked = !!rt.multimodalAutoRoute;
  $('#rt-fallback-enabled').checked = !!rt.fallbackEnabled;
  $('#rt-fallback-order').value = (rt.fallbackOrder || []).join('\\n');
  $('#rt-prompt-cache').checked = !!rt.promptCacheControl;

  $('#gd-rpm').value = gd.maxRequestsPerMinute ?? 120;
  $('#gd-concurrent').value = gd.maxConcurrent ?? 12;
  $('#gd-breaker-limit').value = gd.breakerFailureLimit ?? 5;
  $('#gd-breaker-cooldown').value = gd.breakerCooldownSec ?? 30;
  $('#gd-retries').value = gd.maxRetries ?? 1;
  $('#srv-port').value = srv.port ?? 24180;
  $('#srv-allow-lan').checked = !!srv.allowInsecureLan;

  $('#agy-settings-path').value = agy.settingsPath || '';
  $('#agy-prefix').value = agy.modelPrefix || '';
  $('#agy-ide-settings-path').value = agy.ideSettingsPath || '';
  $('#agy-unlock-orch').checked = !!agy.unlockOrchestrator;
}

function collectRoutingAndSync() {
  if (!state.config) return;
  state.config.routing = state.config.routing || {};
  state.config.guardrails = state.config.guardrails || {};
  state.config.server = state.config.server || {};
  state.config.antigravity = state.config.antigravity || {};

  const rt = state.config.routing;
  rt.defaultModel = $('#rt-default').value;
  rt.tierMap = { flash: $('#rt-flash').value, flash_lite: $('#rt-flash-lite').value, pro: $('#rt-pro').value };
  rt.backgroundGuard = $('#rt-bg-guard').checked;
  rt.backgroundModel = $('#rt-bg-model').value;
  rt.backgroundEffort = $('#rt-bg-effort').value;
  rt.multimodalAutoRoute = $('#rt-mm-route').checked;
  rt.multimodalModel = $('#rt-mm-model').value;
  rt.fallbackEnabled = $('#rt-fallback-enabled').checked;
  rt.fallbackOrder = $('#rt-fallback-order').value.split('\\n').map((s) => s.trim()).filter(Boolean);
  rt.promptCacheControl = $('#rt-prompt-cache').checked;

  const gd = state.config.guardrails;
  gd.maxRequestsPerMinute = Number($('#gd-rpm').value) || 0;
  gd.maxConcurrent = Number($('#gd-concurrent').value) || 8;
  gd.breakerFailureLimit = Number($('#gd-breaker-limit').value) || 5;
  gd.breakerCooldownSec = Number($('#gd-breaker-cooldown').value) || 30;
  gd.maxRetries = Number($('#gd-retries').value) || 0;

  state.config.server.port = Number($('#srv-port').value) || 24180;
  state.config.server.allowInsecureLan = $('#srv-allow-lan').checked;
  state.config.antigravity.settingsPath = $('#agy-settings-path').value.trim();
  state.config.antigravity.modelPrefix = $('#agy-prefix').value.trim();
  state.config.antigravity.ideSettingsPath = $('#agy-ide-settings-path').value.trim();
  state.config.antigravity.unlockOrchestrator = $('#agy-unlock-orch').checked;
}

/* ---------- Proxy ---------- */
async function loadProxies() {
  try {
    const out = await api('/api/proxy', 'GET');
    state.proxy = {
      enabled: !!out.enabled,
      proxies: out.proxies || [],
      active: out.active || 0,
      rotating: !!out.rotating,
    };
    state.proxyLoaded = true;
    renderProxy();
  } catch (err) {
    state.proxyLoaded = true;
    renderProxy(err.message);
  }
}

function proxyHealthOf(p) {
  const local = state.proxyTest[p.id];
  if (local) return local;
  return p.health || {};
}

function proxyNextId() {
  const used = new Set((state.proxy.proxies || []).map((p) => p.id));
  let n = used.size + 1;
  while (used.has('proxy-' + n)) n += 1;
  return 'proxy-' + n;
}

async function saveProxies(mutate, okMsg) {
  const draft = {
    enabled: state.proxy.enabled,
    proxies: (state.proxy.proxies || []).map((p) => ({
      id: p.id, label: p.label || '', url: p.url, enabled: !!p.enabled, notes: p.notes || '',
    })),
  };
  if (mutate) mutate(draft);
  try {
    const out = await api('/api/proxy', 'PUT', { enabled: draft.enabled, proxies: draft.proxies });
    state.proxy = {
      enabled: !!out.enabled,
      proxies: out.proxies || [],
      active: out.active || 0,
      rotating: !!out.rotating,
    };
    renderProxy();
    if (okMsg) toast(okMsg);
    return true;
  } catch (err) {
    toast('Cập nhật proxy thất bại: ' + err.message, 'err');
    return false;
  }
}

async function testProxy(id) {
  const p = (state.proxy.proxies || []).find((x) => x.id === id);
  if (!p) return;
  state.proxyBusy = id;
  renderProxy();
  try {
    const out = await api('/api/proxy/test', 'POST', { id, url: p.url });
    state.proxyTest[id] = { alive: !!out.alive, latencyMs: out.latencyMs || 0, error: out.error || '' };
    toast(out.alive ? ('Proxy hoạt động · ' + (out.latencyMs || 0) + 'ms') : ('Proxy chết: ' + (out.error || 'không thể kết nối')), out.alive ? 'ok' : 'err');
  } catch (err) {
    state.proxyTest[id] = { alive: false, latencyMs: 0, error: err.message };
    toast('Kiểm tra proxy thất bại: ' + err.message, 'err');
  } finally {
    state.proxyBusy = '';
    renderProxy();
  }
}

async function testAllProxies() {
  state.proxyBusy = 'all';
  renderProxy();
  try {
    const out = await api('/api/proxy/test-all', 'POST', {});
    (out.results || []).forEach((r) => {
      state.proxyTest[r.id] = { alive: !!r.alive, latencyMs: r.latencyMs || 0, error: r.error || '' };
    });
    toast((out.alive || 0) + ' / ' + (out.total || 0) + ' proxy hoạt động', (out.alive || 0) > 0 ? 'ok' : 'err');
  } catch (err) {
    toast('Kiểm tra proxy thất bại: ' + err.message, 'err');
  } finally {
    state.proxyBusy = '';
    renderProxy();
  }
}

function renderProxy(errorMsg) {
  const host = $('#px-list');
  if (!host) return;
  const host2 = $('#cnt-proxy');
  const list = state.proxy.proxies || [];
  const on = !!state.proxy.enabled;
  if (host2) host2.textContent = list.length ? String(list.length) : '';

  const toggle = $('#px-enabled');
  if (toggle && document.activeElement !== toggle) toggle.checked = on;

  if (errorMsg) {
    host.innerHTML = '<div class="px-empty">Không thể tải danh sách proxy: ' + esc(errorMsg) + '</div>';
    return;
  }
  if (!state.proxyLoaded) {
    host.innerHTML = '<div class="px-empty">Đang tải danh sách proxy…</div>';
    return;
  }
  if (!list.length) {
    host.innerHTML = '<div class="px-empty">Chưa có proxy nào. Hãy dán vào ô trên — dạng <code>host:port</code>, proxy HTTP(S) hoặc SOCKS5 kèm tài khoản.</div>';
    return;
  }

  host.innerHTML = list.map((p) => {
    const editing = state.proxyEditing === p.id;
    const busy = state.proxyBusy === p.id || state.proxyBusy === 'all';
    const h = proxyHealthOf(p);
    const dotCls = h.alive ? 'ok' : (h.error || h.lastError) ? 'err' : 'warn';
    const healthBadge = h.alive
      ? '<span class="badge b-ok" title="Lần kiểm tra gần nhất thành công">live' + (h.latencyMs ? ' · ' + h.latencyMs + 'ms' : '') + '</span>'
      : (h.error || h.lastError)
        ? '<span class="badge b-err" title="' + esc(h.error || h.lastError) + '">die</span>'
        : '<span class="badge" title="Chưa kiểm tra">chưa thử</span>';
    const offBadge = !on ? '<span class="badge b-warn">proxy tắt</span>' : '';
    const noteText = (p.notes || '').replace(/^auto-disabled:?\s*/i, '');
    const noteBadge = noteText ? '<span class="badge b-warn" title="' + esc(noteText) + '">tự tắt</span>' : '';

    const editRow = editing
      ? '<div class="px-edit">' +
          '<input type="text" class="px-label px-e-label" value="' + esc(p.label || '') + '" placeholder="Nhãn" aria-label="Nhãn proxy" />' +
          '<input type="text" class="px-e-url" value="' + esc(p.url) + '" placeholder="host:port hoặc scheme://user:pass@host:port" aria-label="URL proxy" style="font-family:var(--by-mono);" />' +
          '<button type="button" class="btn btn-primary btn-sm px-save">Lưu</button>' +
          '<button type="button" class="ghost-btn sm px-cancel">Huỷ</button>' +
        '</div>'
      : '';

    return '<div class="px-row' + (p.enabled ? '' : ' is-off') + '" data-pid="' + esc(p.id) + '">' +
      '<label class="switch" title="Đưa vào danh sách xoay vòng">' +
        '<input type="checkbox" class="px-en" ' + (p.enabled ? 'checked' : '') + (busy ? ' disabled' : '') + ' aria-label="Bật proxy ' + esc(p.label || p.id) + '" />' +
        '<span class="switch-track" aria-hidden="true"></span>' +
      '</label>' +
      '<div class="px-id">' +
        '<div class="px-name">' + esc(p.label || p.host || p.id) + '</div>' +
        '<div class="px-url" title="' + esc(p.url) + '">' + esc(p.url) + '</div>' +
        '<div class="px-meta">' +
          '<span class="px-dot ' + dotCls + '" aria-hidden="true"></span>' +
          (p.scheme ? '<span class="badge b-gray">' + esc(p.scheme) + '</span>' : '') +
          healthBadge + offBadge + noteBadge +
        '</div>' +
      '</div>' +
      '<div class="px-actions">' +
        '<button type="button" class="ghost-btn sm px-test" ' + (busy ? 'disabled' : '') + '>' + (busy ? 'Đang thử…' : 'Kiểm tra') + '</button>' +
        '<button type="button" class="ghost-btn sm px-edit-btn">' + (editing ? 'Đóng' : 'Sửa') + '</button>' +
        '<button type="button" class="ghost-btn sm danger px-del">Xoá</button>' +
      '</div>' +
      editRow +
    '</div>';
  }).join('');

  host.querySelectorAll('.px-row').forEach((row) => {
    const id = row.dataset.pid;
    const en = row.querySelector('.px-en');
    if (en) {
      en.onchange = () => saveProxies((d) => {
        const t = d.proxies.find((x) => x.id === id);
        if (t) { t.enabled = en.checked; t.notes = ''; }
      });
    }
    const testBtn = row.querySelector('.px-test');
    if (testBtn) testBtn.onclick = () => testProxy(id);
    const editBtn = row.querySelector('.px-edit-btn');
    if (editBtn) editBtn.onclick = () => {
      state.proxyEditing = state.proxyEditing === id ? '' : id;
      renderProxy();
      const freshRow = $('#px-list').querySelector('.px-row[data-pid="' + id + '"]');
      const inp = freshRow ? freshRow.querySelector('.px-e-url') : null;
      if (inp) { inp.focus(); inp.select(); }
    };
    const saveBtn = row.querySelector('.px-save');
    if (saveBtn) saveBtn.onclick = async () => {
      const label = row.querySelector('.px-e-label')?.value.trim() || '';
      const url = row.querySelector('.px-e-url')?.value.trim() || '';
      if (!url) { toast('Vui lòng nhập URL proxy.', 'err'); return; }
      const ok = await saveProxies((d) => {
        const t = d.proxies.find((x) => x.id === id);
        if (t) { t.label = label; t.url = url; t.notes = ''; }
      }, 'Đã lưu proxy.');
      if (ok) { state.proxyEditing = ''; delete state.proxyTest[id]; renderProxy(); }
    };
    const cancelBtn = row.querySelector('.px-cancel');
    if (cancelBtn) cancelBtn.onclick = () => { state.proxyEditing = ''; renderProxy(); };
    const delBtn = row.querySelector('.px-del');
    if (delBtn) delBtn.onclick = async () => {
      const p = (state.proxy.proxies || []).find((x) => x.id === id);
      const ok = await confirmDialog({
        title: 'Xoá proxy',
        message: 'Gỡ "' + ((p && (p.label || p.host)) || id) + '" khỏi danh sách proxy? Các yêu cầu sẽ không còn xoay vòng qua proxy này.',
        confirmLabel: 'Xoá',
        danger: true,
      });
      if (!ok) return;
      await saveProxies((d) => { d.proxies = d.proxies.filter((x) => x.id !== id); }, 'Đã xoá proxy.');
      delete state.proxyTest[id];
      if (state.proxyEditing === id) state.proxyEditing = '';
      renderProxy();
    };
  });
}

/* ---------- Activity (Feed) ---------- */
function renderActivity() {
  const list = (state.overview.summary?.recentRequests || []).filter((r) => {
    if (state.feedQF === 'err' && !(r.statusCode >= 400 || r.error)) return false;
    if (state.feedQF === 'cached' && !(r.cacheReadTokens > 0)) return false;
    if (state.feedQF === 'reroute' && r.routeReason === 'direct') return false;
    if (!state.feedSearch) return true;
    const hay = (r.requestedModel + ' ' + r.modelRef + ' ' + r.routeReason + ' ' + r.statusCode + ' ' + (r.accountId || '') + ' ' + (r.error || '')).toLowerCase();
    return hay.includes(state.feedSearch.toLowerCase());
  });
  $('#feed-list').innerHTML = list.map((r) => {
    const t = new Date(r.timestamp).toLocaleTimeString([], { hour12: false });
    const statusNum = Number(r.statusCode) || 0;
    const sc = statusNum < 300 ? 'b-ok' : statusNum < 500 ? 'b-warn' : 'b-err';
    const rc = r.routeReason === 'multimodal-reroute' ? 'b-primary' : r.routeReason === 'background-guard' ? 'b-warn' : r.fallbackUsed ? 'b-err' : 'b-gray';
    return '<div class="list-row" style="flex-direction:column;align-items:stretch;gap:4px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;">' +
        '<div style="min-width:0;"><code>' + esc(r.requestedModel) + '</code> › <strong>' + esc(r.modelRef) + '</strong></div>' +
        '<div style="display:flex;align-items:center;gap:4px;flex-wrap:wrap;">' +
          '<span class="badge ' + rc + '">' + esc(r.routeReason) + '</span>' +
          (r.accountId ? '<span class="badge b-gray" title="Tài khoản ChatGPT">' + esc(String(r.accountId).replace(/^chatgpt-codex-/, 'acct:')) + '</span>' : '') +
          (r.effort ? '<span class="badge b-gray">' + esc(r.effort) + '</span>' : '') +
          '<span class="badge ' + sc + '">' + statusNum + '</span>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;" class="mut mono">' +
        '<span>' + esc(t) + (r.stream ? ' · SSE' : '') + ' · ' + (Number(r.latencyMs) || 0) + 'ms' + (r.ttftMs ? ' (TTFT ' + (Number(r.ttftMs) || 0) + 'ms)' : '') + '</span>' +
        '<span>Vào ' + fmt(r.inputTokens) + ' · Cache ' + fmt(r.cacheReadTokens) + ' · Ra ' + fmt(r.outputTokens) + '</span>' +
      '</div>' +
      (r.error ? '<div class="mut" style="color:var(--by-error);">' + esc(r.error) + '</div>' : '') +
    '</div>';
  }).join('') || '<div class="empty-state">Chưa có yêu cầu nào khớp bộ lọc.</div>';
}

/* ---------- Integration (Antigravity Sync) ---------- */
function renderIntegration() {
  const agy = state.overview.antigravity;
  if (!agy) return;
  const dh = agy.desktopHook || {};
  const ide = agy.ide || {};
  const syncedLen = (agy.syncedKeys || []).length;
  const pendingLen = (agy.pendingKeys || []).length;
  const dBadge = dh.installed ? '<span class="badge b-ok">Desktop hook đang bật</span>' : '<span class="badge b-warn">Desktop hook chưa bật</span>';
  const cBadge = pendingLen === 0 && syncedLen > 0
    ? '<span class="badge b-ok">CLI: đã đồng bộ ' + syncedLen + '</span>'
    : '<span class="badge b-warn">CLI: chờ đồng bộ ' + pendingLen + '</span>';
  const iBadge = !ide.installed
    ? '<span class="badge b-gray">Chưa phát hiện IDE</span>'
    : ide.inSync ? '<span class="badge b-ok">IDE đã đồng bộ</span>' : '<span class="badge b-warn">IDE chờ đồng bộ</span>';
  $('#sync-status-box').innerHTML =
    '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;">' + dBadge + cBadge + iBadge + '</div>' +
    '<div class="mut">Hook: <code>' + esc(dh.rcFile || dh.envFile || '—') + '</code></div>' +
    '<div class="mut">Cài đặt: <code>' + esc(agy.settingsPath || '—') + '</code>' + (agy.backupExists ? ' · đã có bản sao lưu .agymodel.bak' : '') + '</div>' +
    (ide.installed ? '<div class="mut">IDE: <code>' + esc(ide.settingsPath || '—') + '</code>' + (ide.backupExists ? ' · đã có bản sao lưu .agymodel.bak' : '') + (ide.note ? ' · ' + esc(ide.note) : '') + '</div>' : '') +
    '<div class="mut" style="margin-top:6px;">Các mô hình Google, Claude và GPT gốc được giữ nguyên; chỉ bổ sung mục của AgyModel. Nếu mô hình mới đồng bộ chưa hiển thị, hãy khởi động lại Antigravity.</div>';
  $('#agy-snippet').textContent = JSON.stringify({ modelProvider: 'gemini', customModelsConfig: { customModels: agy.snippet || [] } }, null, 2);
}

/* ---------- Save, Sync & Probes ---------- */
async function saveConfig() {
  if (!state.config || state.savingConfig) return false;
  collectRoutingAndSync();
  for (const p of state.config.providers || []) {
    const label = p.name || p.id || 'chưa đặt tên';
    if (!p.baseUrl) { toast('Vui lòng nhập Base URL cho nhà cung cấp “' + label + '”.', 'err'); return false; }
    if (!p.api) { toast('Vui lòng chọn Chuẩn API cho nhà cung cấp “' + label + '”.', 'err'); return false; }
    if (!p.auth) { toast('Vui lòng chọn Kiểu header xác thực cho nhà cung cấp “' + label + '”.', 'err'); return false; }
  }
  const btn = $('#btn-save');
  const pendingBtn = $('#btn-pending-apply');
  state.savingConfig = true;
  if (btn) btn.disabled = true;
  if (pendingBtn) pendingBtn.disabled = true;
  try {
    const res = await api('/api/config', 'PUT', state.config);
    state.config = res.config || state.config;
    if (res.antigravity) {
      state.overview = { ...(state.overview || {}), antigravity: res.antigravity };
    }
    state.savingConfig = false;
    markDirty(false, false);

    const changed = extractSettingsChanged(res);
    if (res.syncError) {
      toast('Đã lưu cấu hình. Lưu ý đồng bộ Antigravity: ' + res.syncError, 'err');
    } else if (res.synced) {
      if (changed) {
        showRestartHint('Đã cập nhật cài đặt Antigravity. Nếu mô hình mới hoặc vừa thay đổi chưa hiện trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).');
        toast('Đã lưu & áp dụng. Hãy khởi động lại Antigravity nếu chưa thấy mô hình.');
      } else {
        toast('Đã lưu & áp dụng.');
      }
    } else {
      toast('Đã lưu cấu hình.');
    }
    await loadAll(false);
    return true;
  } catch (err) {
    state.savingConfig = false;
    toast('Lưu thất bại: ' + err.message, 'err');
    return false;
  } finally {
    state.savingConfig = false;
    if (btn) btn.disabled = false;
    if (pendingBtn) pendingBtn.disabled = false;
  }
}

async function applyAntigravitySync(triggerBtn) {
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    if (state.dirty) {
      /* PUT /api/config already executes ?sync=1 and surfaces any syncError/settingsChanged. */
      await saveConfig();
      return;
    }
    const res = await api('/api/antigravity/sync', 'POST', { action: 'apply' });
    if (res.antigravity) {
      state.overview = { ...(state.overview || {}), antigravity: res.antigravity };
    }
    if (extractSettingsChanged(res)) {
      showRestartHint('Đã cập nhật cài đặt Antigravity. Nếu mô hình mới hoặc vừa thay đổi chưa hiện trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).');
      toast('Đã áp dụng tích hợp Antigravity. Hãy khởi động lại Antigravity nếu chưa thấy mô hình.');
    } else {
      toast('Đã áp dụng tích hợp Antigravity.');
    }
    await loadAll(true);
  } catch (err) {
    toast('Áp dụng thất bại: ' + err.message, 'err');
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

async function runProbe(providerOrId, modelId, btn) {
  const payload = typeof providerOrId === 'object' && providerOrId !== null
    ? {
        providerId: providerOrId.id,
        modelId: modelId || providerOrId.models?.[0]?.id || '',
        baseUrl: providerOrId.baseUrl,
        api: providerOrId.api,
        auth: providerOrId.auth,
        apiKey: providerOrId.apiKey,
        accountId: providerOrId.accountId || '',
        customHeaders: providerOrId.customHeaders || {},
      }
    : { providerId: providerOrId, modelId: modelId || '' };
  const old = btn.textContent;
  const fromCatalog = btn.classList.contains('cat-test');
  btn.disabled = true;
  btn.textContent = '…';
  try {
    const res = await api('/api/test', 'POST', payload);
    const testedMid = res.modelId || payload.modelId;
    if (payload.providerId && testedMid) {
      state.modelTest[payload.providerId + '::' + testedMid] = {
        ok: !!res.ok,
        ms: res.latencyMs || 0,
        err: res.error || '',
      };
    }
    if (res.ok) toast(res.providerId + '/' + res.modelId + ' OK (' + res.latencyMs + 'ms)');
    else toast(res.providerId + ' thất bại: ' + res.error, 'err');
    await loadAll(true);
  } catch (err) {
    if (payload.providerId && payload.modelId) {
      state.modelTest[payload.providerId + '::' + payload.modelId] = { ok: false, ms: 0, err: err.message };
    }
    toast('Lỗi thăm dò: ' + err.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
    if (fromCatalog) {
      const hadFocus = document.activeElement === btn;
      renderModelCatalog();
      if (hadFocus && payload.providerId && payload.modelId) {
        const nextBtn = Array.from(document.querySelectorAll('#models-catalog .cat-test')).find(
          (x) => x.dataset.p === payload.providerId && x.dataset.m === payload.modelId
        );
        if (nextBtn) nextBtn.focus();
      }
    }
  }
}

async function runToolTest(providerOrId, modelId, btn) {
  const payload = typeof providerOrId === 'object' && providerOrId !== null
    ? {
        providerId: providerOrId.id,
        modelId: modelId || providerOrId.models?.[0]?.id || '',
        baseUrl: providerOrId.baseUrl,
        api: providerOrId.api,
        auth: providerOrId.auth,
        apiKey: providerOrId.apiKey,
        accountId: providerOrId.accountId || '',
        customHeaders: providerOrId.customHeaders || {},
      }
    : { providerId: providerOrId, modelId: modelId || '' };
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '…';
  try {
    const res = await api('/api/test-tools', 'POST', payload);
    if (res.ok) toast(res.providerId + '/' + res.modelId + ' gọi tool OK (' + res.latencyMs + 'ms)');
    else toast('Kiểm tra gọi tool thất bại: ' + res.error, 'err');
  } catch (err) {
    toast('Lỗi kiểm tra gọi tool: ' + err.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

/* ---------- ChatGPT OAuth Pool ---------- */
function fmtCooldown(ms) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  if (sec >= 60) return Math.floor(sec / 60) + 'm ' + (sec % 60) + 's';
  return sec + 's';
}

function renderChatGPTAccounts() {
  const el = $('#chatgpt-accounts');
  if (!el) return;
  const list = state.overview?.chatgptAccounts || [];
  const pool = state.overview?.chatgptPool || { strategy: 'fill-first', stickyLimit: 3 };
  const now = Date.now();
  const ready = list.filter((a) => !a.disabled && a.status === 'connected' && !(a.cooldownUntil > now)).length;

  const readyEl = $('#chatgpt-pool-ready');
  if (readyEl) {
    readyEl.textContent = ready + '/' + list.length + ' sẵn sàng';
    readyEl.className = 'badge ' + (list.length === 0 ? 'b-gray' : ready > 0 ? 'b-ok' : 'b-warn');
  }
  const stratEl = $('#chatgpt-pool-strategy');
  if (stratEl && document.activeElement !== stratEl) stratEl.value = pool.strategy || 'fill-first';
  const stickyEl = $('#chatgpt-pool-sticky');
  if (stickyEl && document.activeElement !== stickyEl) stickyEl.value = pool.stickyLimit || 3;
  const stickyWrap = $('#chatgpt-sticky-wrap');
  if (stickyWrap) stickyWrap.classList.toggle('hidden', (pool.strategy || 'fill-first') !== 'round-robin');
  const resetBtn = $('#btn-chatgpt-reset-cooldowns');
  if (resetBtn) resetBtn.classList.toggle('hidden', !list.some((a) => a.cooldownUntil > now));

  if (!list.length) {
    el.innerHTML = 'Chưa có tài khoản ChatGPT nào. Bấm <strong>+ Thêm tài khoản</strong> (Codex OAuth dùng được cả gói Free) hoặc <strong>Nhập ~/.codex</strong>.';
    return;
  }
  el.innerHTML = list.map((a, i) => {
    const cooling = a.cooldownUntil > now;
    let statusBadge;
    if (a.disabled) statusBadge = '<span class="badge b-gray">Đang tắt</span>';
    else if (a.status === 'reauth_required') statusBadge = '<span class="badge b-err">Cần đăng nhập lại</span>';
    else if (cooling) statusBadge = '<span class="badge b-warn" data-cooldown-until="' + (Number(a.cooldownUntil) || 0) + '" title="' + esc(a.cooldownReason || 'đạt giới hạn tần suất') + '">Cooldown ' + fmtCooldown(a.cooldownUntil - now) + '</span>';
    else statusBadge = '<span class="badge b-ok">Sẵn sàng</span>';
    return '<div class="acct-row">' +
      '<label class="switch">' +
        '<input type="checkbox" class="cgpt-en" aria-label="Bật tài khoản ' + esc(a.email || a.name || a.id) + ' trong pool" data-id="' + esc(a.id) + '" ' + (a.disabled ? '' : 'checked') + ' />' +
        '<span class="switch-track" aria-hidden="true"></span>' +
      '</label>' +
      '<span class="acct-name">' + esc(a.email || a.name || a.id) + '</span>' +
      '<span class="badge b-gray">' + esc(a.authMode || 'codex') + (a.planType ? ' · ' + esc(a.planType) : '') + '</span>' +
      statusBadge +
      (cooling && !a.disabled ? '<button type="button" class="btn btn-sm cgpt-reset" data-id="' + esc(a.id) + '">Đặt lại</button>' : '') +
      (a.status === 'reauth_required' ? '<button type="button" class="btn btn-sm cgpt-reauth" data-id="' + esc(a.id) + '">Đăng nhập lại</button>' : '') +
      (Number(a.requestCount) ? '<span class="badge b-gray" title="Số yêu cầu đã phục vụ trong phiên này">' + Number(a.requestCount) + ' yc</span>' : '') +
      '<span class="spacer"></span>' +
      '<button type="button" class="icon-btn sm cgpt-up" data-i="' + i + '" title="Đẩy lên (ưu tiên cao hơn)" aria-label="Đẩy tài khoản lên" ' + (i === 0 ? 'disabled' : '') + '>↑</button>' +
      '<button type="button" class="icon-btn sm cgpt-down" data-i="' + i + '" title="Đẩy xuống" aria-label="Đẩy tài khoản xuống" ' + (i === list.length - 1 ? 'disabled' : '') + '>↓</button>' +
      '<button type="button" class="ghost-btn sm danger cgpt-del" data-id="' + esc(a.id) + '" aria-label="Đăng xuất ' + esc(a.email || a.name || a.id) + '" title="Đăng xuất">×</button>' +
    '</div>';
  }).join('');

  el.querySelectorAll('.cgpt-en').forEach((b) => {
    b.onchange = async () => {
      try {
        await api('/api/chatgpt/toggle', 'POST', { accountId: b.dataset.id, enabled: b.checked });
        toast(b.checked ? 'Đã bật tài khoản.' : 'Đã tắt tài khoản.');
        loadAll(true);
      } catch (err) { toast('Thay đổi trạng thái thất bại: ' + err.message, 'err'); b.checked = !b.checked; }
    };
  });
  el.querySelectorAll('.cgpt-reset').forEach((b) => {
    b.onclick = async () => {
      try {
        await api('/api/chatgpt/reset-cooldown', 'POST', { accountId: b.dataset.id });
        toast('Đã xoá cooldown.');
        loadAll(true);
      } catch (err) { toast('Đặt lại thất bại: ' + err.message, 'err'); }
    };
  });
  el.querySelectorAll('.cgpt-reauth').forEach((b) => {
    b.onclick = () => {
      const mode = list.find((a) => a.id === b.dataset.id)?.authMode || 'codex';
      const modeSel = $('#chatgpt-auth-mode');
      if (modeSel) modeSel.value = mode;
      $('#btn-chatgpt-signin').click();
    };
  });
  const reorder = async (from, to) => {
    const ids = list.map((a) => a.id);
    if (to < 0 || to >= ids.length) return;
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    try {
      await api('/api/chatgpt/reorder', 'POST', { order: ids });
      loadAll(true);
    } catch (err) { toast('Đổi thứ tự thất bại: ' + err.message, 'err'); }
  };
  el.querySelectorAll('.cgpt-up').forEach((b) => { b.onclick = () => reorder(Number(b.dataset.i), Number(b.dataset.i) - 1); });
  el.querySelectorAll('.cgpt-down').forEach((b) => { b.onclick = () => reorder(Number(b.dataset.i), Number(b.dataset.i) + 1); });
  el.querySelectorAll('.cgpt-del').forEach((b) => {
    b.onclick = async () => {
      const account = list.find((a) => a.id === b.dataset.id);
      if (!(await confirmDialog({ title: 'Đăng xuất tài khoản ChatGPT', message: 'Đăng xuất và gỡ tài khoản ChatGPT “' + (account?.email || account?.name || b.dataset.id) + '”? Thao tác này có hiệu lực ngay lập tức.', confirmLabel: 'Đăng xuất', danger: true }))) return;
      try {
        await api('/api/chatgpt/remove', 'POST', { accountId: b.dataset.id });
        toast('Đã gỡ tài khoản ChatGPT.');
        loadAll(true);
      } catch (err) { toast('Đăng xuất thất bại: ' + err.message, 'err'); }
    };
  });
}

setInterval(() => {
  const now = Date.now();
  document.querySelectorAll('[data-cooldown-until]').forEach((el) => {
    const until = Number(el.dataset.cooldownUntil || 0);
    if (until <= now) { el.textContent = 'Sẵn sàng'; el.className = 'badge b-ok'; return; }
    el.textContent = 'Cooldown ' + fmtCooldown(until - now);
  });
}, 1000);

/* ---------- Discovery & Presets ---------- */
async function detectLocalRuntimes(btn) {
  if (!state.config) { toast('Gateway đang ngoại tuyến — chưa thể quét.', 'err'); return; }
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Đang quét…';
  try {
    const res = await api('/api/detect-local', 'GET');
    const rts = res.runtimes || [];
    if (!rts.length) { toast('Không tìm thấy runtime cục bộ nào (Ollama/LM Studio/vLLM/llama.cpp).', 'err'); return; }
    for (const rt of rts) {
      if (!rt.models?.length) continue;
      const batchUsed = new Set();
      const models = rt.models.map((mid) => ({
        id: mid, alias: uniqueAlias(mid, rt.id, batchUsed), name: mid, enabled: true,
        inputs: ['text'], reasoning: false, thinking: { mode: 'off', efforts: ['low', 'medium', 'high'], defaultLevel: 'high' },
        contextWindow: 128000, maxTokens: 16384, defaultMaxOut: 8192, supportsTools: true,
      }));
      const existing = state.config.providers.find((p) => p.id === rt.id);
      if (existing) {
        const have = new Set((existing.models || []).map((m) => m.id));
        for (const m of models) if (!have.has(m.id)) existing.models.push(m);
      } else {
        state.config.providers.push({
          id: rt.id, name: rt.name, enabled: true, api: rt.api, baseUrl: rt.baseUrl, auth: 'none', apiKey: '', source: 'local', models,
        });
      }
    }
    markDirty(true);
    renderProviders();
    renderRoutingForm();
    toast('Đã phát hiện ' + rts.length + ' runtime cục bộ. Bấm Lưu & Áp dụng.');
  } catch (err) {
    toast('Quét thất bại: ' + err.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

async function fetchModelsForProvider(pi, btn) {
  const p = state.config.providers[pi];
  if (!p || !p.baseUrl) { toast('Vui lòng nhập Base URL trước (trong mục Cài đặt).', 'err'); return; }
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Đang lấy…';
  try {
    const res = await api('/api/models', 'POST', {
      providerId: p.id,
      baseUrl: p.baseUrl,
      api: p.api,
      auth: p.auth,
      apiKey: p.apiKey,
      accountId: p.accountId || '',
      customHeaders: p.customHeaders || {},
    });
    if (!res.ok) throw new Error(res.error || 'không lấy được danh sách mô hình');
    const discovered = res.models || [];
    if (!discovered.length) { toast('Upstream không trả về mô hình nào.', 'err'); return; }
    state.discovered[p.id] = { models: discovered, filter: '' };
    renderProviders();
    toast('Tìm thấy ' + discovered.length + ' mô hình — bấm vào từng tên để thêm.');
  } catch (err) {
    toast('Lấy danh sách mô hình thất bại: ' + err.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

function addProviderPreset(kind) {
  if (!state.config) { toast('Gateway đang ngoại tuyến — chưa thể thêm nhà cung cấp.', 'err'); return; }
  const n = state.config.providers.length + 1;
  if (kind === 'custom') {
    const id = 'custom-' + n;
    state.config.providers.push({
      id,
      name: '',
      enabled: true,
      api: '',
      baseUrl: '',
      auth: '',
      apiKey: '',
      source: 'manual',
      models: [],
    });
    state.openSettings[id] = true;
    state.openProvAdvanced[id] = true;
    markDirty(true);
    renderProviders();
    renderRoutingForm();
    return;
  }
  const presets = {
    anthropic: { id: 'anthropic-' + n, name: 'Anthropic ' + n, api: 'anthropic-messages', auth: 'apiKey', baseUrl: 'https://api.anthropic.com', model: 'claude-sonnet-4-5' },
    openai: { id: 'openai-' + n, name: 'OpenAI ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1' },
    'openai-responses': { id: 'openai-resp-' + n, name: 'OpenAI Responses ' + n, api: 'openai-responses', auth: 'bearer', baseUrl: 'https://api.openai.com/v1', model: 'gpt-5.4' },
    openrouter: { id: 'openrouter-' + n, name: 'OpenRouter ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://openrouter.ai/api/v1', model: 'anthropic/claude-sonnet-4.5' },
    deepseek: { id: 'deepseek-' + n, name: 'DeepSeek ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    groq: { id: 'groq-' + n, name: 'Groq ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile' },
    together: { id: 'together-' + n, name: 'Together AI ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.together.xyz/v1', model: 'meta-llama/Llama-3.3-70B-Instruct-Turbo' },
    fireworks: { id: 'fireworks-' + n, name: 'Fireworks AI ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.fireworks.ai/inference/v1', model: 'accounts/fireworks/models/deepseek-v3' },
    gemini: { id: 'gemini-api-' + n, name: 'Google AI Studio ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-pro' },
    qwen: { id: 'qwen-' + n, name: 'Qwen / DashScope ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', model: 'qwen-max' },
    zai: { id: 'zai-' + n, name: 'Z.ai / GLM ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.z.ai/api/paas/v4', model: 'glm-5.3' },
    kimi: { id: 'kimi-' + n, name: 'Moonshot / Kimi ' + n, api: 'openai-compatible', auth: 'bearer', baseUrl: 'https://api.moonshot.ai/v1', model: 'kimi-k2.5' },
    ollama: { id: 'ollama-' + n, name: 'Ollama (Local) ' + n, api: 'openai-compatible', auth: 'none', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3.3' },
    lmstudio: { id: 'lmstudio-' + n, name: 'LM Studio (Local) ' + n, api: 'openai-compatible', auth: 'none', baseUrl: 'http://127.0.0.1:1234/v1', model: 'local-model' },
  };
  const p = presets[kind] || presets.openai;
  const isReasoning = p.api === 'anthropic-messages' || p.api === 'openai-responses';
  state.config.providers.push({
    id: p.id, name: p.name, enabled: true, api: p.api, baseUrl: p.baseUrl, auth: p.auth, apiKey: '', source: p.auth === 'none' ? 'local' : 'manual',
    models: [{
      id: p.model, alias: uniqueAlias(p.model), name: p.model, enabled: true, inputs: ['text'],
      reasoning: isReasoning, thinking: { mode: isReasoning ? 'anthropic-adaptive' : 'off', efforts: ['low', 'medium', 'high'], defaultLevel: 'high' },
      contextWindow: 200000, maxTokens: 32768, defaultMaxOut: 16384, supportsTools: true,
    }],
  });
  state.openSettings[p.id] = true;
  markDirty(true);
  renderProviders();
  renderRoutingForm();
}

/* ---------- Init ---------- */
function init() {
  syncTheme();
  new MutationObserver(() => syncTheme()).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  });
  if (window.matchMedia) {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', syncTheme);
  }
  requestAnimationFrame(syncTheme);

  $$('#tabs .tab').forEach((b) => { b.onclick = () => setTab(b.dataset.tab); });
  $$('#more-tabs .subtab').forEach((b) => { b.onclick = () => setSubview(b.dataset.sub); });
  bindTablistKeys('#tabs', '.tab', (b) => setTab(b.dataset.tab));
  bindTablistKeys('#more-tabs', '.subtab', (b) => setSubview(b.dataset.sub));

  $('#model-search').oninput = (e) => { state.modelSearch = e.target.value; renderModelCatalog(); };
  $$('#chart-range .seg-btn').forEach((b) => {
    b.onclick = () => {
      state.chartRange = b.dataset.range;
      $$('#chart-range .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      renderUsage();
    };
  });
  $$('#feed-qf .seg-btn').forEach((b) => {
    b.onclick = () => {
      state.feedQF = b.dataset.q;
      $$('#feed-qf .seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      renderActivity();
    };
  });
  $('#feed-search').oninput = (e) => { state.feedSearch = e.target.value; renderActivity(); };

  $('#btn-theme').onclick = toggleThemeOverride;
  $('#btn-refresh').onclick = () => {
    loadAll(true);
    if (state.tab === 'usage') loadChatGPTUsage(true);
  };
  $('#btn-refresh-quota').onclick = () => loadChatGPTUsage(true);
  $('#btn-save').onclick = saveConfig;
  $('#btn-retry-offline').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Đang thử lại…';
    try { await loadAll(false); } finally { btn.disabled = false; btn.textContent = 'Thử lại'; }
  };
  $('#btn-start-gateway').onclick = async (e) => {
    const btn = e.currentTarget;
    const retry = $('#btn-retry-offline');
    btn.disabled = true;
    btn.textContent = 'Đang khởi động…';
    try {
      await api('/api/gateway/ensure', 'POST', {});
      await loadAll(false);
      if (!state.offline) toast('Đã khởi động Gateway.');
    } catch (err) {
      toast(err.message || 'Không thể khởi động Gateway.', 'err');
      await loadAll(false);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Khởi động gateway';
      if (retry) retry.disabled = false;
    }
  };
  $('#btn-welcome-connect').onclick = () => { setTab('connect'); $('#connect-api-heading')?.focus(); };
  $('#btn-connect-models').onclick = () => { setTab('connect'); $('#connect-api-heading')?.focus(); };
  $('#btn-pending-apply').onclick = (e) => applyAntigravitySync(e.currentTarget);
  $('#btn-dismiss-restart').onclick = dismissRestartHint;

  $('#btn-add-provider').onclick = () => addProviderPreset($('#preset-select').value);
  $('#btn-detect-local').onclick = (e) => detectLocalRuntimes(e.currentTarget);

  $('#px-enabled').onchange = async (e) => {
    const want = e.currentTarget.checked;
    state.proxy.enabled = want;
    const ok = await saveProxies(null, want ? 'Đã bật định tuyến qua proxy.' : 'Đã tắt định tuyến qua proxy.');
    if (!ok) { state.proxy.enabled = !want; renderProxy(); }
  };
  const addProxy = async () => {
    const labelEl = $('#px-new-label');
    const urlEl = $('#px-new-url');
    const url = (urlEl?.value || '').trim();
    if (!url) { toast('Vui lòng nhập URL proxy trước.', 'err'); urlEl?.focus(); return; }
    const label = (labelEl?.value || '').trim();
    const ok = await saveProxies((d) => {
      d.proxies.push({ id: proxyNextId(), label, url, enabled: true, notes: '' });
    }, 'Đã thêm proxy.');
    if (ok && urlEl) { urlEl.value = ''; if (labelEl) labelEl.value = ''; }
  };
  $('#px-add').onclick = addProxy;
  $('#px-new-url').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addProxy(); } };
  $('#px-test-all').onclick = () => testAllProxies();

  $('#btn-chatgpt-signin').onclick = async (e) => {
    const btn = e.currentTarget;
    const urlBox = $('#chatgpt-signin-url');
    const urlLink = $('#chatgpt-signin-link');
    btn.disabled = true;
    btn.textContent = 'Trình duyệt…';
    try {
      const mode = $('#chatgpt-auth-mode')?.value || 'codex';
      try {
        await api('/api/chatgpt/signin', 'POST', { mode });
      } catch (startErr) {
        if (!(startErr.status === 409 || startErr.data?.conflict)) throw startErr;
        toast('Đang có phiên đăng nhập ChatGPT — vui lòng hoàn tất trên trình duyệt…');
      }
      const deadline = Date.now() + 610000;
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500));
        const st = (await api('/api/chatgpt/signin/status', 'GET')).status || {};
        if (st.loginUrl && /^https?:\\/\\//i.test(st.loginUrl) && urlBox && urlLink) {
          urlLink.href = st.loginUrl;
          urlBox.classList.remove('hidden');
        }
        if (st.status === 'success') {
          toast('Đã đăng nhập: ' + (st.account?.email || st.account?.id));
          loadAll(true);
          break;
        }
        if (st.status === 'error' || st.status === 'cancelled') throw new Error(st.error || 'Đăng nhập ' + (st.status === 'cancelled' ? 'đã bị huỷ' : 'gặp lỗi'));
        if (st.status === 'idle') throw new Error('Phiên đăng nhập không còn hoạt động');
        if (Date.now() > deadline) throw new Error('Hết thời gian chờ đăng nhập — vui lòng thử lại');
      }
    } catch (err) {
      toast('Đăng nhập ChatGPT thất bại: ' + err.message, 'err');
    } finally {
      if (urlBox) urlBox.classList.add('hidden');
      btn.disabled = false;
      btn.textContent = '+ Thêm tài khoản';
    }
  };
  $('#btn-chatgpt-cancel').onclick = async () => {
    try {
      await api('/api/chatgpt/cancel', 'POST', {});
      toast('Đã huỷ đăng nhập ChatGPT.');
    } catch (err) { toast('Huỷ thất bại: ' + err.message, 'err'); }
  };
  $('#btn-chatgpt-copy-url').onclick = async () => {
    const url = $('#chatgpt-signin-link')?.href || '';
    try { await navigator.clipboard.writeText(url); toast('Đã sao chép URL đăng nhập.'); }
    catch { toast('Không thể truy cập bộ nhớ tạm — hãy sao chép liên kết thủ công.', 'err'); }
  };
  const savePoolCfg = async () => {
    try {
      const strategy = $('#chatgpt-pool-strategy').value;
      const stickyLimit = Number($('#chatgpt-pool-sticky').value) || 3;
      await api('/api/chatgpt/pool', 'POST', { strategy, stickyLimit });
      toast('Pool: ' + strategy + (strategy === 'round-robin' ? ' (sticky ' + stickyLimit + ')' : ''));
      loadAll(true);
    } catch (err) { toast('Cập nhật pool thất bại: ' + err.message, 'err'); }
  };
  $('#chatgpt-pool-strategy').onchange = savePoolCfg;
  $('#chatgpt-pool-sticky').onchange = savePoolCfg;
  $('#btn-chatgpt-reset-cooldowns').onclick = async () => {
    try {
      await api('/api/chatgpt/reset-cooldown', 'POST', {});
      toast('Đã xoá toàn bộ cooldown.');
      loadAll(true);
    } catch (err) { toast('Đặt lại thất bại: ' + err.message, 'err'); }
  };
  $('#btn-chatgpt-import-codex').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Đang nhập…';
    try {
      const res = await api('/api/chatgpt/import-codex', 'POST', {});
      if (!res.ok) throw new Error(res.error || 'Nhập thất bại');
      toast('Đã nhập phiên Codex: ' + (res.account?.email || res.account?.id));
      loadAll(true);
    } catch (err) { toast('Nhập ~/.codex thất bại: ' + err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'Nhập ~/.codex'; }
  };
  $('#btn-chatgpt-models').onclick = async (e) => {
    if (!state.config) { toast('Gateway đang ngoại tuyến — chưa thể thêm mô hình.', 'err'); return; }
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = 'Đang lấy…';
    try {
      const res = await api('/api/chatgpt/models', 'POST', {});
      if (!res.ok) throw new Error(res.error || 'Không thể lấy danh sách mô hình');
      const list = res.models || [];
      if (!list.length) { toast('Không có mô hình nào từ gói đăng ký.', 'err'); return; }
      const isCodex = (res.authMode || res.account?.authMode) === 'codex';
      const defaultCtx = isCodex ? 272000 : 400000;
      const batchUsed = new Set();
      const models = list.map((m) => {
        const efforts = (m.reasoningEfforts && m.reasoningEfforts.length) ? m.reasoningEfforts : ['low', 'medium', 'high'];
        return {
          id: m.id, alias: uniqueAlias(m.id, 'chatgpt-sub', batchUsed), name: m.name || m.id, enabled: true,
          inputs: (m.inputs && m.inputs.length) ? m.inputs : ['text', 'image'],
          reasoning: m.reasoning !== false,
          thinking: { mode: 'anthropic-adaptive', efforts, defaultLevel: m.defaultEffort || 'medium' },
          contextWindow: m.contextWindow || defaultCtx, maxTokens: 128000, defaultMaxOut: 16384, supportsTools: true,
        };
      });
      const idx = state.config.providers.findIndex((p) => p.id === 'chatgpt-sub');
      const prov = {
        id: 'chatgpt-sub', name: 'ChatGPT Subscription', enabled: true, api: 'openai-responses',
        baseUrl: res.baseUrl || (isCodex ? 'https://chatgpt.com/backend-api/codex' : 'https://api.openai.com/v1'),
        auth: 'chatgpt-oauth', accountId: '', source: 'chatgpt', models,
      };
      if (idx >= 0) {
        const existing = state.config.providers[idx];
        prov.accountId = existing.accountId || '';
        const have = new Set(models.map((m) => m.id));
        for (const m of existing.models || []) if (!have.has(m.id)) models.push(m);
        state.config.providers[idx] = prov;
      } else {
        state.config.providers.push(prov);
      }
      markDirty(true);
      renderProviders();
      renderRoutingForm();
      toast('Đã lấy ' + models.length + ' mô hình ChatGPT (chế độ pool). Bấm Lưu & Áp dụng.');
    } catch (err) { toast('Lấy mô hình ChatGPT thất bại: ' + err.message, 'err'); }
    finally { btn.disabled = false; btn.textContent = 'Lấy & thêm mô hình'; }
  };

  $('#btn-reset-metrics').onclick = async () => {
    try { await api('/api/metrics/reset', 'POST', {}); toast('Đã xoá số liệu.'); loadAll(true); }
    catch (err) { toast(err.message, 'err'); }
  };
  $('#btn-reset-breakers').onclick = async () => {
    try { await api('/api/breaker/reset', 'POST', {}); toast('Đã đặt lại breaker.'); loadAll(true); }
    catch (err) { toast(err.message, 'err'); }
  };
  $('#btn-agy-apply').onclick = (e) => applyAntigravitySync(e.currentTarget);
  $('#btn-agy-remove').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const res = await api('/api/antigravity/sync', 'POST', { action: 'remove' });
      if (res.antigravity) state.overview = { ...(state.overview || {}), antigravity: res.antigravity };
      if (extractSettingsChanged(res)) {
        showRestartHint('Đã cập nhật cài đặt Antigravity. Nếu mô hình vừa gỡ vẫn còn trong bộ chọn mô hình, hãy khởi động lại Antigravity (IDE hoặc Desktop App).');
      }
      toast('Đã gỡ tích hợp Antigravity.');
      loadAll(true);
    } catch (err) {
      toast('Gỡ tích hợp thất bại: ' + err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  };
  $('#btn-copy-snippet').onclick = async () => {
    try { await navigator.clipboard.writeText($('#agy-snippet').textContent); toast('Đã sao chép JSON.'); }
    catch { toast('Không thể truy cập bộ nhớ tạm.', 'err'); }
  };
  ['#sub-routing', '#sub-integration', '#panel-advanced'].forEach((s) => {
    $(s).addEventListener('change', () => markDirty(true));
    $(s).addEventListener('input', () => markDirty(true));
  });

  loadAll(false);
  loadProxies();
  setInterval(() => loadAll(true), 3500);
}
init();
</script>
</body>
</html>`;

const app = new SidecarApp();

app.page('/', () => new Response(HTML, { contentType: 'text/html; charset=utf-8' }));

app.api('/api/overview', () => proxyGateway('/api/v1/overview'), 'GET');
app.api('/api/config', () => proxyGateway('/api/v1/config'), 'GET');
app.api('/api/proxy', () => proxyGateway('/api/v1/proxies'), 'GET');
app.api('/api/proxy', (data) => proxyGateway('/api/v1/proxies', {
  method: 'PUT',
  body: JSON.stringify(data || {}),
}), 'PUT');
app.api('/api/proxy/test', (data) => proxyGateway('/api/v1/proxies/test', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}, 25000), 'POST');
app.api('/api/proxy/test-all', () => proxyGateway('/api/v1/proxies/test-all', {
  method: 'POST',
  body: '{}',
}, 30000), 'POST');
app.api('/api/config', (data) => proxyGateway('/api/v1/config?sync=1', { method: 'PUT', body: JSON.stringify(data || {}) }), 'PUT');
app.api('/api/test', (data) => proxyGateway('/api/v1/providers/test', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}, 25000), 'POST');
app.api('/api/test-tools', (data) => proxyGateway('/api/v1/providers/test-tools', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}, 30000), 'POST');
app.api('/api/models', (data) => proxyGateway('/api/v1/providers/models', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/detect-local', () => proxyGateway('/api/v1/providers/detect-local'), 'GET');
app.api('/api/chatgpt/accounts', () => proxyGateway('/api/v1/chatgpt/accounts'), 'GET');
app.api('/api/chatgpt/signin', (data) => proxyGateway('/api/v1/chatgpt/signin', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}, 30000), 'POST');
app.api('/api/chatgpt/signin/status', () => proxyGateway('/api/v1/chatgpt/signin/status'), 'GET');
app.api('/api/chatgpt/cancel', (data) => proxyGateway('/api/v1/chatgpt/cancel', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/import-codex', (data) => proxyGateway('/api/v1/chatgpt/import-codex', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/activate', (data) => proxyGateway('/api/v1/chatgpt/activate', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/remove', (data) => proxyGateway('/api/v1/chatgpt/remove', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/models', (data) => proxyGateway('/api/v1/chatgpt/models', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/pool', (data) => proxyGateway('/api/v1/chatgpt/pool', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/toggle', (data) => proxyGateway('/api/v1/chatgpt/toggle', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/reorder', (data) => proxyGateway('/api/v1/chatgpt/reorder', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/reset-cooldown', (data) => proxyGateway('/api/v1/chatgpt/reset-cooldown', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}), 'POST');
app.api('/api/chatgpt/usage', () => proxyGateway('/api/v1/chatgpt/usage', {}, 18000), 'GET');
app.api('/api/chatgpt/usage', (data) => proxyGateway('/api/v1/chatgpt/usage', {
  method: 'POST',
  body: JSON.stringify(data || {}),
}, 18000), 'POST');
app.api('/api/antigravity/sync', (data) => proxyGateway('/api/v1/antigravity/sync', { method: 'POST', body: JSON.stringify(data || {}) }), 'POST');
app.api('/api/metrics/reset', () => proxyGateway('/api/v1/metrics/reset', { method: 'POST', body: '{}' }), 'POST');
app.api('/api/breaker/reset', () => proxyGateway('/api/v1/breaker/reset', { method: 'POST', body: '{}' }), 'POST');

/* Start the local gateway engine on demand (server side, no shell needed) */
app.api('/api/gateway/ensure', async () => {
  const out = await ensureGateway();
  return new Response(JSON.stringify(out), {
    status: out.ok ? 200 : 503,
    contentType: 'application/json; charset=utf-8',
  });
}, 'POST');

app.run();
