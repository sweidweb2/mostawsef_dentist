/**
 * Static error page shown in the main window when the app itself fails — the window cannot
 * load the UI, the renderer crashes, or the local API stops. (Screen-level errors such as
 * 404/500 are handled by the frontend's own error pages.)
 *
 * The page is a `data:` URL with a CSP that forbids scripts: it needs no preload and no IPC.
 * Its only action is a plain link back to the app origin, which the window's navigation
 * guard already allows.
 */

export type ErrorPageOptions = {
  appName: string
  title: string
  message: string
  /** Technical detail (error code, exit code…) — shown small, for support. */
  detail?: string
  logsDir: string
  /** When set, a "Try again" link reloads this URL (must be the app's own origin). */
  retryUrl?: string
}

const escapeHtml = (value: string) =>
  value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

export function errorPageHtml(options: ErrorPageOptions): string {
  const { appName, title, message, detail, logsDir, retryUrl } = options
  const e = escapeHtml

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>${e(title)} — ${e(appName)}</title>
<style>
  :root { color-scheme: light dark; --bg: #f7f7f8; --card: #fff; --fg: #1f2328; --muted: #656d76;
    --border: #d8dee4; --accent: #1f6feb; --accent-fg: #fff; --code: #eff1f3; }
  @media (prefers-color-scheme: dark) {
    :root { --bg: #0d1117; --card: #161b22; --fg: #e6edf3; --muted: #9198a1;
      --border: #30363d; --accent: #388bfd; --accent-fg: #fff; --code: #21262d; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: var(--bg); color: var(--fg); font: 14px/1.5 system-ui, "Segoe UI", sans-serif; }
  main { width: 100%; max-width: 520px; background: var(--card); border: 1px solid var(--border);
    border-radius: 12px; padding: 32px; }
  .app { font-size: 12px; font-weight: 600; letter-spacing: .04em; text-transform: uppercase;
    color: var(--muted); }
  h1 { margin: 8px 0 12px; font-size: 22px; line-height: 1.3; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); font-size: 13px; }
  code { display: block; margin-top: 4px; padding: 8px 10px; border-radius: 6px;
    background: var(--code); font: 12px/1.4 ui-monospace, Consolas, monospace;
    overflow-wrap: anywhere; user-select: all; }
  .actions { margin-top: 24px; }
  a.button { display: inline-block; padding: 8px 16px; border-radius: 6px; text-decoration: none;
    font-weight: 600; background: var(--accent); color: var(--accent-fg); }
  a.button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
</head>
<body>
<main role="alert">
  <div class="app">${e(appName)}</div>
  <h1>${e(title)}</h1>
  <p>${e(message)}</p>
  ${detail ? `<p class="muted">Details: ${e(detail)}</p>` : ''}
  <p class="muted">If this keeps happening, send the log files from this folder to support:
    <code>${e(logsDir)}</code></p>
  ${retryUrl ? `<div class="actions"><a class="button" href="${e(retryUrl)}">Try again</a></div>` : ''}
</main>
</body>
</html>`
}

export function errorPageUrl(options: ErrorPageOptions): string {
  return `data:text/html;charset=utf-8,${encodeURIComponent(errorPageHtml(options))}`
}
