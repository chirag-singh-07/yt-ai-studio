# AI Shorts Automation Studio

Shorts Studio turns topics from a supplied library into locally rendered Shorts and can upload them to a connected YouTube channel every 12-hour slot.

## Current foundation

- Next.js App Router dashboard with a monochrome design.
- PostgreSQL/Prisma data layer.
- NVIDIA Nemotron Lightning script generation and Nemotron Rerank topic selection. Both reuse `AI_API_KEY`.
- Script Studio with 15–25 second quote drafts, 30–50 second general scripts, and a manual approval workflow.
- Local Remotion video composition and detached render worker.
- Topic Library with manual topic entry and CSV, XLSX, TXT, and JSON import previews.

## Removed in Phase 1

- Gemini API and Google Search integration.
- Automated web-based topic discovery and fact-checking.
- Research API routes, service code, provider status, and environment settings.

The old research tables remain represented in Prisma solely to avoid dropping historical rows. No active API, worker, dashboard, or script-generation path reads or writes those tables.

## Setup

Use Node.js 22 or later for the automation worker.

1. Copy `.env.example` to `.env`.
2. Set PostgreSQL, admin, and NVIDIA provider credentials. `AI_MODEL` generates scripts. `AI_RERANK_MODEL` finds matching pending topics in the manual workflow. Both use the same `AI_API_KEY`.
3. Run `npm install`.
4. Run `npm run prisma:generate`.
5. For a newly created, empty development database, run `npx prisma db push`. For an existing deployment, use its migration process.
6. Run `npm run dev`.

The admin sign-in screen uses `APP_ADMIN_EMAIL`, `APP_ADMIN_PASSWORD`, and `SESSION_SECRET` from `.env`. Sign-in creates an HTTP-only session cookie that expires after eight hours.

## VPS deployment

Use [the VPS setup guide](docs/VPS_SETUP.md) for a Docker-free deployment with systemd, Nginx, HTTPS, and a configurable loopback port. Once the server is set up, `bash deploy.sh` builds and deploys the latest GitHub commit on `main`.

## Topic Library

Open `/topic-library` to add or edit topics, search and filter the library, or preview a topic-list file before importing it. Imports are limited to 1,000 rows and 5 MB; repeated topics are normalized and skipped. Import batches and topic relationships are stored in PostgreSQL. Apply the additive Topic Library migration before using the database-backed page.

In Script Studio, enter a topic ID to generate a script for a specific topic, or describe the kind of topic you want and let Nemotron Rerank choose from pending topics before the script is generated. Pending topic titles and summaries are sent to NVIDIA for matching. Requests are batched at the API's 512-passage limit. Scripts generated through Script Studio require approval before rendering.

## Quote Shorts, music, and upload metadata

Choose **Motivation**, **Love**, **Success**, **Hard work**, **Discipline**, or **Mindset** in Script Studio. The automatic style matches topics using their categories and titles. The quote styles generate original captions that read as one short paragraph.

Video Studio defaults to white italic typewriter text and black. Use **Individual scenes** to preview the scene animations. Add an MP3 or other supported audio file to `assets/music`, or set `MUSIC_DIRECTORY`. The first track is the default for new and scheduled renders. In Video Studio, you can pick a different track or choose **No music**. The MP4 includes the soundtrack.

New uploads use the shared title, description, and hashtags defined in `src/lib/video-metadata.ts`. YouTube tags are generated from each video's script. Video Studio shows the saved metadata, and the uploader applies the current template when starting a new YouTube upload.

## Connect YouTube and enable automation

1. Enable YouTube Data API v3 in Google Cloud. Create a **Web application** OAuth client and add `http://localhost:3000/api/youtube/callback` as an authorized redirect URI for local development. For deployment, add the matching HTTPS callback on your studio domain. If your Google OAuth app is in Testing, add your Google account as a test user. [Google's Web Server OAuth guide](https://developers.google.com/identity/protocols/oauth2/web-server)
2. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` on the server. Set the same random `AUTOMATION_WORKER_SECRET` for the app and worker. Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Set `AUTOMATION_APP_URL` to the studio server origin if it differs from `http://localhost:3000`.
3. Start the Next.js app and keep `npm run automation:worker` running as a supervised process. The render worker runs on the Next.js host, which needs Remotion's browser dependencies, a writable video output directory, and persistent local storage. Set the database and AI provider settings before enabling automation.
4. Sign in at the same origin as your Google redirect. On the dashboard choose **Connect YouTube**, grant the requested permissions for your channel, and select **Enable automation**. Uploads are private by default. Set `YOUTUBE_UPLOAD_VISIBILITY` to `unlisted` or `public` only when you want that visibility for new runs.
5. The production slots are **08:00 and 20:00 Asia/Kolkata**. Each slot needs an eligible topic. The dashboard shows the worker status, the latest run, and YouTube upload progress. Use **Pause automation** to stop subsequent steps. A request already in flight may finish.

If Remotion’s bundled browser times out, set `REMOTION_CHROME_EXECUTABLE` to the full path of an installed Chrome on the rendering host, then restart Next.js. [Remotion browser executable settings](https://www.remotion.dev/docs/options/browser-executable)

To verify the connection right away, keep the worker online, add an eligible topic, and choose **Run private test** on the dashboard. That run always uploads privately and uses the same production stages as a scheduled run. If it stops for script review, approve the reviewed draft in Script Studio, then choose **Run private test** again to resume it. Progress and the upload link appear under **Publishing schedule** and **YouTube uploads**. The 12-hour schedule can be enabled separately.

The worker starts production at each scheduled slot and uploads after the render completes. A script that flags uncertain claims stays in Script Studio for review and ends its automatic run. Inspect the first completed upload in YouTube Studio. [YouTube resumable upload guide](https://developers.google.com/youtube/data/guides/using_resumable_upload_protocol)

See the [project guide](docs/PROJECT_GUIDE.md) for the code map, job states, and verification steps.
