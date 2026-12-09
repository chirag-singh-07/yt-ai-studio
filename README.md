# AI Shorts Automation Studio

The project is transitioning to a manually supplied, topic-driven Shorts workflow.

## Current foundation

- Next.js App Router dashboard with a monochrome design.
- PostgreSQL/Prisma data layer.
- NVIDIA-compatible text generation through the existing `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, and `AI_API_BASE_URL` settings.
- Script Studio with 30–50 second scripts, scene breakdowns, and manual approval before rendering.
- Local Remotion video composition and detached render worker.
- Topic Library with manual topic entry and CSV, XLSX, TXT, and JSON import previews.

## Removed in Phase 1

- Gemini API and Google Search integration.
- Automated web-based topic discovery and fact-checking.
- Research API routes, service code, provider status, and environment settings.

The old research tables remain represented in Prisma solely to avoid dropping historical rows. No active API, worker, dashboard, or script-generation path reads or writes those tables.

## Setup

1. Copy `.env.example` to `.env`.
2. Set PostgreSQL, Redis, admin, and NVIDIA-compatible provider credentials.
3. Run `npm install`.
4. Run `npm run prisma:generate`.
5. Apply the needed Prisma schema changes using the deployment's migration process.
6. Run `npm run dev`.

No YouTube uploader or publishing scheduler currently exists in the project; those are not simulated.

## Topic Library

Open `/topic-library` to add or edit topics, search and filter the library, or preview a topic-list file before importing it. Imports are limited to 1,000 rows and 5 MB; repeated topics are normalized and skipped. Import batches and topic relationships are stored in PostgreSQL. Apply the additive Topic Library migration before using the database-backed page.
