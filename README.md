# Dynamic QR Code Manager

A full-stack **Dynamic QR Code Manager** built with Node.js, Express, Supabase (Postgres), `qrcode`, `bcrypt`, `express-session`, and a responsive vanilla HTML/CSS/JS frontend with Light/Dark mode.

Each QR code encodes a permanent short URL on your domain:

```text
https://<your-domain>/q/<8-char-id>
```

The QR image itself **never changes**. You can print blank QR codes, assign destination URLs later (from the dashboard or simply by scanning a blank code on your phone while logged in), lock them permanently, and unlock with your admin password whenever a destination needs to be updated.

---

## Features

- **Supabase Postgres Backend (`@supabase/supabase-js`)**:
  - Server-side database access using `SUPABASE_SECRET_KEY` (with fallback to `SUPABASE_SERVICE_ROLE_KEY`).
  - Row Level Security (RLS) enabled with zero public policies so the `anon` / publishable key cannot read or write the `codes` table.
  - Atomic `increment_scan(code_id)` RPC function and automatic `updated_at` trigger.
- **Routing & Access Control**:
  - `GET /`: Always issues a `302` redirect to `/admin`.
  - `/admin`: Protected dashboard; unauthenticated visitors are redirected to `/login`. After login, redirects back to `/admin`.
  - Unknown routes return a plain `404 Not Found` and never expose the dashboard.
- **Public Scan Route (`/q/:id`)**:
  - **Configured QR**: Atomic scan count increment + immediate `302` redirect to the stored destination.
  - **Blank QR (non-admin)**: Redirects (`302`) to `/login?next=/q/:id`, then routes back to the `/q/:id` activation form upon login.
  - **Blank QR (logged-in admin)**: Mobile-friendly activation form showing the sequential code number (`#001`) with **Save** and **Cancel** buttons.
- **Password-Protected Admin Dashboard (`/admin`)**:
  - Single-password `/login` checked with `bcrypt`, rate-limited, and backed by `httpOnly`, `sameSite: 'strict'` session cookies.
  - Generate **1–100** blank QR codes at once (with an optional label name) using a single Supabase batch insert.
  - Sequential number labels (`#001`, `#002`, ...) alongside editable optional names (editable anytime, even when destination is locked).
  - Table and Grid views, search by number, name, or destination URL, and filters (`All`, `Blank`, `Active`, `Locked`).
  - **Permanence Lock**: Setting a destination locks the code read-only. Editing requires clicking **Unlock to edit** and re-entering the admin password; saving re-locks it automatically.
  - Download high-res **PNG** (`1200px`), vector **SVG** (`opentype.js` path labels), **Export CSV**, or open the **Printable Sheet** (`/admin/print`) showing only `#number` under each QR.
  - Delete single, selected, or all codes with permanent-deletion warning and admin password re-entry (`DELETE ALL` text confirmation for Delete all).
- **Security**:
  - Helmet strict CSP (`script-src 'self'`), session-bound constant-time CSRF tokens, input validation (`http:`/`https:` URLs only), no open redirects, and sanitized error responses.

---

## 1. Supabase Setup

1. Open your Supabase project (`fdpqmggzgbnmajllyvhe`) → **SQL Editor**.
2. Paste and run the entire [`schema.sql`](./schema.sql) file.
   This creates:
   - `public.codes` table (`id`, `number`, `name`, `destination`, `locked`, `scan_count`, `created_at`, `updated_at`)
   - `idx_codes_number` index
   - `set_updated_at()` trigger
   - `increment_scan(code_id text)` RPC function
   - Row Level Security enabled with no public policies
3. In **Project Settings → API Keys**, copy your **Service Role / Secret key** (do **not** use the publishable/anon key for the backend, because RLS blocks anon access).

---

## 2. Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

Fill in `.env`:

```env
PORT=3000
NODE_ENV=development
BASE_URL=http://localhost:3000

ADMIN_PASSWORD=your-strong-admin-password
SESSION_SECRET=your-long-random-session-secret

SUPABASE_URL=https://fdpqmggzgbnmajllyvhe.supabase.co
SUPABASE_SECRET_KEY=your-supabase-secret-or-service-role-key-here
```

> **Note on `COOKIE_SECURE`:** In production (`NODE_ENV=production` or when `BASE_URL` starts with `https://`), session cookies automatically set `secure: true`. For local plain-HTTP testing on `http://localhost:3000`, `COOKIE_SECURE` defaults to `false` so browsers and local tools can retain the session cookie.

---

## 3. Run Locally & Test

Install dependencies:

```bash
npm install
```

Run the automated integration test suite (verifies auth, CSRF, rate limiting, batch generation, first-scan admin activation, permanence lock/unlock, 302 redirects, scan count increments, PNG/SVG/print exports, and password-protected deletion):

```bash
npm test
```

Start the server locally:

```bash
npm start
```

Open:
- Admin Login: `http://localhost:3000/login`
- Admin Dashboard: `http://localhost:3000/admin`

### Testing on Your Phone Locally
1. Find your computer's LAN IP (e.g., `192.168.1.25`).
2. Set `BASE_URL=http://192.168.1.25:3000` in `.env` and restart the server.
3. Log in at `http://192.168.1.25:3000/login` on your phone, generate blank QR codes, and scan a blank QR code with your phone camera to program it on the spot.

---

## 4. Production Deployment (Vercel or Node Host)

### Deploying to Vercel
This repository includes [`api/index.js`](./api/index.js) (which re-exports [`src/app.js`](./src/app.js)) and [`vercel.json`](./vercel.json) configured for Vercel deployment (`cookie-session` signed cookies, `trust proxy = 1`, no local filesystem writes).

1. Connect the repository to Vercel.
2. Add the following Environment Variables in **Vercel Project Settings → Environment Variables**:
   - `BASE_URL=https://your-vercel-domain.vercel.app` (or your custom domain)
   - `ADMIN_PASSWORD=<strong-password-or-bcrypt-hash>`
   - `SESSION_SECRET=<64-byte-hex-secret>`
   - `SUPABASE_URL=https://fdpqmggzgbnmajllyvhe.supabase.co`
   - `SUPABASE_SECRET_KEY=<your-supabase-secret-or-service-role-key>`
3. Deploy — all routes (`/(.*)`) rewrite to `/api/index`.

### Deploying to Render / Railway / VPS
1. Set `NODE_ENV=production` and the same environment variables above.
2. Start command: `npm start` (runs `node src/server.js`).
3. Ensure HTTPS is enabled (`trust proxy` is configured in Express so `secure` signed session cookies and rate limiting work behind proxies).
