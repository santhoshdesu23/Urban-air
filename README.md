# BreatheWise — Urban Air Quality Assistant

> **"Know your air. Change your routine. Protect your surroundings."**

BreatheWise is a TypeScript-strict, accessibility-oriented, Vercel-serverless urban air-quality intelligence platform designed to help families, commuters, students, and local communities interpret ambient pollution data, compare regional air-quality hotspots across cities, understand which pollutants drive health risk, and adopt lower-exposure daily routines.

Built exclusively for **100% serverless Vercel deployment** (Next.js App Router + Route Handlers + Upstash Redis).

---

## 1. Problem Statement & Target Users

### The Urban Air-Quality Gap

Billions of urban residents encounter severe winter temperature inversions and chronic vehicular/particulate pollution, yet conventional weather apps present only a single opaque AQI digit. Users still struggle to answer urgent everyday questions:

- _"Which city or district currently has higher pollution (a hotspot), and which pollutant is driving it?"_
- _"When in the next 24–48 hours is outdoor pollution lowest or highest?"_
- _"Is it better to walk beside traffic, ride an electric metro, or reschedule my workout indoors?"_
- _"How can I clean indoor air safely on a zero-cost or modest budget without falling for marketing myths?"_

### Target Users

- **Urban Commuters & Working Professionals:** Adjusting departure times, cabin recirculation, and transit modes to reduce particulate inhalation.
- **Families with Children, Older Adults & Sensitive Individuals:** Creating filtered indoor sanctuary zones and scheduling safe midday ventilation.
- **Students & Fitness Enthusiasts:** Balancing outdoor activity against modeled pollution spikes.
- **Neighborhoods & Campus Communities:** Organizing practical anti-burning and clean-commute action plans.

---

## 2. Core Solution & Implemented Features

> **Honesty Principle:** All items listed in this section reflect **actively implemented** functionality. Planned future capabilities are separated into Section 13.

### A. Location-Aware Atmospheric Dashboard (`/`)

- **Multi-Standard Clarity Without Mixing Formulas:** Toggle cleanly across Indian **CPCB NAQI** (0–500 piecewise linear sub-indices), **US EPA AQI**, and **European EAQI** (1–6 bands). Health implications and immediate behavioral advisories adapt dynamically to the active standard.
- **Modeled Pollutant Breakdown Grid (`PM2.5`, `PM10`, `NO2`, `SO2`, `CO`, `O3`):** Highlights the dominant pollutant, compares Copernicus CAMS dispersion estimates against CPCB 24-hr/8-hr safe thresholds, and displays rolling sample coverage (`validHoursCount`, native vs. interpolated model steps).
- **24h / 48h Hourly Forecast & Accessible Data Table:** Interactive Recharts trend visualization highlighting the day's **Optimal Outdoor Window** and **Peak Hazard Window**, paired with a toggleable semantic HTML data table (`View Data Table`).
- **5-Day Atmospheric Outlook:** Local calendar-day min/max/average ranges and high-risk hours.
- **City Hotspot Comparison:** Compare the currently viewed city side-by-side against another city using on-demand CAMS/Open-Meteo data to identify regional hotspots, index deltas, and dominant pollutant differences.

### B. Personalized Daily Routine Planner (`/planner`)

- **7-Phase Routine Engine:** Adapts early morning wake-up, cooking preparation, commute transit, midday solar ventilation flushes, evening decontamination, exercise timing, and bedroom overnight filtration to ambient AQI and user profile settings.
- **Strict Unavailable-Data Precaution:** When AQI cannot be computed, schedules provide cautious precaution instead of assuming clean air.
- **Local Daily Progress Persistence:** Completed and skipped routine tasks persist per calendar day in browser `localStorage` with runtime Zod validation.

### C. Indoor Air Quality Intelligence (`/indoor-air`)

- Evidence-based protocols across True HEPA CADR sizing, solar inversion ventilation timing, household emitter control (incense, candles, gas cooking), and damp cleaning.
- Explicit scientific debunking alerts against toxic ozone generators, salt lamps, and potted-plant particle removal claims.
- Interactive checklist with keyboard-navigable `role="tablist"` guide categories and budget tiers (`Free`, `Low Budget`, `Moderate Budget`).

### D. Sustainable Alternatives (`/sustainable-choices`)

- Concrete guidance across Clean Transportation, Household Energy, and Anti-Burning stewardship, listing assumptions and a realistic disclaimer that individual shifts lower personal exposure and carbon footprints while ambient citywide air requires collective policy action.

### E. Direct Impact & Measurement Tracker (`/impact`)

- **Transparent Avoided Emissions Engine:** Computes estimated `kg CO2e` avoided using audited DEFRA/ARAI 2024 passenger emission factors with full formula disclosure.
- **Real User-Logged Weekly Estimates:** Starts transparently empty with zero fabricated mock data; clicking **"Log Today's Commute Savings"** persists user-entered commute estimates locally to build the 7-day bar chart and semantic data table without counting uncompleted planned routines as achieved exposure reduction.
- **Personal Exposure Shield:** Displays modeled routine timing estimates strictly when ambient AQI is available and routine steps are marked complete (displays unavailable when AQI readings are missing, and planned-only when no routine steps have been completed).

### F. Environmental AI Advisor (`/assistant`)

- **Structured Output Contract:** Every reply returns summary, atmospheric context, action steps, reasoning, personal exposure impact, environmental impact, confidence, guideline citations, and non-medical caveats.
- **Multi-Provider Waterfall + Deterministic Fallback:** Prioritizes configured Vercel AI Gateway (`AI_GATEWAY_API_KEY`), direct Google Gemini (`GOOGLE_GENERATIVE_AI_API_KEY`), or direct OpenAI (`OPENAI_API_KEY`). When credentials are missing, rate-limited, or timed out, cascades seamlessly to the built-in deterministic rule engine.

### G. Community Action Center (`/community`)

- Local browser-persisted multi-day challenges (`7-Day Cleaner Commute`, `Smoke-Free Home`, etc.) with honest disclosure of local-only tracking (zero fabricated user counters) and official reporting links for open waste burning (CPCB Sameer / Swachhata).

---

## 3. System Architecture

```mermaid
flowchart LR
  User["Browser UI (React 19 + AppProvider)"] -->|"Same-Origin / Allowlisted CORS"| API["Next.js 15 Vercel Route Handlers"]
  API -->|"1. Enforce Explicit Origin Allowlist"| CORS["src/lib/security/cors.ts"]
  API -->|"2. Distributed Sliding Window"| RL["Upstash Redis (@upstash/ratelimit)"]
  API -->|"3. Zod Strict Validation"| Zod["src/lib/validation/api-schemas.ts"]
  API -->|"/api/air-quality & /api/recommendations"| OM["OpenMeteoAirQualityProvider (Bounded FIFO Cache)"]
  OM -->|"HTTPS Forecast & Geocoding"| OpenMeteo["Open-Meteo / Copernicus CAMS APIs"]
  OM -->|"CPCB NAQI Sub-Index Math"| CPCB["src/lib/air-quality/cpcb.ts"]
  API -->|"/api/assistant (Server-Authoritative AQI Fetch)"| Waterfall["Vercel AI SDK v4 Waterfall + Bounded Fetch"]
  Waterfall -->|"Fallback"| Engine["Deterministic Expert Engine"]
```

### Folder Structure

```text
urban-air/
├── public/                              # Web manifest & vector icon
├── src/
│   ├── app/
│   │   ├── api/                         # Vercel Serverless Route Handlers
│   │   │   ├── air-quality/route.ts
│   │   │   ├── assistant/route.ts
│   │   │   ├── location/search/route.ts
│   │   │   └── recommendations/route.ts
│   │   ├── assistant/, community/, impact/, indoor-air/, planner/, sustainable-choices/
│   │   ├── globals.css, layout.tsx, page.tsx
│   ├── components/
│   │   ├── features/                    # Modular UI features (Dashboard, Comparison, Charts, Modals)
│   │   └── layout/                      # Accessible Header & Footer
│   ├── hooks/
│   │   └── use-accessible-dialog.ts     # Modal focus trap, Escape key & focus restoration
│   ├── lib/
│   │   ├── air-quality/                 # CPCB math, Open-Meteo normalizer, standards, service
│   │   ├── assistant/                   # Bounded fetch, provider config, timeout caps, expert engine
│   │   ├── community/, impact/, indoor-air/, planner/, sustainability/
│   │   ├── context/app-context.tsx      # Abort-safe, decoupled global React state
│   │   ├── security/                    # Distributed rate limit & explicit CORS allowlist
│   │   ├── storage/safe-storage.ts      # Zod-validated localStorage wrapper
│   │   └── validation/                  # Shared Zod schemas & standardized error builders
│   ├── test/                            # Vitest unit, security, API, and component suites
│   └── types/                           # Shared TypeScript interfaces
```

---

## 4. Data Sources, AQI Standards & Algorithms

### Atmospheric Data Sources & Transparency

- **Copernicus Atmosphere Monitoring Service (CAMS) via Open-Meteo:**
  - Global domain (~45 km grid, 3-hourly native resolution, hourly API interpolation).
  - European regional domain (~11 km grid, 1-hour native resolution).
  - **Explicit Disclosure:** Always labeled across API payloads and UI badges as _model-based dispersion estimates_, never falsely claimed as physical hardware sensor stations.
- **Open-Meteo Geocoding API:** City coordinate search.
- **Emission Factors:** UK DEFRA/BEIS (2024) & ARAI urban passenger transport factors.

### Air Quality Standards & Algorithms

- **Indian CPCB NAQI (2014):** Contiguous piecewise linear interpolation across 6 categories (`Good` 0–50 through `Severe` 401–500) with mandatory backward rolling averages (24h min 16h valid for `PM2.5`, `PM10`, `NO2`, `SO2`; 8h min 6h valid for `CO`, `O3`) and CPCB data-sufficiency gating ($\ge 3$ eligible pollutants including at least one particulate indicator).
- **Binary-Search Series Slicing (`cpcb.ts` & `open-meteo.ts`):** Time series are parsed, cleaned, chronologically sorted, and deduplicated once (`prepareHourlySeries`), enabling $O(\log n)$ backward rolling window evaluation across 48 forecast intervals.
- **Bounded FIFO Provider Cache:** Coordinate responses (`raw` Open-Meteo series keyed by rounded `(lat, lon)`) are cached in memory for 10 minutes with a bounded capacity of **200 entries (FIFO eviction)**, preventing duplicate upstream calls across location aliases while keeping `locationName` and `modelAgeMinutes` dynamic per request.

---

## 5. Security & Responsible AI Measures

- **Server-Authoritative Environmental Grounding:** Both `/api/recommendations` and `/api/assistant` reject client-supplied `currentAqi` / `dominantPollutant` via `.strict()` Zod schemas and resolve atmospheric context directly on the server from validated `(lat, lon)` coordinates.
- **Explicit CORS & Origin Allowlist (`src/lib/security/cors.ts`):** Blocks unauthorized cross-origin browser requests (`403 CORS_ORIGIN_DENIED`) and preflights while never allowing `*` or blanket subdomain wildcards (`*.vercel.app`). Configured via `ALLOWED_ORIGINS`, `NEXT_PUBLIC_APP_URL`, and exact canonical Vercel host variables.
- **Distributed Fail-Closed Rate Limiting (`src/lib/security/distributed-rate-limit.ts`):** Uses `@upstash/redis` + `@upstash/ratelimit` sliding windows with HMAC-SHA256 client-IP pseudonymization (`@vercel/functions` `ipAddress`), strictly failing closed (`HTTP 503`) in deployed environments if Redis credentials, trusted IP, or hash secret are unavailable/timeout.
- **Bounded Streaming Request-Body Parsing (`src/lib/validation/api-response.ts`):** `safeParseJsonBody` reads `request.body` incrementally via Web Streams, counts UTF-8 bytes per chunk without trusting `Content-Length` alone, and cancels upstream reading (`400 PAYLOAD_TOO_LARGE`) as soon as chunks exceed 64 KB. This prevents application-level buffering of oversized JSON payloads, though runtime/network limits prior to handler invocation remain governed by the Vercel platform.
- **Bounded AI Response Streaming & Timeouts:** Protects against `GHSA-866g-f22w-33x8` / CWE-400 via chunk-level stream limiting (`MAX_AI_RESPONSE_BYTES`, default 1 MiB, hard ceiling 10 MiB) and capped provider/route timeout budgets (`15s`/`30s` ceiling).
- **Secret Hygiene & Safe Error Responses:** Error builders strip stack traces and file paths; provider telemetry redacts API key patterns (`vck_***`, `sk-***`, `AIzaSy***`); zero secret keys are prefixed with `NEXT_PUBLIC_`.

---

## 6. Accessibility Improvements (Targeting WCAG 2.2 AA)

- **Contrast Improvements:** Severity badges, numeric readouts, and light-surface labels/placeholders use dark AA-oriented Tailwind palettes alongside color + text category indicators (never relying on color alone).
- **Semantic Chart Alternatives:** Both Hourly Forecast (`HourlyChart`) and 7-Day Logged Estimates (`ImpactView`) provide `sr-only` summaries, `role="img"` descriptions, and expandable semantic `<table>` views with `<th scope="col">`.
- **Keyboard & Dialog Focus Management:** `LocationModal` and `ProfileModal` use `useAccessibleDialog` for `Tab`/`Shift+Tab` focus trapping, `Escape` closing, initial focus placement, and trigger focus restoration on close; `IndoorView` implements `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard navigation across `role="tablist"`.
- **Landmarks, Grouping & Motion:** Skip link (`#main-content`), semantic `<fieldset>`/`<legend>` form sections in `ProfileModal`, explicit `htmlFor`/`id` control pairings, `aria-pressed` states across `CommunityView` and standard toggles, and `prefers-reduced-motion` CSS compliance.
- **Audit Status:** Full WCAG 2.2 AA compliance is **not yet claimed** — an automated browser audit (`axe-core` / Lighthouse) and manual screen-reader evaluation remain outstanding prior to formal accessibility certification.

---

## 7. Automated Testing & Quality Commands

```bash
npm run format:check   # Prettier formatting check
npm run typecheck      # Strict TypeScript compilation check
npm run lint           # ESLint (Next.js core-web-vitals + TypeScript)
npm test               # Vitest unit, API security, CORS, cache & React Testing Library suites
npm run build          # Vercel serverless production Next.js build verification
```

Test coverage spans **15 test files** covering CPCB breakpoint math & rolling coverage, Open-Meteo temporal resolution & FIFO caching, explicit CORS & Zod strict validation, fail-closed Upstash rate limiting, AI gateway cascade + timeout aborts + bounded streaming fetch, avoided emissions & weekly log aggregation, planner rules, and accessible component states.

---

## 8. Vercel-Only Deployment Setup

BreatheWise deploys as a unified single-project Next.js application on Vercel:

1. Import repository in Vercel Dashboard (Framework Preset: **Next.js**).
2. Configure environment variables (see [`.env.example`](.env.example)):
   - **Production Rate Limiting:** `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `RATE_LIMIT_HASH_SECRET` (min 16 chars).
   - **AI Advisor (optional if using deterministic engine fallback):** `AI_GATEWAY_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, or `OPENAI_API_KEY`.
   - **Origins & Security:** `NEXT_PUBLIC_APP_URL`, `ALLOWED_ORIGINS` (optional comma-separated origins), `MAX_AI_RESPONSE_BYTES` (optional, max 10 MiB).
3. Run `npm run build` automatically on Vercel deploy.

---

## 9. Known Limitations & Planned Future Improvements

### Current Limitations

- **Atmospheric Spatial Resolution:** CAMS regional modeling uses ~45 km global (~11 km European) grid cells, so localized street-canyon tailpipe spikes right next to heavy traffic can exceed modeled background estimates.
- **Platform-Level Denial-of-Service Boundaries:** Application handlers cancel oversized JSON body streams (> 64 KB) and AI response streams (> 1 MiB), but upstream socket/transport limits prior to route execution remain governed by Vercel serverless edge/runtime protections.
- **Station Telemetry Access:** Live physical CPCB monitoring station feeds are not directly scraped due to authentication/API constraints; BreatheWise intentionally labels CAMS data as dispersion model estimates.
- **Client-Local Personal Storage:** Daily planner completion, weekly impact logs, and community checklists persist locally in `localStorage` without cross-device account synchronization.
- **Corridor Routing:** Urban transit mode guidance and city hotspot comparisons help users select comparatively lower-exposure modes and locations; turn-by-turn street-level GPS pollution routing requires dense street-corner sensor networks not currently available in public global feeds.

### Planned Future Improvements

1. Authenticated integration with official CPCB / municipal reference station APIs where licensed tokens become available.
2. Neighborhood street-corridor exposure weighting when hyperlocal calibrated sensor grids exist.
3. Optional opt-in cloud sync via Vercel KV / Postgres for households sharing sanctuary checklists.
