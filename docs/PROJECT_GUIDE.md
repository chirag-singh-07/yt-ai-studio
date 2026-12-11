# Project guide for AI coders

Shorts Studio is a private, single-admin workspace for producing YouTube Shorts from a supplied topic library. The manual flow ends with a rendered MP4. An enabled automation worker can select, generate, render, and upload a Short from each 12-hour slot.

## Working production flow

| Stage | Entry points | Behavior |
| --- | --- | --- |
| Sign in | `/login`, `src/app/api/auth/`, `src/lib/admin-auth.ts`, `src/proxy.ts` | The configured admin signs in with an email and password. The proxy protects studio pages and APIs with a signed, HTTP-only session cookie. |
| Stock the library | `/topic-library`, `/api/topics`, `/api/topics/import/preview`, `/api/topics/import`, `src/lib/topic-import.ts` | Add topics manually or preview and confirm a CSV, XLSX, TXT, or JSON import. Imports are limited to 1,000 rows and 5 MB. A normalized fingerprint and a database uniqueness constraint protect against duplicates. |
| Select a topic and generate | `/script-studio`, `POST /api/scripts`, `src/lib/topic-selector.ts`, `src/lib/topic-reranker.ts`, `src/lib/script-engine.ts` | Supply a topic ID or a search description. A description reranks eligible pending topics with NVIDIA Nemotron Rerank. The text model writes original on-screen captions in the selected style, with 15–25 second quote drafts and 30–50 second general scripts. |
| Review the script | `PUT /api/scripts/[id]`, `POST /api/scripts/validate`, `POST /api/scripts/[id]/approve` | Generation and editing leave scripts in `REVIEW`. Approval moves a script to `SCRIPT_READY`. Check facts during review because automated fact-checking was removed. |
| Preview and render | `/video-studio`, `POST /api/video-renders`, `GET /api/video-renders/[id]`, `src/remotion/`, `workers/render-worker.mjs` | Preview the vertical composition, then request a render for an approved script. The route writes Remotion props, creates video and job records, and spawns a detached Node worker. The worker renders H.264 MP4, verifies the output, and updates the job and video. The default output folder is `generated/videos` on the rendering host. |
| Connect a channel | `POST /api/youtube/connect`, `GET /api/youtube/callback`, `src/lib/youtube.ts` | The admin authorizes Google using a short-lived OAuth state cookie and a PKCE challenge. The callback resolves the selected YouTube channel and stores encrypted credentials server-side. |
| Run the schedule | `PATCH /api/automation/schedule`, `POST /api/automation/tick`, `workers/automation-worker.mjs`, `src/lib/shorts-automation.ts` | A supervised worker sends authenticated ticks. The application records the latest eligible slot and advances one production step at a time. PostgreSQL controls claims and persists work across restarts. |
| Monitor production | `/`, `GET /api/dashboard`, `src/app/dashboard-publishing.tsx` | The dashboard shows production counts, the scheduler heartbeat, the latest run, and upload history. Upload progress reports confirmed bytes and links to YouTube once an ID has been recorded. |
| Diagnose providers | `/ai-providers`, `/api/ai-providers/`, `src/lib/ai-provider.ts` | Inspect configuration and run explicit provider tests. Text generation and reranking use the same server-side `AI_API_KEY` and separate model settings. |

## Data and UI conventions

- Treat `prisma/schema.prisma` as the model reference. `Topic.libraryStatus`, `ContentScript.status`, `Video.status`, and `RenderJob.status` describe different records. Update each lifecycle deliberately and follow existing route behavior.
- A topic is eligible for selection when its library status is `PENDING` and it has no generated work, or when it is pending and regeneration is explicitly allowed. Keep the selection safeguards when adding automated callers.
- Rendering requires a `SCRIPT_READY` script and a 15–50 second duration. `Video.scriptId` is unique. A successful render marks the video `GENERATED`. The published count comes from the `PublishedVideo` relationship.
- The `VerticalShort` composition renders at 1080 × 1920 and 30 fps. The default format reveals centered italic captions cumulatively. Video Studio can also use separate scene animations. Both the browser preview and MP4 can use a soundtrack from the configured music directory.
- `src/lib/video-metadata.ts` defines the shared upload title, description, and hashtags. It generates YouTube tags per script and saves the result in `VideoMetadata` when rendering creates a video. The uploader applies the template before starting a new YouTube upload session and retains each video's tags. Resumable uploads retain the metadata submitted when their session started.
- The App Router lives under `src/app`. Use the shared shell and monochrome tokens in `globals.css`, and reuse `lucide-react` for icons. Preserve meaningful loading, empty, failed, and unavailable states.
- Keep credentials server-side. Use `.env.example` for the configuration shape. BullMQ and Redis are present as groundwork, while the render route launches a local child process.
- Legacy research models exist to preserve historical rows. Current topic selection uses the supplied library and performs relevance ranking.

## Local verification

1. Follow the [README setup](../README.md#setup). The PostgreSQL database needs the project schema, including the additive Topic Library migration. Use development data for write-path checks.
2. Run `npm run lint` and `npx tsc --noEmit`. Use `npm run build` for production compilation and `npm run dev` for browser checks.
3. Sign in, open each studio page, and check the dashboard with live data when a development database is available. Confirm the mobile navigation, empty states, and database-error state.
4. With provider credentials and Remotion available, use a development topic to generate and approve a script. Queue a render, poll its job, and inspect the completed MP4 on the worker host.

## 12-hour publishing

- The schedule is off until the admin enables it. A new enablement starts at the next 08:00 or 20:00 slot in Asia/Kolkata. After an outage, the worker processes an unfinished run first, then considers the latest eligible slot. It skips older missed slots.
- **Run private test** queues one run through the same pipeline while leaving the 12-hour schedule settings in place. The worker processes that test even when the schedule is off. Its visibility is always private.
- `AutomationJob` has one deterministic ID per slot. The worker reserves an eligible topic in priority and library order. It writes generated scripts with zero flagged claims as `SCRIPT_READY`. Scripts with flagged claims stay in `REVIEW` and need manual action. An empty topic library skips the slot.
- The worker reuses the local renderer before opening a resumable YouTube upload. The session URI is encrypted and saved before sending bytes. On retry, the worker asks Google for the acknowledged offset and resumes that session. When a session has expired, check YouTube Studio before re-uploading.
- A successful upload records its ID in `UploadJob` and its ID and visibility in `PublishedVideo`. The video and topic move to `UPLOADED` when YouTube accepts the file. YouTube handles additional processing.
- The selected channel is pinned per run. Switching channels pauses the schedule and old runs cannot continue on the new channel. Keep `SESSION_SECRET` stable. Rotating it requires reconnecting YouTube and may make an interrupted upload session unreadable.

Follow the [YouTube setup in the README](../README.md#connect-youtube-and-enable-automation). Validate with a private upload on a test channel and check the video ID and visibility in YouTube Studio. Verify that pausing stops new steps and that restarting the worker during an upload advances the same job.

Use topic relevance, a strong opening hook, accurate claims, readable captions, a clear payoff, and review of the rendered video as quality checks. After analytics ingestion exists, use retention and engagement to evaluate what works. Virality is an outcome to measure and improve over time.
