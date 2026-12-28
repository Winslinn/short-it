# AGENTS.md — Shortit

Guide for AI coding agents working in this repository. Keep changes minimal, preserve existing patterns, and follow the invariants below so backend routes, proxies, auth, and frontend SPA navigation stay in sync.

---

## 1. Overview & Repository Structure

Shortit is a URL shortener for authenticated users built with **FastAPI** (Python `>=3.14`) and **React 19 + Vite 8** (`src/frontend`). Before saving a short link, the API validates the URL scheme/host, verifies a Cloudflare Turnstile token, and checks the destination with Google Safe Browsing.

```text
.
├── .env.example                # Environment variables template (API, frontend, Compose)
├── AGENTS.md                   # This file
├── compose.yaml                # Dev stack: api (18000), redis, frontend (15173)
├── Dockerfile                  # Python 3.14-slim API container (uv + uvicorn)
├── pyproject.toml              # Python deps & dev group (pytest, pytest-mock)
├── package.json                # Legacy root font deps — DO NOT run frontend scripts here
├── config/
│   ├── Caddyfile               # Reverse proxy (/users/*, /links/*, /api/*, /s/*) + SPA fallback
│   └── shortit.service         # systemd Uvicorn unit (host: winslinn.dpdns.org)
└── src/
    ├── shortit/                # FastAPI backend package
    │   ├── main.py             # App factory (create_app), lifespan DB init, SlowAPI handler, routers
    │   ├── schemas.py          # Pydantic v2 request/response models & validators
    │   ├── core/
    │   │   ├── config.py       # Typed Pydantic BaseSettings (Settings)
    │   │   ├── composition.py  # Composition root: engine, session_factory, SlowAPI Limiter
    │   │   ├── database.py     # SQLAlchemy models, idempotent schema updates (initialize_database)
    │   │   ├── dependencies.py # get_settings, get_session, Bearer JWT auth (get_current_user)
    │   │   └── events.py       # UserRegisteredEvent publisher & observers
    │   ├── routers/
    │   │   ├── links.py        # POST /links/, GET /s/{code}
    │   │   └── users.py        # create_users_router(limiter): /users/* auth & session endpoints
    │   └── services/
    │       ├── users.py        # Registration, login, Google ID token, refresh rotation
    │       ├── turnstile.py    # Cloudflare Turnstile siteverify
    │       └── safe_browsing.py# Google Safe Browsing v4 check + bounded threat cache
    └── frontend/               # React + Vite SPA (all npm commands run HERE)
        ├── package.json        # React 19, React Router v7, Vite 8, Oxlint, variable fonts
        ├── .oxlintrc.json      # Oxlint config (react/rules-of-hooks, react/only-export-components)
        ├── vite.config.js      # Dev server proxy (/links/, /s/, /users/)
        ├── index.html
        └── src/
            ├── main.jsx        # React StrictMode + BrowserRouter root + @fontsource-variable fonts
            ├── App.jsx         # Declarative React Router routes, ScrollToTop, RequireAuth
            ├── pages/
            │   ├── ShortenerPage.jsx   # Main URL shortener page
            │   ├── AuthPage.jsx        # Login / signup page
            │   ├── AnalyticsPage.jsx   # Protected analytics page
            │   └── SettingsPage.jsx    # Protected settings page
            ├── components/
            │   ├── SiteLayout.jsx      # Persistent shell (<SiteHeader /> + <Outlet />)
            │   ├── SiteHeader.jsx      # Top navigation & account menu (<Link>/<NavLink>)
            │   └── GoogleSignIn.jsx    # Google Identity Services sign-in button
            ├── lib/
            │   ├── auth.js             # In-memory access token, refreshSession, authenticatedFetch
            │   ├── turnstile.js        # Cloudflare Turnstile script loader & site key
            │   └── googleIdentity.js   # Google GSI script & client config loaders
            └── styles/
                ├── index.css           # Shared tokens, light/dark theme, layout/form primitives
                └── App.css             # Page-specific & account-menu styles
```

> **Important repo quirks:**
> - **Root `package.json` is unused** (only lists `@fontsource-variable/*`). Always run `npm` commands inside `src/frontend/`.
> - **`shortit` CLI script** in `pyproject.toml` is a stub (`shortit/__init__.py`). Always run the API via `uvicorn shortit.main:create_app --factory --app-dir src`.

---

## 2. Development & Verification Commands

### Backend (from repository root)
```sh
uv sync --frozen
uv run --frozen uvicorn shortit.main:create_app --factory --app-dir src --host 127.0.0.1 --port 8000 --reload --reload-dir src
uv run pytest
```

### Frontend (from `src/frontend/`)
```sh
npm ci
npm run dev       # Vite dev server (proxies /links/, /s/, /users/ -> VITE_API_PROXY_TARGET)
npm run lint      # Oxlint — must pass with 0 errors and 0 warnings
npm run build     # Production build to src/frontend/dist
npm run preview
```

### Docker Compose (from repository root)
```sh
docker compose up --build
```
- Optionally reads a local `.env` file in the repository root (see `.env.example`) for overrides such as `SAFE_BROWSING_API_KEY` or `GOOGLE_CLIENT_ID`.
- Exposes frontend at `http://127.0.0.1:15173` and API at `http://127.0.0.1:18000` (override interface via `SHORTIT_BIND_ADDRESS`).
- Compose sets `TEST_MODE="true"`, test Turnstile keys, `REFRESH_COOKIE_SECURE=false`, and dev `JWT_SECRET_KEY` / `PASSWORD_SECRET` fallbacks — never reuse those in production.

---

## 3. Backend Architecture, Endpoints & Rules

OpenAPI, `/docs`, `/redoc`, and `/openapi.json` are intentionally disabled in `src/shortit/main.py`.

### Current API Endpoints
| Method | Path | Auth / Protection | Rate Limit | Notes |
| --- | --- | --- | --- | --- |
| `POST` | `/users/register` | Public | `5/minute` per IP | Returns `409` with `detail.code = "already_registered"` on duplicate email |
| `POST` | `/users/login` | Public | `10/minute` per IP | Sets `shortit_refresh` cookie, returns `AuthResponse` |
| `POST` | `/users/google` | Public | `10/minute` per IP | Verifies Google ID token, links or creates user |
| `GET` | `/users/google/config` | Public | — | Returns `{"client_id": ...}` |
| `POST` | `/users/refresh` | `shortit_refresh` cookie | `30/minute` per IP | Rotates refresh token; revokes token family on reuse |
| `POST` | `/users/logout` | Cookie optional | — | Revokes refresh token and clears cookie |
| `GET` | `/users/me` | Bearer JWT | — | Returns `UserRead` |
| `POST` | `/links/` | Optional Bearer JWT (Turnstile required for guests only) | — | Validates URL, runs Safe Browsing & Turnstile (guests), stores short code |
| `GET` | `/s/{code}` | Public | — | `302` redirect to destination and increments `clicks` |

### Checklist for Adding New API Routes or Prefixes
1. Define Pydantic schemas in `src/shortit/schemas.py`.
2. Put business logic in `src/shortit/services/` and route handlers in `src/shortit/routers/` (mount in `src/shortit/main.py`).
3. Protect authenticated routes with `user = Depends(get_current_user)` (`src/shortit/core/dependencies.py`).
4. Rate-limit sensitive endpoints with `@limiter.limit("...")` (using the `limiter` created in `src/shortit/core/composition.py`) — SlowAPI requires `request: Request` in the handler signature.
5. **Keep proxies in sync (CRITICAL):** if you add a new top-level API path prefix outside `/links/`, `/s/`, `/users/`, you **MUST** add it to:
   - `src/frontend/vite.config.js` under `server.proxy`
   - `config/Caddyfile` (`handle /<prefix>/*`)
   Otherwise, SPA fallback (`try_files {path} {path}/ /index.html` in Caddy or Vite HTML fallback) will swallow API requests and return `index.html`.

### Database (`src/shortit/core/database.py`)
- SQLAlchemy 2.x models: `User` (`users`), `RefreshToken` (`refresh_tokens`), `Address` (`address`).
- Default DB is SQLite (`sqlite:///shortit.db`), configurable via `DATABASE_URL` in `Settings` (`src/shortit/core/config.py`).
- **No Alembic:** `initialize_database(engine)` runs in FastAPI `lifespan` using `Base.metadata.create_all(engine)` plus idempotent `ALTER TABLE` / index checks. Keep any new column additions backward-compatible and idempotent there.
- **Do not block the asyncio event loop:** sync route handlers use `def` (so FastAPI runs them in its threadpool), while `async def` handlers/services must offload blocking I/O (SQLAlchemy, `bcrypt`, `urlopen`, Google `id_token.verify_oauth2_token`) with `asyncio.to_thread`.

### Auth, Security & Events Invariants
- **Secrets:** `JWT_SECRET_KEY` and `PASSWORD_SECRET` must each be at least **32 UTF-8 bytes** (returns HTTP `503` otherwise).
- **Passwords:** HMAC-SHA256 with `PASSWORD_SECRET` before `bcrypt`, with transparent upgrade of legacy unsalted-HMAC hashes on login and a dummy bcrypt check when a user is missing to avoid timing leaks.
- **Tokens:**
  - Access token: 5-minute HS256 JWT (`sub`, `iat`, `exp`).
  - Refresh token: 30-day opaque token (`secrets.token_urlsafe(48)`), SHA-256 hashed in `refresh_tokens` with `family_id`, rotated atomically on `/users/refresh`. Presenting a revoked token triggers `_record_refresh_reuse` and revokes the entire `family_id`.
  - Cookie: `shortit_refresh` with `HttpOnly`, `SameSite=Strict`, `path="/users"`, and `Secure` controlled by `REFRESH_COOKIE_SECURE`.
- **Frontend contract on 409:** `POST /users/register` returns `detail: {"code": "already_registered", "message": ...}`. `AuthPage.jsx` checks `data.detail?.code === 'already_registered'` to offer a one-click login action — preserve this shape.
- **Link checks (`src/shortit/routers/links.py` & services):**
  - Allows only `http` / `https` schemes and rejects URLs targeting `APP_HOSTNAME` or its subdomains.
  - `check_url_safety()` (`safe_browsing.py`) calls Google Safe Browsing v4 and maintains a thread-safe, bounded (`2048` entries) in-memory cache of positive threat matches for their `cacheDuration`.
  - `verify_turnstile_token()` (`turnstile.py`) verifies `success === True`, `action == "shorten"`, and `hostname in TURNSTILE_HOSTNAMES` in production (`TEST_MODE` uses `TURNSTILE_TEST_SECRET`, bypasses action/hostname checks, and skips Safe Browsing for local Compose only).
- **Registration events (`src/shortit/core/events.py`):** `register` and `login_with_google` (for new users) publish `UserRegisteredEvent` via `ObserverDispatcher`. Observer failures are logged and swallowed so they never break user registration.

---

## 4. Frontend Architecture & Mandatory SPA Navigation Rules

The frontend is a React 19 SPA using **React Router v7 (`react-router`, Declarative mode)** with `<BrowserRouter>` in `src/frontend/src/main.jsx`.

### SPA Routing (`App.jsx`, `components/SiteLayout.jsx`)
- **Rule 1 — Internal links:** **ALWAYS** use `<Link to="/...">` or `<NavLink to="/...">` from `react-router` for internal application links. **NEVER** use raw `<a href="/...">` for internal pages, as full-page reloads waste memory (BFCache + re-initializing React/Turnstile/fonts).
- **Rule 2 — Programmatic navigation:** **ALWAYS** call `navigate('/...')` from `useNavigate()` (supports `{ replace: true }`) or render `<Navigate to="/..." replace />` from `react-router`. **NEVER** assign `window.location.href` / `window.location.assign` for internal SPA routes.
- **Rule 3 — Exceptions (do NOT use `<Link>`):**
  - Backend redirect links such as `/s/{code}` (e.g. shortened URLs)
  - External URLs (`https://...`), `mailto:`, `tel:`, or links with `download`
- **Checklist when adding a new frontend view or route:**
  1. Create the page in `src/frontend/src/pages/` and reusable UI components in `src/frontend/src/components/`.
  2. Add the `<Route>` inside `<Routes>` in `src/frontend/src/App.jsx` (under `<SiteLayout />` for shared `<SiteHeader />`, and under `<RequireAuth>` for protected routes).
  3. Wire all navigation to/from the new route using `<Link to="...">` / `<NavLink to="...">` and `useNavigate()`.
  4. Ensure the frontend route path does **not** collide with backend prefixes (`/users/*`, `/links/*`, `/api/*`, `/s/*`).
  5. **Clean up side effects on unmount:** SPA transitions unmount components without reloading the page. Any `useEffect` that mounts third-party widgets (e.g., `window.turnstile.remove`), registers global listeners, or starts timers **MUST** clean them up in its return function to prevent memory leaks across navigations.

### Auth & Session (`src/frontend/src/lib/auth.js`)
- `accessToken` is kept **in JS memory only** (never `localStorage` or `sessionStorage`); refresh relies on the `HttpOnly` cookie at `/users/refresh`.
- Use `authenticatedFetch(url, options)` for protected API requests — it deduplicates concurrent refreshes (`refreshPromise`), retries once on `401`, and broadcasts session updates via the `shortit:session` window `CustomEvent`.

### Styling, Assets & Linting
- Styles use plain CSS custom properties in `src/frontend/src/styles/index.css` (shared tokens, light/dark `@media (prefers-color-scheme: dark)`, `.site-shell`, `.card`, `.button`, `.form-control`) and `src/frontend/src/styles/App.css` (account menu, form row, result card, auth-specific rules).
- Fonts (`@fontsource-variable/manrope`, `@fontsource-variable/playfair-display`) are imported once in `src/frontend/src/main.jsx`.
- **Oxlint (`.oxlintrc.json`)** enforces `react/rules-of-hooks` (`error`) and `react/only-export-components` (`warn`). Keep non-component helpers/constants in `src/frontend/src/lib/*.js` (`auth.js`, `turnstile.js`, `googleIdentity.js`) and export only React components from `.jsx` files.
- Always run `npm run lint` and `npm run build` in `src/frontend/` after frontend changes.

---

## 5. Environment Variables Reference

See `.env.example` at the repository root for a ready-to-copy template. Variables read by code or deployment configs:

| Variable | Used by | Default / Compose / Prod note | Purpose |
| --- | --- | --- | --- |
| `APP_HOSTNAME` | API (`links.py`) | Unset; Compose `localhost`; systemd `winslinn.dpdns.org` | Blocks shortening URLs pointing to this host or its subdomains |
| `DATABASE_URL` | API (`core/database.py`) | `sqlite:///shortit.db`; Compose `sqlite:////data/shortit.db` | SQLAlchemy database connection URI |
| `JWT_SECRET_KEY` | API (`services/users.py`, `core/dependencies.py`) | Empty (Compose fallback dev secret) | HS256 signing key (`>= 32` UTF-8 bytes required) |
| `PASSWORD_SECRET` | API (`services/users.py`) | Empty (Compose fallback dev secret) | HMAC key before bcrypt (`>= 32` bytes required for password auth) |
| `REFRESH_COOKIE_SECURE` | API (`services/users.py`) | `true`; Compose fallback `false` | Sets `Secure` flag on `shortit_refresh` cookie (`1`/`true`/`yes`) |
| `GOOGLE_CLIENT_ID` | API (`services/users.py`) | Empty | Enables Google Sign-In and `/users/google/config` |
| `REDIS_URL` | API (`core/config.py`, `core/composition.py`) | `redis://localhost:6379/0`; Compose `redis://redis:6379/0` | SlowAPI rate-limit Redis storage |
| `RATE_LIMIT_STORAGE` | API (`core/config.py`, `core/composition.py`) | `redis` (`redis` or `memory`) | Selects Redis or in-memory (`memory://`) rate-limit storage |
| `SAFE_BROWSING_API_KEY` | API (`services/safe_browsing.py`) | Empty | Google Safe Browsing API key (required for `/links/`) |
| `TURNSTILE_SECRET` | API (`services/turnstile.py`) | Empty | Production Cloudflare Turnstile secret |
| `TEST_MODE` | API (`services/turnstile.py`, `services/safe_browsing.py`) | Disabled; Compose `"true"` | Uses `TURNSTILE_TEST_SECRET` (skips hostname/action check) and skips Safe Browsing |
| `TURNSTILE_TEST_SECRET` | API (`services/turnstile.py`) | Empty; Compose `1x0000000000000000000000000000000AA` | Turnstile test secret when `TEST_MODE` is enabled |
| `TURNSTILE_HOSTNAMES` | API (`services/turnstile.py`) | Empty; systemd `winslinn.dpdns.org` | Comma-separated allowed hostnames in production |
| `VITE_TURNSTILE_SITE_KEY` | Frontend (`lib/turnstile.js`) | `0x4AAAAAAFww43GtJVl5TVWE`; Compose `1x00000000000000000000AA` | Public Turnstile site key baked at Vite build/dev time |
| `VITE_API_PROXY_TARGET` | Frontend (`vite.config.js`) | `http://127.0.0.1:8000`; Compose `http://api:8000` | Dev proxy target for `/links/`, `/s/`, `/users/` |
| `SHORTIT_BIND_ADDRESS` | Compose (`compose.yaml`) | `127.0.0.1` | Host bind IP for published ports `18000` and `15173` |
