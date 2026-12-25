# Bilingual Route & Redirect Map — Gate 0 (T-055)

- **Status:** APPROVED — owner approval recorded 2026-12-25; binding for T-056..T-073. T-055 closes after fresh-context verification.
- **Audit date:** 2026-12-25
- **Owner approval:** 2026-12-25 (see §8)
- **Scope:** canonical `/ar` and `/en` routes for public, auth, workspace, admin and Studio surfaces; legacy Studio and current Muejam compatibility; redirect/retire behavior; dynamic-route rules; indexability and query policy.
- **Companion documents:** [FRONTEND_TRUTH_MATRIX.md](./FRONTEND_TRUTH_MATRIX.md), [ADR-0013](../adr/0013-next-opennext-frontend.md).

## 1. URL contract

1. **Canonical locales:** `/ar/*` (RTL) and `/en/*` (LTR). Both are equally complete, indexable and localized. There is no unprefixed canonical page.
2. **Root `/`:** language detector, not a page. Priority: saved `muejam_locale` cookie (`ar`/`en`) → `Accept-Language` q-values → `en`. Responds **`307 Temporary Redirect`** to `/ar` or `/en`, with `Vary: Accept-Language, Cookie` and `Cache-Control: private, no-store`. Never `308` (target varies by request).
3. **Old unprefixed Muejam URLs** were English and are permanently consolidated: **`308` → `/en/<same path + query>`**, except routes with a more specific rule below (for example `/compare` → `/en/pricing`). This avoids duplicate English URLs and keeps `/ar` equally addressable.
4. **Localized legacy URLs** keep their locale: `/ar/login` → `/ar/sign-in`, `/en/login` → `/en/sign-in`. Never redirect between locales.
5. **Trailing slashes:** `308` to the no-slash canonical path (for example `/en/pricing/` → `/en/pricing`). `/` and locale roots are unaffected.
6. **Locale token case:** `/AR/...` → `308 /ar/...`; `/EN/...` → `308 /en/...`. Any other first segment is not a locale and resolves normally or returns `404`.
7. **Explicit locale always wins:** no cookie or `Accept-Language` redirect happens once `/ar` or `/en` is present.
8. **Locale switcher:** preserves the current route, query and hash across locales (`/en/projects/abc?tab=x` ↔ `/ar/projects/abc?tab=x`). All canonical page patterns exist in both locales; if a dynamic entity is unavailable in one locale, return localized `404` rather than silently changing content.
9. **Indexability:** public pages are indexable with self-canonical + `hreflang` (`ar`, `en`, `x-default` → `/` on root, per-page `/en/...` on inner routes per §9). Auth, workspace, admin, Studio and account-scoped pages are `noindex, nofollow`. Public recipe pages are indexable only when the recipe is public or a starter; missing/private recipes return `404`.
10. **Methods:** frontend pages answer `GET`/`HEAD`; other methods return `405` with `Allow: GET, HEAD` in-place. API method handling stays in Hono (`/api/*`).
11. **Query policy:** functional parameters (`next`, `token`, `callbackURL`, `plan`, `cycle`, `recipe`, `project`) are preserved on redirects where relevant; tracking parameters (`utm_*`, `fbclid`, `gclid`, `ref`) are stripped. `next` is validated as a same-origin path (existing `safeNextPath` rules).
12. **No alternate hostnames or prefixes:** no `/app`, `/studio.html`, `/app.html`, `.html` routes or `www` split. One origin; `/api/*` belongs to the edge API.

## 2. Route groups and layouts

| Surface | Route group | Root layout / shell | Indexable | Navigation boundary |
| :--- | :--- | :--- | :---: | :--- |
| Public | `(site)/[locale]/(marketing)/...` | Site header/footer, light Cairo Print | Yes | Soft navigation inside `(site)` only |
| Auth | `(auth)/[locale]/(auth)/...` | Focused auth shell, no site header/footer | No | Soft inside `(auth)`; hard to app/Studio |
| Workspace | `(app)/[locale]/(workspace)/...` | Account shell + auth guard | No | Soft inside `(app)`; Studio is a plain anchor/hard nav |
| Admin | `(admin)/[locale]/admin/...` | Admin shell + RBAC/MFA gate | No | Soft inside `(admin)` only |
| Studio | `(studio)/[locale]/studio/...` | Minimal isolated root, dark cutting room | No | Hard navigation into/out of Studio; COOP/COEP/CSP applied here |
| System | In-place in every group | `not-found`, `error`, `global-error`, loading | No | No dedicated URLs |

Each group owns its own root layout so crossing groups performs a full document load. Next `<Link>` is limited to routes inside the same group.

## 3. Canonical route map

`Gate` references a truth-matrix row or task. A **gated** route is reserved and implemented only when its truth row reaches Live/Beta with approved copy; otherwise it stays unlinked and returns `404`/`410`. This is how T-061 avoids placeholder pages while the route contract stays stable.

### 3.1 Public (`(site)`)

| Route (EN) | Route (AR) | Page | Gate / status | Indexable |
| :--- | :--- | :--- | :--- | :---: |
| `/en` | `/ar` | Home | Launch page; copy limited to approved claims | Yes |
| `/en/edit` | `/ar/edit` | Job 01 — Edit | Live rows `EDIT-01..10`, `EDIT-16`; do not claim export/sync | Yes |
| `/en/speak` | `/ar/speak` | Job 02 — Speak | **Gated** — `SPEAK-01..06` currently Not ready; no page until at least one approved claim and owner sign-off | Yes |
| `/en/enhance` | `/ar/enhance` | Job 03 — Enhance | **Gated** — only Recipes/Brand Kits/diff are Live; AI tools/motion/FX are Not ready | Yes |
| `/en/publish` | `/ar/publish` | Job 04 — Publish | **Gated** — YouTube/render/export Not ready; aspect preview is not a publish capability | Yes |
| `/en/for-agencies` | `/ar/for-agencies` | Agency path | Limited to Live rows (local editing, Recipes/Brand Kits, project-file handoff); no team/shared/SSO claims | Yes |
| `/en/creators` | `/ar/creators` | Creator directory | **Gated** — only real, opted-in profiles; empty directory is omitted from nav/sitemap | Yes |
| `/en/creators/[slug]` | `/ar/creators/[slug]` | Creator profile | **Gated** — existing approved real slugs only; with zero approved slugs every request returns localized 404 (never fallback to first creator) | Yes when launched |
| `/en/pricing` | `/ar/pricing` | Pricing | Route reserved; **purchase CTA gated** by `ACCOUNT-09`/`ACCOUNT-10` and claim corrections | Yes |
| `/en/recipes` | `/ar/recipes` | Recipes overview | Starter + public recipes; gated by `EDIT-07/08` | Yes |
| `/en/r/[slug]` | `/ar/r/[slug]` | Shared recipe viewer | `RECIPE_SLUG_REGEX`; missing/private = 404; gated by `EDIT-07/08` | Yes (public only) |
| `/en/docs` | `/ar/docs` | Docs | Only documents shipped behavior; no Not-ready feature docs | Yes |
| `/en/about` | `/ar/about` | About | Copy limited to verified story/claims | Yes |
| `/en/contact` | `/ar/contact` | Contact | **Gated** — only with real inbox/endpoint; no fake form success | Yes |
| `/en/legal` | `/ar/legal` | Legal hub | **Gated** — after legal review + factual alignment (`ACCOUNT-14`) | Yes when launched |
| `/en/privacy` | `/ar/privacy` | Privacy | **Gated** — after legal review + factual alignment | Yes when launched |
| `/en/terms` | `/ar/terms` | Terms | **Gated** — after legal review + factual alignment | Yes when launched |
| `/en/demo` | `/ar/demo` | Voice-led demo | **Gated** — `SPEAK-05` Not ready | Yes when launched |
| `/en/ai-demo` | `/ar/ai-demo` | AI demo | **Gated** — `ENHANCE-07` Not ready | Yes when launched |

### 3.2 Auth and system (`(auth)` / in-place)

| Route (EN) | Route (AR) | Page | Auth state | Indexable |
| :--- | :--- | :--- | :--- | :---: |
| `/en/sign-in` | `/ar/sign-in` | Sign in | Public; redirects signed-in user to validated `next` or `/{locale}/projects` | No |
| `/en/sign-up` | `/ar/sign-up` | Create account + verification step | Public | No |
| `/en/forgot-password` | `/ar/forgot-password` | Forgot password / OTP reset | Public | No |
| `/en/auth/reset-password` | `/ar/auth/reset-password` | Reset password (`token` preserved) | Public token flow | No |
| `/en/auth/verify-email` | `/ar/auth/verify-email` | Verify email (`token`, `callbackURL` preserved) | Public token flow | No |
| any unmatched path | any unmatched path | Localized `not-found` rendered in-place with HTTP 404 | — | No |
| non-GET/HEAD on page pattern | same | `405` with `Allow: GET, HEAD` in-place | — | No |
| any render failure | same | Group-level `error`; root `global-error` fallback | — | No |

Auth email links currently emitted by Better Auth: **reset** emails use unprefixed `/auth/reset-password?token=…`; **verification** emails use `/api/auth/verify-email?token=…&callbackURL=/auth/verify-email` (served by the Better Auth wildcard), which then sends the browser to the callback `/auth/verify-email`. The old unprefixed `/auth/reset-password` and `/auth/verify-email` paths must `308` to `/en/auth/...` preserving `token`/`callbackURL` where present. `T-062`/`T-072` update the email templates/callbacks to localized URLs (`/ar/auth/...` or `/en/auth/...`) without breaking the legacy redirects. The verify page itself reads only the `error` query parameter; it must not be described as consuming a token directly.

### 3.3 Workspace (`(app)`, authenticated, noindex)

All routes require a Better Auth session; unauthenticated requests redirect to `/{locale}/sign-in?next=<encoded path+query>`. Cloud ownership checks use the session owner; not-owned and missing return the same localized 404.

| Route (EN) | Route (AR) | Page | Gate / notes |
| :--- | :--- | :--- | :--- |
| `/en/projects` | `/ar/projects` | Project list + usage/credit summary + new project | `EDIT-04/05/12`; legacy `?new=true` → `/projects/new`; `?tab=templates` → `/templates` |
| `/en/projects/new` | `/ar/projects/new` | New project wizard | `EDIT-12` Beta; local Studio handoff only after `EDIT-14` fixed if cloud project is expected |
| `/en/projects/[id]` | `/ar/projects/[id]` | Project detail | `EDIT-12` Beta; ownership-gated; unknown/not owned = 404 |
| `/en/projects/[id]/create` | `/ar/projects/[id]/create` | Creation Chat | **Gated** — `ENHANCE-02` Not ready |
| `/en/templates` | `/ar/templates` | Personal templates | **Gated** — `EDIT-17` Not ready |
| `/en/tools` | `/ar/tools` | AI Tools Hub | **Gated** — `ENHANCE-01` Not ready |
| `/en/tools/[toolId]` | `/ar/tools/[toolId]` | Tool workspace (11 ids) | **Gated** — `ENHANCE-01`; unknown tool id = 404, not an empty page |
| `/en/brand-kits` | `/ar/brand-kits` | Brand Kits manager | `EDIT-10` Live; cloud-save apply in Studio gated by `EDIT-11` |
| `/en/youtube` | `/ar/youtube` | YouTube manager | **Gated** — `PUBLISH-02/03` Not ready |
| `/en/billing` | `/ar/billing` | Billing, usage, ledger, Paymob checkout | `ACCOUNT-08` Live; checkout `ACCOUNT-09` Beta; hide purchase CTA until verified |
| `/en/checkout` | `/ar/checkout` | Plan checkout | **Gated** — `ACCOUNT-10` Not ready (current stub + wrong prices) |
| `/en/subscription` | `/ar/subscription` | Plan management | **Gated** — `ACCOUNT-10` Not ready |
| `/en/billing/success` | `/ar/billing/success` | Payment return — success | **Gated** — verify server-side return/webhook state; no trust in query totals |
| `/en/billing/cancel` | `/ar/billing/cancel` | Payment return — cancelled | Same gate as success |
| `/en/settings` | `/ar/settings` | — | `308` → `/{locale}/settings/profile` |
| `/en/settings/profile` | `/ar/settings/profile` | Profile: display name, avatar (Beta), email read-only | `ACCOUNT-04` Live; avatar `ACCOUNT-05` Beta |
| `/en/settings/security` | `/ar/settings/security` | Password, MFA (Beta), sessions, sign out, delete account | `ACCOUNT-04` live; MFA/delete gated by `ACCOUNT-06/13` |
| `/en/settings/billing` | `/ar/settings/billing` | Plan, usage, invoice/ledger summary | `ACCOUNT-08`; links to `/billing` |

### 3.4 Admin (`(admin)`, authenticated + role + MFA, noindex)

| Route (EN) | Route (AR) | Page | Gate / notes |
| :--- | :--- | :--- | :--- |
| `/en/admin/payments` | `/ar/admin/payments` | Manual payment review queue | **Gated** — `ACCOUNT-11` Not ready. Unauthenticated → sign-in; signed-in non-admin → 403; admin without completed MFA → MFA challenge (never bypass). |

### 3.5 Studio (`(studio)`, isolated, noindex)

| Route (EN) | Route (AR) | Page | Gate / notes |
| :--- | :--- | :--- | :--- |
| `/en/studio` | `/ar/studio` | Local-first Studio entry | `EDIT-01..10` local flows; no sign-in required for local project; recipe query `?recipe=<slug>` preserved for `EDIT-07` |
| `/en/studio/[id]` | `/ar/studio/[id]` | Project editor deep link | **Gated** — `EDIT-14` Not ready until project loading + ownership is fixed in `T-069`. Local OPFS id may resolve first; cloud id requires auth/ownership; missing/not-owned = localized 404. |

Studio routes are always hard-navigated from outside `(studio)`. Every `/studio/*` response carries `COOP: same-origin`, `COEP: require-corp`, `CORP: same-origin`, strict nonce/hash CSP, and no site/workspace bundles.

## 4. Dynamic segment rules

| Segment | Valid values | Invalid / missing | Auth / disclosure |
| :--- | :--- | :--- | :--- |
| `[locale]` | `ar`, `en` | Other segments are not locales; unknown routes → localized 404 according to first segment rules | — |
| `[toolId]` | Exact 11 ids in `packages/sdk/src/tools-registry.ts` | Localized 404 | Route gated by `ENHANCE-01` |
| `[slug]` (creators) | Slug present in the approved, real, opted-in creator dataset | Localized 404; never fall back to the first profile | Public only for approved profiles |
| `[slug]` (recipes) | `/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/` (`RECIPE_SLUG_REGEX`) | Localized 404 | Public only for starter/published recipes; private recipes do not leak existence |
| `[id]` projects/Studio | `/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/` | Localized 404 | Workspace: session owner. Studio cloud id: auth + ownership; local OPFS id: local only. Missing vs not-owned are indistinguishable. |

`[id]` accepts local ids (`project-…`) and cloud UUIDs. Canonical URLs are generated with `encodeURIComponent`; reserved ids `new` only apply to `/projects/new` (the route parser checks the static segment first). `/projects/new/create` is not valid (`id = new` reserved) → localized 404.

## 5. Legacy redirect and retirement rules

### 5.1 Redirects (308 permanent; preserve functional query only)

| Legacy / current pattern | Scope | Target | Reason |
| :--- | :--- | :--- | :--- |
| `/{locale}/login` | ar, en | `/{locale}/sign-in` | Old Studio sign-in URL |
| `/login` | unprefixed | `/en/sign-in` | Old Studio/legacy alias |
| `/{locale}/register` | ar, en | `/{locale}/sign-up` | Old Studio sign-up URL |
| `/register` | unprefixed | `/en/sign-up` | Old Studio/legacy alias |
| `/{locale}/payment-success` | ar, en | `/{locale}/billing/success` | Old Studio payment return |
| `/payment-success` | unprefixed | `/en/billing/success` | Old Studio alias |
| `/{locale}/payment/success` | ar, en | `/{locale}/billing/success` | Current Muejam exact route |
| `/payment/success` | unprefixed | `/en/billing/success` | Current Muejam exact route |
| `/{locale}/settings` | ar, en | `/{locale}/settings/profile` | Split settings into subroutes |
| `/settings` | unprefixed | `/en/settings/profile` | Current prefix route |
| `/{locale}/auth` | ar, en | `/{locale}/sign-in` | No `/auth` landing page |
| `/auth` | unprefixed | `/en/sign-in` | Current fallback path |
| `/{locale}/projects?tab=templates` | ar, en | `/{locale}/templates` | Old personal templates tab (drop query) |
| `/projects?tab=templates` | unprefixed | `/en/templates` | Current prefix route |
| `/{locale}/projects?new=true` | ar, en | `/{locale}/projects/new` | Old new-project modal (drop query) |
| `/projects?new=true` | unprefixed | `/en/projects/new` | Current prefix route |
| `/{locale}/studio?project=[id]` | ar, en | `/{locale}/studio/[id]` | Legacy project deep-link form (valid id only; drop `project` query) |
| `/studio?project=[id]` | unprefixed | `/en/studio/[id]` | Current workspace handoff |
| `/{locale}/creators/transcript` | ar, en | `/{locale}/speak` | Old Studio feature page (captions/transcript) |
| `/{locale}/creators/workflow` | ar, en | `/{locale}/edit` | Old Studio workflow feature page |
| `/{locale}/creators/tts` | ar, en | `/{locale}/speak` | Old Studio TTS feature page |
| `/{locale}/creators/clone` | ar, en | `/{locale}/speak` | Old Studio voice-clone feature page |
| `/{locale}/creators/ai-chat` | ar, en | `/{locale}/edit` | Old Studio AI-chat/Director feature page |
| `/creators/{transcript,workflow,tts,clone,ai-chat}` | unprefixed | `/en/{speak|edit}` per above | Current creator-route collision; these five slugs are not people |
| `/{locale}/products/text-to-speech` | ar, en | `/{locale}/speak` | Consolidated into four-job IA |
| `/{locale}/products/voice-cloning` | ar, en | `/{locale}/speak` | Consolidated into four-job IA |
| `/products/text-to-speech`, `/products/voice-cloning` | unprefixed | `/en/speak` | Current Muejam routes |
| `/{locale}/solutions/content-creators` | ar, en | `/{locale}` | Creator story lives on home/job pages |
| `/{locale}/solutions/marketers` | ar, en | `/{locale}/for-agencies` | Agency story |
| `/solutions/content-creators`, `/solutions/marketers` | unprefixed | `/en` / `/en/for-agencies` | Current Muejam routes |
| `/{locale}/compare` | ar, en | `/{locale}/pricing` | Unverified competitor claims; retire comparison page |
| `/compare` | unprefixed | `/en/pricing` | Current Muejam exact route |
| `/{unprefixed canonical pattern}` | all remaining paths listed in §3 | `/en/{same path + functional query}` | Old Muejam default-English URLs; applies to `/recipes`, `/pricing`, `/privacy`, `/terms`, `/sign-in`, `/sign-up`, `/forgot-password`, `/about`, `/contact`, `/creators*`, `/docs`, `/legal`, `/for-agencies`, `/edit`, `/speak`, `/enhance`, `/publish`, `/r/*`, `/projects*`, `/templates`, `/tools*`, `/brand-kits*`, `/youtube`, `/billing*`, `/checkout`, `/subscription`, `/admin/payments`, `/auth/reset-password`, `/auth/verify-email`, `/demo`, `/ai-demo`, `/settings*` (bare `/settings` has the more specific `/en/settings/profile` rule; `/settings/profile|security|billing` map to their `/en` equivalents), `/studio*` |

Redirect chains are forbidden: no rule redirects to another redirect source. Locale-less legacy targets resolve directly to a final canonical route.

### 5.2 Retirements (`410 Gone`)

| Pattern | Scope | Reason |
| :--- | :--- | :--- |
| `/remotion-poc` and `/{locale}/remotion-poc` | all | Legacy internal Remotion test bench; not a product page |
| `/early-access`, `/waitlist` and their `/{locale}/…` forms | all | Stale pre-launch routes not present in current product |
| `/design-system` and `/{locale}/design-system` | all | Legacy internal page; design system lives in docs/components |
| `/404`, `/405`, `/{locale}/404`, `/{locale}/405` | all | Dedicated error pages are builder artifacts; real HTTP 404/405 render in-place |
| `/app`, `/studio.html`, `/app.html`, `/{locale}/studio.html`, `/{locale}/app.html` | all | Raw dual-HTML artifacts removed |
| `/index.html`, `/recipes.html`, `/pricing.html`, `/privacy.html`, `/terms.html`, `/404.html`, `/405.html`, `/sign-in.html`, `/sign-up.html`, `/forgot-password.html` | root only (plus `/{locale}/…` equivalents) | Old prerendered HTML artifacts removed |

Unprefixed `/for-agencies` is **not** retired: it follows §1 rule 3 and `308` redirects to the new canonical `/en/for-agencies`; `/ar/for-agencies` and `/en/for-agencies` are canonical pages.

Everything not listed as canonical, redirect or retired returns a localized `404` in-place. No SPA wildcard fallback to the account overview.

### 5.3 Retired source route collision

Old Studio used `/creators/transcript`, `/workflow`, `/tts`, `/clone`, `/ai-chat` as feature detail pages. The current Muejam creator directory uses `/creators/[slug]` for people. The five legacy feature slugs are permanently redirected to job pages; `/creators/[slug]` serves people only. Unknown slugs return localized `404`.

## 6. Reconciliation

### 6.1 Legacy Studio (29 page routes)

| Legacy page | Outcome |
| :--- | :--- |
| `/` | Canonical `/{locale}`; `/` = 307 detector |
| `/about` | Canonical `/{locale}/about` |
| `/ai-demo` | Canonical `/{locale}/ai-demo`, **gated** (`ENHANCE-07`) |
| `/checkout` | Canonical `/{locale}/checkout`, **gated** (`ACCOUNT-10`) |
| `/compare` | 308 `/{locale}/pricing` |
| `/contact` | Canonical `/{locale}/contact`, **gated** copy/real inbox |
| `/creators` | Canonical `/{locale}/creators`, **gated** real profiles |
| `/creators/[id]` | Five old feature ids → `/{locale}/speak` or `/{locale}/edit`; approved person slugs → `/{locale}/creators/[slug]`; unknown → 404 |
| `/docs` | Canonical `/{locale}/docs` |
| `/forgot-password` | Canonical `/{locale}/forgot-password` |
| `/legal` | Canonical `/{locale}/legal` |
| `/login` | 308 `/{locale}/sign-in` |
| `/payment-success` | 308 `/{locale}/billing/success` |
| `/pricing` | Canonical `/{locale}/pricing`, purchase gated |
| `/privacy` | Canonical `/{locale}/privacy` |
| `/products/text-to-speech` | 308 `/{locale}/speak` |
| `/products/voice-cloning` | 308 `/{locale}/speak` |
| `/projects` | Canonical `/{locale}/projects`; query redirects for `tab=templates`/`new=true` |
| `/projects/new` | Canonical `/{locale}/projects/new` |
| `/projects/[id]/create` | Canonical `/{locale}/projects/[id]/create`, **gated** |
| `/register` | 308 `/{locale}/sign-up` |
| `/remotion-poc` | 410 |
| `/settings` | 308 `/{locale}/settings/profile` |
| `/solutions/content-creators` | 308 `/{locale}` |
| `/solutions/marketers` | 308 `/{locale}/for-agencies` |
| `/studio/[id]` | Canonical `/{locale}/studio/[id]`, **gated** (`EDIT-14`) |
| `/subscription` | Canonical `/{locale}/subscription`, **gated** |
| `/terms` | Canonical `/{locale}/terms` |
| `/youtube` | Canonical `/{locale}/youtube`, **gated** |

### 6.2 Current Muejam pattern inventory (44 entries)

| Source | Count | Classification |
| :--- | :---: | :--- |
| Site routes (`/`, `/recipes`, `/pricing`, `/privacy`, `/terms`, `/404`, `/405`, `/sign-in`, `/sign-up`, `/forgot-password`) | 10 | `/` special 307; four public pages unprefixed → `/en/*`; `/sign-in|sign-up|forgot-password` → `/en/*`; `/404|405` → 410 |
| Exact app routes (`/projects/new` … `/solutions/marketers`) | 23 | Canonical localized equivalents in §3, except `/payment/success` → `/billing/success`, `/compare` → `/pricing`, products → `/speak`, solutions → home/agency; `/admin/payments` gated; all unprefixed enter via 308 `/en/*` |
| Dynamic routes (`/tools/:toolId`, `/projects/:id/create`, `/projects/:id`, `/creators/:slug`, `/r/:slug`) | 5 | Canonical patterns in §3; unprefixed 308 to `/en/*` |
| Prefix routes (`/projects`, `/brand-kits`, `/billing`, `/settings`) | 4 | Canonical localized equivalents in §3.3; `/settings` → `/settings/profile`; unprefixed 308 `/en/*` |
| Studio (`/studio`, `/studio/*`) | 2 | Canonical `/{locale}/studio` and `/{locale}/studio/[id]`; unprefixed 308 `/en/*` |

**Result:** every current route pattern and every legacy Studio page has exactly one classification: canonical (possibly launch-gated), 308 redirect, 410 retirement, or localized 404.

## 7. Metadata and caching rules

- **`<html lang>` and `dir`:** `ar` → `lang="ar" dir="rtl"`; `en` → `lang="en" dir="ltr"`.
- **Canonical / hreflang:** every indexable page emits self-canonical, `hreflang="ar"`, `hreflang="en"`, and `x-default` = `/` on the root route (the language detector) or the route's own `DEFAULT_LOCALE` equivalent (`/en/...`) on inner pages and starter recipes (dated clarification 2026-12-25 below). Never emit hreflang for noindex routes.
- **Open Graph:** per-page localized title/description/image; no builder defaults or stale year.
- **Cache:** marketing pages may be static/ISR with build-time CSP hashes; auth/app/admin pages are dynamic with `Cache-Control: private, no-store`; Studio uses `Cache-Control: private, no-cache` per ADR-0013 (dated clarification 2026-12-25 below); root locale redirect is `private, no-store`.
- **Sitemap/robots:** sitemap lists only indexable localized public routes that are actually launched; auth/workspace/admin/Studio and gated/unlaunched routes are excluded. `robots.txt` disallows no private page paths needed for security (noindex + auth guards are the control).
- **RTL:** all components use logical properties; locale switch keeps path/query/hash; admin/account status data (numbers, timecodes) stays `dir="ltr"` where needed.

## 8. Owner approval record (2026-12-25)

Approved by the owner on **2026-12-25** together with the truth matrix and ADR-0013:

1. **Canonical slugs approved:** `/edit`, `/speak`, `/enhance`, `/publish`, `/for-agencies`; `/creators`; `/settings/profile`, `/settings/security`, `/settings/billing`; all other routes in §3.
2. **Redirects approved:** `/compare` → `/pricing`; old products → `/speak`; old solutions → home/agency; five legacy creator-feature slugs → `/speak` or `/edit`; `/404` and `/405` → `410`; all other 308/410 rules in §5.
3. **Locale model approved:** root `307` detection; canonical `/ar/*` and `/en/*`; old unprefixed URLs `308` → `/en/*`; no `/en` alias redirect.
4. **Launch gates approved (truth-first cutover):** routes tied to Not-ready capabilities stay unlinked and return 404/410 until the corresponding truth-matrix row is upgraded and re-audited. Wiring them is a separate scoped task; T-061/T-068 must not build placeholder pages.
5. **Missing proof inputs:** no real support inbox, opted-in creator dataset or legal review was supplied; `/contact`, `/creators`, `/legal`, `/privacy` and `/terms` remain gated until they are provided.

No route in this document is implemented by T-055; implementation starts in T-056 onward. Any change to an approved route, redirect, retirement or launch gate requires a dated amendment here.
## 9. Dated clarifications

- **2026-12-25 — cache-control wording (T-056):** Studio responses use `Cache-Control: private, no-cache` to preserve the existing dual-HTML isolation invariant and ADR-0013 §4; auth, app/workspace and admin dynamic pages use `private, no-store`; public static/ISR pages remain cacheable. This corrects the earlier broad wording in §7 that grouped Studio under `no-store`.
- **2026-12-25 — immutable assets (T-056):** `/_next/static/*` content-hashed assets use `public, max-age=31536000, immutable`; `/wasm/*` filenames are not content-hashed and use `public, max-age=0, must-revalidate`, both carrying COEP `require-corp` + CORP `same-origin` for Studio isolation.
- **2026-12-25 — gated design-system harness (T-057):** `/{locale}/harness/design-system` is a non-indexed dynamic internal test route under the `(design-system-harness)` root layout. It returns `404` unless `MUEJAM_DESIGN_SYSTEM_HARNESS=1` at request time, is excluded from navigation/sitemap and carries `robots: noindex, nofollow`; the retired `/design-system` routes remain non-canonical and currently return `404` in the T-056/T-057 foundation, with their approved `410` retirement implemented by T-072 per §5.
- **2026-12-25 — core unprefixed redirects & error CSP (T-056):** T-056 implements root `307`, uppercase/trailing-slash `308`, and `308` for unprefixed canonical prefixes (`/studio`, `/projects`, `/sign-in`, `/sign-up`, `/forgot-password`, `/auth`, `/billing`, `/brand-kits`, `/templates`, `/tools`, `/youtube`, `/checkout`, `/subscription`, `/settings`, `/admin`) to `/en/*`. Full legacy redirect/410 classifications in §5 remain implemented by T-072. Unmatched routes, unsupported locale paths and reserved paths such as `/sitemap.xml` and `/favicon.ico` render dynamic nonce-CSP 404 HTML; global error pages are nonce-CSP with no inline styles.
- **2026-12-25 — per-page `x-default` `hreflang` & live metadata routes (T-060):** Root (`/`) keeps `x-default` = `/` (language detector), while inner indexable routes and starter recipes emit per-page `x-default` pointing to their `DEFAULT_LOCALE` equivalent (`/en/...`) for valid Google Search Console clustering. `src/app/sitemap.ts`, `src/app/robots.ts` (replacing deleted `public/robots.txt`), and `src/app/manifest.ts` now serve HTTP `200` at `/sitemap.xml`, `/robots.txt`, and `/manifest.webmanifest`.
