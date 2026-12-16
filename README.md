# Database-free operation

Accounts, authentication, admin tools, account quotas, and server history are suspended. Their source and migrations are retained for deliberate restoration. The active backend does not import or initialize Postgres. No DATABASE_URL or migrations are required. AI checking still needs its existing OpenAI configuration and suggestions need email configuration.

Render runs `npm ci` to build and `npm start` to serve the API. The postinstall hook compiles TypeScript into `dist/`, so the compiler and type declarations must be available even when npm omits development dependencies. Leave install scripts enabled. To verify a release, run both commands in order in a clean checkout with `NODE_ENV=production`, then check `GET /api/v1/health`.

All visitors can play and open Stats. History is stored under `bbLocalGameResults:browser`, with a one-time copy of the last active account's local history. Original account history is preserved. History does not sync across devices and clearing browser data removes it. If persistence is blocked or full, new results remain in memory until reload and the app displays a notice.

Before deployment, verify Render's build/start/pre-deploy commands do not invoke `db:migrate`. Deploy backend before frontend and check health, anonymous checks, and history after reload. The legacy `npm run db:migrate && npm start` command is also safe: migrations now exit successfully without loading Postgres. No Render configuration has been changed by this implementation.

To restore accounts, re-enable backend route imports/registrations, restore frontend account routes and navigation, and deliberately reconnect session, quota, and remote-history flows. Provision a persistent database first, then explicitly run `npm run db:migrate -- --restore-accounts` to apply its migrations. The suspended account UI and admin route test suites document the previous behavior.

---

The following reference describes the suspended account implementation, not the current runtime.

# Bunsho Builder Backend

## Security Overview

The backend uses server-managed sessions instead of trusting the browser to decide who is logged in.

### Sessions and Cookies

- Login and confirmed signup create a random session token.
- Only a SHA-256 hash of the token is stored in the `user_sessions` table.
- The raw token is sent to the browser in the `bb_session` cookie.
- The cookie is `HttpOnly`, so frontend JavaScript cannot read it.
- The cookie is `SameSite=Lax` in development.
- In production, the cookie defaults to `SameSite=None` and `Secure` so the browser can send it when the frontend calls a separate API domain over HTTPS.
- Logout revokes the current session and clears the cookie.

Run the latest migration before using session auth:

```sh
npm run db:migrate
```

### Protected Account Routes

Account-changing routes require a valid backend session:

- `PATCH /api/v1/users/:user_id`
- `DELETE /api/v1/users/:user_id`
- `POST /api/v1/users/:user_id/email-change/request`

The authenticated user's ID must match `:user_id`. A stale or missing session returns `401`; trying to access another user's account returns `403`.

### Password Reset Safety

Password reset codes are hashed before storage. When a password is reset successfully, existing sessions for that user are revoked so old logged-in browsers cannot keep using the account.

### Request Hardening

The API uses:

- `helmet` for baseline HTTP security headers.
- `express-rate-limit` for general API, login, signup, and account recovery throttling.
- CORS allow-listing based on `CLIENT_URL` and local development origins.
- Origin checks for state-changing requests.
- A small JSON body limit to reduce oversized request abuse.
- `X-Powered-By` disabled so Express is not advertised.

### Important Environment Settings

- `CLIENT_URL` should be set to the production frontend URL.
- `NODE_ENV=production` enables production cookie behavior.
- `SESSION_COOKIE_SAME_SITE` can be set to `lax`, `strict`, or `none` to override the session cookie `SameSite` value. Use `none` when the production frontend and API are on different sites.
- `FREE_DAILY_CHALLENGE_LIMIT` controls how many challenge checks a free account gets per UTC day. It defaults to `15`.
- `SUGGESTIONS_TO_ADDRESS` can be set to the inbox that receives anonymous suggestions. When it is not set, suggestions are sent to `ZOHO_FROM_ADDRESS`.
- `TRUST_PROXY` should be set when running behind a trusted proxy or platform load balancer.
- Rate limits can be adjusted with:
  - `API_RATE_LIMIT_MAX`
  - `AUTH_RATE_LIMIT_MAX`
  - `ACCOUNT_RECOVERY_RATE_LIMIT_MAX`
  - `SIGNUP_RATE_LIMIT_MAX`
  - `SUGGESTION_RATE_LIMIT_MAX`

### Current Limits

This is not a complete payment-ready security model yet. Before handling paid subscriptions or sensitive billing workflows, add CSRF tokens for cookie-authenticated writes, stronger password checks, audit logging for account changes, and a payment provider integration that never sends card details to this backend.
