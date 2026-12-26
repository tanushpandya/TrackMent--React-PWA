# TrackMent — React PWA

Multi-tenant **Academic Project Governance & Mentorship Platform** built with React, TypeScript, Vite, and Tailwind CSS. This Progressive Web App is the **Phase 5 production-ready web client** for TrackMent, connected to the FastAPI backend (`/api/v1/*`) with auth-only Supabase PKCE.

> **Branch:** `EARTH_616` — includes the full Phase 5 FastAPI cutover (Gate B8), security hardening, dual-layout responsive UX, and the **Monolith Graphite & Steel Cobalt** Light/Dark color & shadow system.

---

## Roles & Features

| Role | What They Can Do |
| --- | --- |
| **Student** | Submit weekly deliverables with HTTPS proof links & file attachments, track milestone progress, book mentor consultations, view attendance ledger entries, and inspect published rubric marks. |
| **Team Lead** | Review and verify teammate submissions, manage team formation invitations & join requests, update progress/objectives, and upload primary/supplementary phase PDF reports. |
| **Faculty Mentor** | Manage assigned teams in **Cards / Listing / Gantt** views, inspect team rosters & in-memory signed PDFs, grade configurable rubrics, broadcast notices, toggle marks visibility, and export marks/submissions. Optional AI CommandBot is gated by feature flag and `MENTOR` role. |
| **Admin** | Dedicated console (240px desktop sidebar + 5-tab mobile bar) for drag-and-drop mentor assignment, cohort policies, rubrics, bulk import/export, idea clustering, reminders, and audit logs. |

---

## Architecture (Gate B8 — Auth-Only Supabase)

- **FastAPI Client ([src/lib/apiClient.ts](src/lib/apiClient.ts)):** All application data, uploads, sync, and admin operations go through `/api/v1/*` with:
  - `Authorization: Bearer <jwt>`
  - `X-Institution-Id` tenant header
  - Fresh UUIDv4 `Idempotency-Key` on mutations
  - Single-flight serialized `401` token refresh & retry
  - Immediate sign-out (with unsaved form draft preservation) on `401 Session revoked`
  - Standardized `403` / `409` / `422` / `429` (`Retry-After`) error handling
- **Supabase ([src/services/supabase.ts](src/services/supabase.ts)):** Restricted strictly to GoTrue Auth (Google OAuth PKCE, session persistence, JWT refresh, password update). Zero direct `.from(`, `.rpc(`, `.storage`, `.functions`, or `.channel(` calls exist in non-test `src/`.
- **Realtime Sync & Web Push:** Uses visibility-aware polling + `BroadcastChannel` ([src/services/realtimeSync.ts](src/services/realtimeSync.ts), [src/hooks/useTeamSync.ts](src/hooks/useTeamSync.ts)) and Web Push service worker ([public/push-sw.js](public/push-sw.js)).
- **Dual-Layout UI:** Adapts cleanly between mobile bottom-tab / sheet patterns (`< 768px`) and desktop sticky-sidebar / bento / split-drawer dashboards (`>= 768px`), plus a `Ctrl+K` quick-jump command palette ([src/components/layout/CommandPalette.tsx](src/components/layout/CommandPalette.tsx)).

---

## Design System — Monolith Graphite & Steel Cobalt

Defined in [src/styles/tokens.css](src/styles/tokens.css) and [src/styles/global.css](src/styles/global.css):
- **Typography:** Locally bundled `IBM Plex Sans` (UI) and `JetBrains Mono` (codes, IDs, tabular metrics).
- **Light Mode:** Cool graphite-white canvas (`#F6F6F8`), elevated white cards (`#FFFFFF`), inset panels (`#F1F2F5`), steel cobalt accent (`#1D4ED8`, `#FFFFFF` ink), and directional drop shadows.
- **Dark Mode:** Deep graphite canvas (`#111216`), lifted cards (`#1B1C22`) with `165deg` diagonal sheen, recessed inputs (`#14151A`), bright steel-cobalt accent (`#729CF5`, `#0D1322` dark ink), top-left key-light inset highlights, and contact occlusion shadows.
- **Theme Switching:** Manual Light / Dark / System toggle persisted in `localStorage` with zero flash on reload.

---

## Security Highlights

- **Cloudflare Turnstile** integration on password login (`POST /api/v1/auth/login`).
- **Formula-Injection Protection (CWE-1236):** `sanitizeSpreadsheetCell()` and `sanitizeCsvCell()` neutralize leading whitespace + formula triggers (`=`, `+`, `-`, `@`, `\t`, `\r`) across all CSV/XLSX exports.
- **Strict HTTPS External Links:** `sanitizeExternalUrl()` rejects `http://`, `javascript:`, `data:`, and `vbscript:` URIs. PDF previews validate URIs via `isTrustedPdfFetchUri()` and render in-memory via Blobs.
- **CSP & Headers ([vercel.json](vercel.json)):** Configured for `https://api.trackment.app` and `https://challenges.cloudflare.com`, `/.well-known/*` SPA rewrite exclusion, `/push-sw.js` cache control, and `upgrade-insecure-requests`.
- **CSPRNG Team Codes:** Uses Web Crypto (`generateSecureTeamCode()` in [src/utils/auth-security.ts](src/utils/auth-security.ts)).

---

## Getting Started

### Prerequisites
- Node.js `>= 18`
- npm `>= 9`
- Running TrackMent FastAPI backend (or access to `https://api.trackment.app`)

### Setup
```bash
npm ci
cp .env.example .env.local
```

Configure the required variables in `.env.local`:
```env
VITE_SUPABASE_URL=https://<your-project>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-anon-key>
VITE_API_BASE_URL=http://localhost:8000
VITE_TURNSTILE_SITE_KEY=<optional-cloudflare-turnstile-site-key>
VITE_ENABLE_MENTOR_AI=true
VITE_WEB_PUSH_PUBLIC_KEY=<optional-vapid-public-key>
```

### Development & Verification Scripts
```bash
npm run dev          # Start Vite dev server
npm run typecheck    # Run TypeScript check (tsc --noEmit)
npm run lint         # Run ESLint across the repo
npm run build        # Typecheck + production Vite PWA build
npm test             # Run unit, Gantt QA, perf, security, audit, and Mentor AI suites
```

---

## Folder Structure

```text
public/
  push-sw.js                 # Web Push service worker
src/
  app/                       # App root and React Router routes
  components/
    auth/                    # Turnstile widget
    common/                  # MotionPrimitives, StateViews, ResponsiveSheet, ThemeToggle, PDF viewer
    layout/                  # AppShell, Sidebar, Topbar, MobileTabs, CommandPalette, ProtectedRoute
    mentor/                  # Inspection sheet, structured AI cards, Gantt helpers
  config/                    # Env config & shared constants
  context/                   # AuthContext, BootstrapContext, TeamContext, ToastContext
  features/                  # Role screens (auth, home, student, lead, mentor, admin, team-formation)
  hooks/                     # useBreakpoint, useTeamSync, useEvaluationConfigs
  lib/                       # FastAPI ApiClient
  services/                  # Auth-only Supabase + FastAPI service modules
  styles/                    # tokens.css & global.css (Monolith Graphite & Steel Cobalt)
  tests/                     # Vitest unit tests + security, QA, Gantt, and perf suites
  types/                     # Shared TypeScript models & institution bootstrap types
  utils/                     # Spreadsheet sanitization, URL validation, error sanitizer, drafts
```
