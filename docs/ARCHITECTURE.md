# LongWave Dev, Architecture

This document describes **(1) the architecture as it exists today** (the SPA source in
this repo, served live through the **dev-platform-web** proxy over the dev-platform
backend), and **(2) a proposed target architecture** for a further-productionized build.
Diagrams are [Mermaid](https://mermaid.js.org/) and render natively on GitHub.

> **Live delivery in one line:** this repo builds the single-file SPA; the **dev-platform-web**
> proxy serves it at **tokyo-samurai-dev.jp** (on Render), vendoring this repo as the
> `upstream/poc` submodule and owning `/api` (proxied to the dev-platform backend). Manatal
> is a third-party ATS/CRM reached outbound from the backend, not a LongWave repo.

> **Status legend:** 🟢 exists today · 🟠 proposed (not built yet).

---

## 1. Current architecture (POC) 🟢

The POC is a **single, self-contained `longwave-dev.html`**: all CSS, JS, web fonts
and a curated demo data set are inlined, so it runs by double-clicking the file
(offline, with **no server required**). When the site is served by the proxy
(see [§1b](#1b-backend-behind-the-proxy-)), it progressively hydrates live
jobs/articles/partners from `/api` instead.

```mermaid
flowchart LR
    subgraph authoring["Authoring (src/)"]
        core["src/core/ + shared/<br/>tokens · layout · router · i18n · <b>shared/logic.js</b> · data"]
        feat["src/features/*<br/>header · home · jobs · companies · cv · modals · …"]
        data["src/core/data.js<br/>curated demo set (offline fallback)"]
    end
    build["build.sh<br/>(concatenate by manifest)"]
    bundle["longwave-dev.html<br/>self-contained single file"]
    browser["User's browser<br/>(hash-routed SPA, EN/JA)"]

    core --> build
    feat --> build
    data --> build
    build --> bundle --> browser

    subgraph ci["CI/CD (GitHub Actions)"]
        test["node --test<br/>(unit + data tests)"]
        pkg["package → artifact"]
        rel["tag → GitHub Release"]
    end
    core -. verified by .-> test
    bundle -. uploaded by .-> pkg
    bundle -. attached by .-> rel
```

### How the pieces fit

| Concern | Today |
| --- | --- |
| **UI** | Vanilla HTML/CSS/JS, no framework. One IIFE assembled from `src/` parts by `build.sh`. |
| **Routing** | Client-side hash router (`#/jobs`, `#/companies`, …) in `core/app.js`. |
| **i18n** | `core/i18n.js`: EN/JA dictionaries + `t()`; language toggled in the client. |
| **Domain logic** | `shared/logic.js` (`LW.*`, the `@longwave/logic` package) with pure functions: specialty classification, address→prefecture, salary parsing, filter predicate, age calc. **No DOM, no state.** |
| **Data** | The curated demo set in `core/data.js` is **embedded at build time** (so the standalone/offline file still works). Served by the proxy, the site hydrates live data from `/api` (progressive enhancement in `core/app.js`). |
| **Forms** | The CV/rirekisho builder is **client-only** (generated and printed in-browser; no data leaves the page). Sign-up / inquiry / application forms POST to `/api/leads` and `/api/applications` when served by the proxy (which captures leads capture-first before forwarding); opened as a static/offline file it honestly reports there is no backend instead of faking success. |
| **Tests** | `test/` via Node's built-in `node:test`: unit tests for `LW.*`, EN/JA i18n parity, and guardrail invariants on the shipped bundle. Zero dependencies. |
| **CI/CD** | `.github/workflows/ci.yml` (test + bundle-freshness gate + artifact) and `release.yml` (tag to Release). |
| **Delivery** | The built bundle ships as a CI **artifact** (per push) and a **Release asset** (per tag) for standalone/offline use. The **live site** is served by the **dev-platform-web** proxy at **tokyo-samurai-dev.jp** (on Render), which vendors this repo as the `upstream/poc` submodule and proxies `/api` to the backend. A POC change goes live by bumping that submodule in the proxy; Render then auto-deploys the proxy's `main`. |

### Current data flow 🟢

```mermaid
flowchart LR
    demo["src/core/data.js<br/>(curated demo set)"] -->|build time| bundle["longwave-dev.html<br/>(vendored as upstream/poc)"]
    bundle -->|"open file (offline)"| user["User"]
    proxy["dev-platform-web (proxy)<br/>serves tokyo-samurai-dev.jp"] -->|"serves the SPA + proxies /api"| user
    backend["dev-platform backend<br/>/api"] -.->|"live jobs / companies / partners / articles"| proxy
    user -.->|"sign up / apply (POST /api/leads, /api/applications)"| proxy
    proxy -.->|"forwards (capture-first)"| backend
    backend -.->|"push leads (outbound)"| manatal["Manatal<br/>(third-party CRM)"]
```

**Key trait:** the shipped file is static and self-contained; live listings and lead
capture exist when the proxy serves it. Refreshing the *embedded* demo set means a
rebuild plus a submodule bump; live data refreshes via the backend's ATS sync (§1b).

---

## 1b. Backend behind the proxy 🟢

The live site is served by the **dev-platform-web** proxy, which owns `/api` and proxies it
to the **dev-platform backend** (its own repo). The proxy fronts the backend: it serves this
repo's SPA, answers its own `/healthz` liveness, counts traffic first-party, serves the admin
console at `/admin`, and captures every lead durably (capture-first) before forwarding, so a
cold-starting backend never drops a submission. The backend serves the JSON API, runs the ATS
sync, and pushes leads outbound to **Manatal** (a third-party ATS/CRM SaaS, not a LongWave
repo). It **vendors a byte-identical copy of this repo's `shared/logic.js`** (auto-synced) so it
classifies jobs identically to the frontend by construction.

```mermaid
flowchart TB
    subgraph clients["Clients (served by the proxy)"]
        site["Public site<br/>(SPA from this repo, vendored)"]
        admin["Admin console<br/>(at /admin, Bearer token)"]
    end
    proxy["dev-platform-web (proxy)<br/>tokyo-samurai-dev.jp · /healthz · capture-first leads"]
    subgraph be["dev-platform backend (its own repo)"]
        api["API router<br/>JSON · auth guard · CORS"]
        models["data access<br/>+ normalization"]
        logic["vendored shared/logic.js<br/>(byte-identical copy, auto-synced)"]
        importer["bulk import<br/>CSV/JSON (incl. PDF JD)"]
        subgraph ats["ATS adapters + runSync"]
            live["greenhouse · lever<br/>(live public APIs)"]
            scrape["generic (schema.org JSON-LD)<br/>+ delegators: herp/talentio/<br/>jobcan/persona/randstad/axol/wantedly"]
        end
        db[("datastore<br/>jobs · companies · partners · articles ·<br/>leads · applications · sync_runs")]
        worker["sync worker<br/>(scheduled per source)"]
    end
    manatal["Manatal<br/>(third-party ATS/CRM SaaS)"]
    extats["External ATS boards"]

    site -->|"GET /api/jobs,companies,partners,testimonials,articles,media<br/>POST /api/leads,applications,ev"| proxy
    admin -->|"CRUD · toggle partner 'featured' · trigger sync · import"| proxy
    proxy -->|"proxies /api"| api
    api --> models --> db
    api --> importer --> models
    api --> ats
    worker --> ats
    ats -->|fetch| extats
    ats --> models
    models --> logic
    importer --> logic
    api -->|"push leads (outbound)"| manatal
```

| Concern | As served today 🟢 |
| --- | --- |
| **Proxy** | **dev-platform-web** serves `tokyo-samurai-dev.jp` (Render), vendoring this repo as `upstream/poc`. It serves the SPA and the `/admin` console, answers `/healthz`, counts traffic first-party, and proxies `/api` to the backend (capture-first for lead writes). |
| **API** | Public reads: `GET /api/jobs`, `/api/jobs/:id`, `/api/companies`, `/api/partners`, `/api/testimonials`, `/api/articles`, `/api/media/:id`, `/api/health` (liveness). Public writes: `POST /api/leads`, `/api/applications`, `/api/ev`. Everything else is behind `Bearer ADMIN_TOKEN`. Malformed JSON gives 400, empty leads give 400, hidden jobs never leak to anon. There is no `/api/featured`: "featured" is a boolean on `/api/partners` rows. |
| **Data access** | Persists jobs, companies, partners, testimonials, articles, media, leads and applications; normalizes spec/location through the shared `LW` logic. The datastore and migration specifics live in the backend repo. |
| **ATS** | An adapter registry plus `runSync`. Greenhouse/Lever pull live public JSON; other sources scrape schema.org `JobPosting` via a shared generic parser (thin per-provider delegators). |
| **Import** | CSV/JSON portal exports (and PDF JD import), column-aliased (incl. Japanese), classified, deduped on `(source, source_ref)` namespaced per company. |
| **CRM** | **Manatal** is a third-party ATS/CRM SaaS reached as an outbound integration from the backend: push leads (gated by `MANATAL_API_KEY`) or export CSV (formula-injection-safe). It is not a LongWave repo. |
| **Scheduler** | A scheduled per-source sync worker keeps live listings fresh. |
| **Tests** | The backend repo's own `node:test` suite covers models, import, Manatal branches, ATS detect/parse, the HTTP layer (routing/auth/validation), and the OpenAPI contract. |

### What's still 🟠 (productionizing)

Harden auth beyond the single shared admin token; formalize migrations and resume/file
storage; move the best-effort per-IP rate limiter to the edge/CDN; wire the remaining live
agency-portal APIs (some still arrive via the bulk-import path); and publish
`@longwave/logic` as a real cross-repo package so the vendored copy is replaced by a
dependency. The diagrams in §2 are the target this is growing toward.

> **Deep-dive:** the proxy and backend each document their own internals in their own repos
> (the API contract in the backend's `openapi.yaml`, the proxy's adapter, CORS allowlist,
> traffic counter and admin relay, and the phased readiness plan), next to the code they
> describe. This file covers only the boundary and how this repo plugs into it.

---

## 2. Target architecture (production) 🟠

Goal: **live listings**, **real sign-up/lead capture**, and an **admin path to
curate** roles, without throwing away what works (the pure domain logic and the
clean component split are reused).

```mermaid
flowchart TB
    subgraph ext["External"]
        hrmos["HRMOS ATS API"]
    end

    subgraph backend["Backend 🟠"]
        sync["Sync Worker<br/>(scheduled cron)"]
        db[("Database<br/>Postgres:<br/>jobs · companies · leads · sync_runs")]
        api["Jobs API<br/>(REST/GraphQL, read-only,<br/>server-side filter/search/paginate)"]
        leads["Leads API<br/>(sign-ups + resume upload)"]
        admin["Admin / Curation<br/>(auth)"]
        notify["Recruiter notify<br/>(email / Slack)"]
        files[("Object storage<br/>resumes")]
    end

    subgraph frontend["Frontend 🟢→🟠"]
        cdn["Static site on CDN<br/>(same src/ build)"]
    end

    user(("User"))
    recruiter(("Recruiter"))

    hrmos -->|pull openings| sync
    sync -->|normalize via shared LW logic| db
    db --> api
    api -->|JSON| cdn
    cdn -->|browse / filter| user
    user -->|sign up + CV| leads
    leads --> db
    leads --> files
    leads --> notify --> recruiter
    admin --> db
```

### What changes vs. today

| Concern | Today 🟢 | Target 🟠 |
| --- | --- | --- |
| **Job data** | Embedded in the bundle at build time | Live from **Jobs API** (`GET /jobs?spec=&jp=&remote=&loc=&q=&page=`) backed by Postgres |
| **HRMOS refresh** | Manual sync + rebuild | **Sync Worker** on a schedule (e.g. hourly) writes to the DB; no rebuild needed |
| **Filtering/search** | All client-side over 593 embedded rows | Server-side (indexed) for scale; client keeps the instant-filter UX for the current page |
| **Sign-ups** | Client-only success state | **Leads API** persists the lead + resume to storage and notifies recruiters |
| **CV builder** | Client-only (stays!) | Unchanged: keep PII in the browser; only submit if the user opts in |
| **Hosting** | File / artifact | Static frontend on a **CDN**; backend on a small managed host or serverless |
| **Curation** | Edit data + rebuild | **Admin** UI to feature/hide/override roles (e.g. fix a misclassified spec) |

### Sequence: HRMOS → live listings 🟠

```mermaid
sequenceDiagram
    autonumber
    participant Cron as Scheduler
    participant W as Sync Worker
    participant H as HRMOS API
    participant L as LW logic (shared)
    participant DB as Postgres
    participant API as Jobs API
    participant FE as Frontend (CDN)

    Cron->>W: trigger (hourly)
    W->>H: fetch open positions
    H-->>W: raw postings
    W->>L: classifySpec / locFromAddr / salaryMax / searchHay
    L-->>W: normalized job records
    W->>DB: upsert jobs + companies, record sync_run
    Note over FE,API: later, when a user visits
    FE->>API: GET /jobs?spec=Frontend&jp=business
    API->>DB: query (indexed)
    DB-->>API: rows
    API-->>FE: JSON
```

### Sequence: browse & sign-up 🟠

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant FE as Frontend
    participant API as Jobs API
    participant LE as Leads API
    participant DB as Postgres
    participant R as Recruiter

    U->>FE: open site / pick filters
    FE->>API: GET /jobs?…
    API-->>FE: matching roles
    U->>FE: submit sign-up (+ optional resume)
    FE->>LE: POST /leads
    LE->>DB: store lead
    LE->>R: notify (email/Slack)
    LE-->>FE: 200 → success state
```

### The reuse that makes this clean

`shared/logic.js` (`LW.*`) is **already pure and dependency-free**, and is already
`require()`-d by the Node tests. The **same module powers the Sync Worker's
normalization** (classify specialty, parse prefecture, parse salary, build the search
index), so the frontend and backend agree on classification by construction, and it
stays unit-tested in one place.

```mermaid
flowchart LR
    logic["shared/logic.js (LW.*)<br/>pure domain logic"]
    logic --> fe["Frontend<br/>(filter/sort/display)"]
    logic --> be["Backend Sync Worker 🟠<br/>(normalize on ingest)"]
    logic --> tests["Node tests<br/>(both sides covered)"]
```

---

## 3. Suggested tech choices 🟠

These are sensible defaults, not requirements, chosen for low ops + good DX.

| Layer | Suggestion | Why |
| --- | --- | --- |
| Frontend | Keep the static build, or migrate to **Astro / Next** if SSR/SEO is wanted | Current build is fast and zero-dep; a framework helps if pages grow or SEO/SSR matters |
| Jobs API | **Node + TypeScript** (Fastify/Hono) or serverless functions | Reuse `LW` logic directly (same language); small, read-mostly surface |
| DB | **Postgres** (+ built-in full-text search, or Meilisearch if needed) | Relational fit (jobs↔companies), good filtering/search |
| Sync Worker | Scheduled job (GitHub Actions cron, Cloud Run job, or a queue worker) | Decouples HRMOS refresh from deploys |
| Resume storage | Object storage (S3/R2) with signed uploads | Keep large/PII files out of the DB |
| Hosting | Frontend on a CDN (Cloudflare/Vercel/Netlify); API on a small managed host | Cheap, scalable, simple |
| Secrets | HRMOS token, DB URL, notify webhooks via the host's secret store | Never in the repo |

## 4. Migration path (POC → production) 🟠

1. **Extract the API contract** from today's data shape (`window.__HRMOS_DATA__`), it
   already defines `jobs`, `companies`, `jobs_ja`, `blurb`. Make that the `GET /jobs`
   response shape so the frontend change is minimal.
2. **Stand up Postgres + the Sync Worker**, reusing `shared/logic.js` for normalization.
3. **Add the Jobs API**; switch the frontend from `window.__HRMOS_DATA__` to a `fetch()`
   (keep the embedded data as an offline fallback).
4. **Add the Leads API** + resume storage; wire the existing sign-up modal to it.
5. **Host** the frontend on a CDN; deploy the backend; point the Sync Worker at HRMOS.
6. **Admin/curation** last, once listings are live.

## 5. Repository layout

Frontend source today lives under `src/` (see the [README](../README.md) for the full
map). The system spans multiple repositories, with this one vendored into the proxy:

```
longwave-jobs-poc/     ← this repo (public, a.k.a. LongWave-Dev-POC): the SPA source in
                         src/, shared/ (@longwave/logic, the source of truth), build.sh,
                         longwave-dev.html, docs/
dev-platform-web/      ← the proxy. Serves the live site at tokyo-samurai-dev.jp (Render,
                         auto-deploys main on commit). Vendors THIS repo as the
                         upstream/poc submodule, owns /api, maps jobs to companies in its
                         adapter, counts traffic first-party, and serves /admin.
dev-platform-backend/  ← the data/API service behind the proxy: jobs, companies, partners,
                         testimonials, articles, media, leads, applications, events; runs
                         the ATS sync and pushes leads outbound to Manatal.
Manatal (external)     ← third-party ATS/CRM SaaS, an outbound integration from the
                         backend. Not a LongWave repo.
```

> **How a POC change ships:** commit here, then bump the `upstream/poc` submodule in
> **dev-platform-web**; Render auto-deploys the proxy's `main` and the change is live at
> tokyo-samurai-dev.jp. The shared `LW` domain logic lives in
> **[`shared/logic.js`](../shared/README.md)** (`@longwave/logic`) as the single source of
> truth; the proxy/backend carry a byte-identical vendored copy (auto-synced) for
> normalization. Publishing `@longwave/logic` as a real cross-repo package is the remaining
> step to fully formalize the split.
