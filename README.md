# IntentForge Prod UI

Production web UI for the IntentForge private search gateway
(public instance: `https://api.oxiverse.com`).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (node:test, no deps)
npm run build      # static build in dist/
npm run preview    # serve the build locally
```

## How it talks to the API

The gateway sends **no CORS headers**, so the browser UI must be same-origin
with the API. In dev/preview, Vite proxies `/api/*` to
`https://api.oxiverse.com/*` (strip the `/api` prefix). Override the target:

```bash
INTENTFORGE_API_TARGET=http://localhost:14000 npm run dev
```

At build time you can set `VITE_API_BASE` (e.g. `/api` or an absolute
same-proxy prefix). For a production deployment, serve `dist/` behind the
same host/reverse proxy as the gateway (same pattern as the existing
Cloudflare Tunnel sidecar), so `/api` reaches the gateway.

For local debugging only, `?apiBase=http://localhost:<port>` is honoured when
the page itself is served from localhost (e.g. a port-forwarder into the
gateway container). It is ignored on any public host.

## What it uses

| Tab | Endpoint | Notes |
|-----|----------|-------|
| Web | `GET /search/fast` → `GET /search` | Fast local lane renders first, full results replace it |
| Shopping | `GET /search` (`shopping` field) | Open endpoint — no API key in the browser. Price provenance + adjacent affiliate disclosure shown when present |
| Images | `GET /images` | — |
| Videos | `GET /videos` | — |
| News | `GET /news` | — |

Filters (time / site / file type) are translated to the gateway's query
operators (`after:`, `site:`, `filetype:`); the gateway reports which
constraints it applied or ignored, and the UI surfaces that — date filters
are fail-open server-side, so the UI says so instead of pretending.

Pagination for Web/Shopping uses the gateway's `snapshot_id` stable paging
(120s). All state lives in the URL (`?q=&tab=&offset=&snapshot_id=&time=&site=&filetype=`),
so searches are shareable and Back/Forward work.

## Deploy (Vercel)

Static Vite build. `vercel.json` rewrites `/api/*` to
`https://api.oxiverse.com/*` so the browser stays same-origin — the gateway
sends no CORS headers. Set these in the Vercel project (Production):

- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` — Supabase publishable/anon key

Google sign-in also needs the Vercel origin added to the Supabase Google OAuth
redirect allowlist. Without them the site still searches anonymously.

Production: https://intentforge-prod.vercel.app

## Testing notes

`npm test` covers URL state, filter→operator translation, HTML escaping,
shopping/provenance rendering, and the currency-safe offer comparisons.
End-to-end responsiveness and ease-of-use were verified in a real browser
against the live API (desktop + mobile viewports); see `QA-REPORT.md`.
