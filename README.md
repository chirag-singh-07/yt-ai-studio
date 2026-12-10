# AI Shorts Automation Studio

The project is transitioning to a manually supplied, topic-driven Shorts workflow.

## Current foundation

- Next.js App Router dashboard with a monochrome design.
- PostgreSQL/Prisma data layer.
- NVIDIA Nemotron Lightning script generation and Nemotron Rerank topic selection. Both reuse `AI_API_KEY`.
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
2. Set PostgreSQL, Redis, admin, and NVIDIA provider credentials. `AI_MODEL` is the text-generation model; `AI_RERANK_MODEL` is used to find the best matching pending topic. Both use the same `AI_API_KEY`.
3. Run `npm install`.
4. Run `npm run prisma:generate`.
5. Apply the needed Prisma schema changes using the deployment's migration process.
6. Run `npm run dev`.

No YouTube uploader or publishing scheduler currently exists in the project; those are not simulated.

## Topic Library

Open `/topic-library` to add or edit topics, search and filter the library, or preview a topic-list file before importing it. Imports are limited to 1,000 rows and 5 MB; repeated topics are normalized and skipped. Import batches and topic relationships are stored in PostgreSQL. Apply the additive Topic Library migration before using the database-backed page.

In Script Studio, enter a topic ID to generate a script for a specific topic, or describe the kind of topic you want and let Nemotron Rerank choose from pending topics before the script is generated. Pending topic titles and summaries are sent to NVIDIA for matching. Requests are batched at the API's 512-passage limit. Generated scripts still require manual review before rendering.
