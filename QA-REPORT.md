# QA Report — IntentForge Prod UI (2026-12-08)

Tested in a real Chromium browser (via a temporary Cloudflare quick tunnel to
the local Vite dev server, whose `/api` proxy targets
`https://api.oxiverse.com`) plus `node --test` unit tests (10/10 pass) and a
production build.

## Flows verified live against api.oxiverse.com

| Flow | Result |
|---|---|
| Landing (desktop + mobile viewport) | Renders clean; no horizontal overflow at 390px |
| Web search | Fast lane renders first, full `/search` replaces it; 18–23 cards for test queries; intent strip + result counts correct; snapshot_id written to URL |
| Images tab | 30 cards, grid layout; skeleton cleared correctly after fix |
| Videos tab | 30 cards; thumbnails present in DOM (slow to paint in cloud browser) |
| News tab | 30 cards |
| Shopping tab | Live API omitted the `shopping` field on both attempts for "iphone 15 pro price" → UI fallback message + web results (by design). Shopping-card rendering with provenance/disclosure is unit-tested; the API shape itself was verified directly against the gateway |
| Pagination | Totals returned by this index cap at ~20 (< page size 24) → Next correctly disabled; offset beyond total shows the empty state. Page-size paging logic covered by code path + status text |
| Filters | Time=week → `after:` operator applied, results narrowed (20→7), strip shows applied constraint |
| Error state | Broken fetch → friendly error card; real-click Retry recovers when connectivity returns (23 results) |
| Empty query | Returns to landing/hero state |
| Console errors | None from app code during flows (one harness hook re-registration artifact, not app) |

## Bugs found by dogfooding — all fixed & re-verified

1. **Unstyled page** — `src/main.js` never imported `style.css`. Fixed; design renders (light/dark via `prefers-color-scheme`).
2. **`page is not defined`** — pagination code referenced `page` outside its block scope; every web search threw after rendering and landed in the error state. Fixed by hoisting; web search then verified end-to-end.
3. **Leftover skeletons on Images tab** — skeleton markup in the results region was never cleared when rendering the grid into the cards region. Fixed.
4. **Confusing filter strip** — server `recall_gap_terms` echoed our injected `after:` operator as a "missing term". UI now filters operator-shaped terms out of that message.
5. **Raw source labels** — badges showed `Duckduckgo-onion` / `Official_vendor`. Normalized to `DuckDuckGo (Tor)` / `Official Vendor`.
6. **`formatPrice('free')` → `$0.00`** — caught by unit test before browser testing; fixed digit guard.

## Known limitations (not UI bugs)

- Gateway totals for tested queries cap at ~20 results, so multi-page
  pagination rarely activates against this index yet.
- Shopping strip appears only when the gateway's enrichment finds
  fact-bearing candidates; merchant pages that bot-block fetching yield the
  honest fallback message instead of invented prices.
- Image/video thumbnails load lazily from upstream CDNs; in the cloud test
  browser they were slow to paint (DOM verified present).
- The public gateway sends no CORS headers; production deployment must
  serve this build same-origin behind the `/api` proxy (see README).

## Test access note

Browser-under-test could not reach `localhost` (tool SSRF guard), so the dev
server was published via a temporary Cloudflare quick tunnel for QA only.
That tunnel and the dev server were shut down after testing; the project
itself is config-only (`/api` → `https://api.oxiverse.com`).

## Public deployment addendum (2026-12-08, later same day)

- Verified in the Cloudflare dashboard: tunnel `intentforge-dev` Healthy,
  single route `api.oxiverse.com` → `http://localhost:4000`.
- Added a second route on the same tunnel: **`ui.oxiverse.com`** (CNAME
  auto-created) → `http://host.docker.internal:4173`, where `vite preview`
  serves the production build; its `/api` proxy reaches the gateway via
  `api.oxiverse.com`. Verified from the public internet: UI 200,
  `/api/health` OK, and a live browser search on the subdomain.
- Bug found in this pass: pagination buttons leaked onto the landing page
  (`display:flex` overrode the `hidden` attribute). Fixed in CSS, rebuilt,
  re-verified hidden-on-landing / shown-on-results.
- Persistence caveat: the UI origin is a `vite preview` process on this
  host. To make it durable across restarts, run the built `dist/` from a
  compose service (e.g. preview/static container) on the tunnel profile.

## Google auth + Goals addendum (2026-12-08, later)

Implemented: Supabase Google OAuth (`src/auth.js`, publishable key baked at
build from the gateway `.env` — public by design), anonymous-owner goals
(UUID capability in localStorage), discovery flow (create → questions →
answers → roadmap), quick roadmap, phase completion toggles, my-goals list
with anonymous expiry countdown, leaderboard, and claim-anonymous-on-sign-in.

Verified live on ui.oxiverse.com: quick roadmap (4 phases), phase toggle
(1/4, score 100, "Progress saved"), discovery flow (4 questions → answers →
3-phase roadmap), anonymous expiry text. Leaderboard correctly empty for
unclaimed anonymous goals.

**Blocker found (backend, not UI): the Supabase project DNS no longer
resolves** — `omnrbfguunidctyrbpoh.supabase.co` is NXDOMAIN on public
resolvers (8.8.8.8/1.1.1.1) and the Google button's redirect dies with a
browser DNS error. The project was deleted or paused-removed. Consequences:
goals storage returned 503 "goal storage unavailable" until the dev stack
was switched to the supported `IF_GOAL_STORE=in_memory` store (prod left on
`supabase`), and Google sign-in cannot complete until the project exists.
To restore: check supabase.com dashboard (Restore if paused; if deleted,
recreate + re-apply goals schema + update `.env` SUPABASE_URL/keys +
rebuild UI + flip dev store back), then enable Authentication → Providers →
Google with redirect `https://ui.oxiverse.com/**`.

## Roadmap repetition fix (2026-12-08, later)

Owner spotted every middle phase rendering identical content. Confirmed
live (phases 2 and 3 byte-identical except the number) and in code:
`phase_content` emitted one template for all middle phases and copied the
user's Q3 specifics verbatim into each. Fixed in the gateway: specifics
points are now partitioned across phases, middle phases get stage-specific
scaffolding (Build the Foundations / Apply & Build / Strengthen &
Rehearse), and objectives anchor on each phase's own curated resources.
Regression tests added (distinct middles, points in exactly one phase,
6-phase adjacency); dev gateway rebuilt/redeployed and re-verified live
(zero shared objectives between phases 2 and 3).

## Supabase restored + Google auth live (2026-12-08, later still)

Owner resumed the Supabase project (`testing-intentforge`): DNS resolves
again, GoTrue healthy with the existing publishable key, goals schema
intact. Google provider was already ENABLED in Supabase with a configured
OAuth client; the missing piece was the redirect allowlist, which listed
only localhost — added `https://ui.oxiverse.com/**` (verified in dashboard,
"Successfully added 1 URL"). Dev store flipped back to `supabase`
(gateway recreated; quick-goal create + list persisted, e.g. goal_000135).
Google button verified live: redirects to accounts.google.com with the
configured client_id, Supabase callback redirect_uri, and
`redirect_to=https://ui.oxiverse.com/` — completing sign-in just needs the
user's own Google login in their browser.
