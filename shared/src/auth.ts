/**
 * Header the web client sends on cookie-authenticated auth calls (`/auth/refresh`, `/auth/logout`).
 * A cross-site page can't set a custom header without a CORS preflight, which the API refuses
 * for untrusted origins — so a request carrying it comes from the app itself (CSRF guard).
 */
export const AUTH_CSRF_HEADER = 'X-Requested-With'
export const AUTH_CSRF_VALUE = 'fetch'
