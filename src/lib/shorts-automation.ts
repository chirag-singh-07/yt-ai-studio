import { randomUUID } from "node:crypto";
import { open } from "node:fs/promises";
import type { AutomationJob, Prisma, PrismaClient } from "@prisma/client";
import { z } from "zod";
import {
  AUTOMATION_QUEUE, getScheduleSlots, getUploadVisibility, PRIVATE_TEST_PREFIX, SCHEDULE_ID, WORKER_HEARTBEAT_KEY,
} from "@/lib/automation-schedule";
import { saveGeneratedScript } from "@/lib/save-generated-script";
import { generateScript } from "@/lib/script-engine";
import { selectNextTopic } from "@/lib/topic-selector";
import { RenderRequestError, startVideoRender } from "@/lib/video-render";
import { generateVideoMetadata, youtubeUploadTemplate } from "@/lib/video-metadata";
import {
  getConnectedChannel, getYouTubeAccessToken, openUploadSession, openYouTubeValue,
  sealYouTubeValue, uploadNextChunk, YouTubeError,
} from "@/lib/youtube";

const payloadSchema = z.object({
  slot: z.string().datetime(),
  channelId: z.string(),
  visibility: z.enum(["private", "unlisted", "public"]),
  topicId: z.string().optional(),
  topicQueuedAt: z.string().datetime().optional(),
  scriptId: z.string().optional(),
  uploadId: z.string().optional(),
  uploadSession: z.string().optional(),
  fileSize: z.number().int().positive().optional(),
});
type Payload = z.infer<typeof payloadSchema>;
type Stage = "TOPIC" | "SCRIPT" | "RENDER" | "UPLOAD";
type Checkpoint = {
  stage?: Stage;
  status?: "QUEUED" | "COMPLETED" | "FAILED" | "CANCELLED";
  progress?: number;
  error?: string | null;
  retryCount?: number;
};
const leaseMs = 5 * 60_000;
const renderLimitMs = 60 * 60_000;
const maximumRetries = 5;
const scriptReviewMessage = "The script flagged claims for manual review. Open Script Studio.";

class StopRun extends Error {}
class LostLease extends Error {}

async function tryLockQueue(transaction: Prisma.TransactionClient) {
  const [lock] = await transaction.$queryRaw<{ locked: boolean }[]>`
    SELECT pg_try_advisory_xact_lock(1520706504) AS locked
  `;
  return lock?.locked === true;
}

function findActiveRun(transaction: Prisma.TransactionClient) {
  return transaction.automationJob.findFirst({
    where: { queue: AUTOMATION_QUEUE, status: { in: ["RUNNING", "QUEUED"] } },
    orderBy: { createdAt: "asc" },
  });
}

async function reserveTestTopic(transaction: Prisma.TransactionClient) {
  const next = await selectNextTopic(transaction);
  if (next) {
    const reserved = await transaction.topic.findUniqueOrThrow({
      where: { id: next.id }, select: { id: true, queuedAt: true },
    });
    if (reserved.queuedAt) return { topicId: reserved.id, topicQueuedAt: reserved.queuedAt.toISOString() };
  }

  // A topic selected in Topic Library is already queued, but may still be unused.
  const unused = { libraryStatus: "QUEUED", scripts: { none: {} }, videos: { none: {} } } as const;
  const selected = await transaction.topic.findFirst({
    where: { ...unused, queuedAt: { not: null } },
    orderBy: [{ queuedAt: "desc" }, { id: "asc" }],
    select: { id: true, queuedAt: true },
  });
  if (!selected) return null;
  const queuedAt = new Date();
  const reserved = await transaction.topic.updateMany({
    where: { id: selected.id, queuedAt: selected.queuedAt, ...unused },
    data: { queuedAt, errorMessage: null },
  });
  return reserved.count === 1 ? { topicId: selected.id, topicQueuedAt: queuedAt.toISOString() } : null;
}

export async function queuePrivateTest(prisma: PrismaClient) {
  return prisma.$transaction(async (transaction) => {
    if (!await tryLockQueue(transaction) || await findActiveRun(transaction)) return { status: "busy" } as const;
    const channel = await getConnectedChannel(transaction);
    if (!channel?.refreshToken) return { status: "channel" } as const;

    const previous = await transaction.automationJob.findFirst({
      where: { queue: AUTOMATION_QUEUE, id: { startsWith: PRIVATE_TEST_PREFIX } },
      orderBy: { createdAt: "desc" },
      select: { id: true, status: true, stage: true, error: true, payload: true },
    });
    if (previous?.status === "FAILED" && previous.stage === "SCRIPT" && previous.error === scriptReviewMessage) {
      const parsed = payloadSchema.safeParse(previous.payload);
      const data = parsed.success ? parsed.data : undefined;
      if (data?.channelId === channel.id && data.visibility === "private" && data.scriptId && !data.uploadId) {
        const script = await transaction.contentScript.findUnique({
          where: { id: data.scriptId },
          select: { status: true, video: { select: { published: { select: { id: true } } } } },
        });
        if (script?.status === "REVIEW") return { status: "review" } as const;
        if (script?.status === "SCRIPT_READY" && !script.video?.published) {
          await transaction.automationJob.update({
            where: { id: previous.id },
            data: { status: "QUEUED", stage: "RENDER", progress: 25, retryCount: 0, error: null, endedAt: null },
          });
          return { status: "queued", id: previous.id } as const;
        }
      }
    }

    const topic = await reserveTestTopic(transaction);
    if (!topic) return { status: "topics" } as const;
    const run = await transaction.automationJob.create({
      data: {
        id: PRIVATE_TEST_PREFIX + randomUUID(),
        queue: AUTOMATION_QUEUE,
        stage: "SCRIPT",
        status: "QUEUED",
        progress: 10,
        payload: { ...topic, slot: new Date().toISOString(), channelId: channel.id, visibility: "private" } satisfies Payload,
      },
      select: { id: true },
    });
    return { status: "queued", id: run.id } as const;
  });
}

async function claimRun(prisma: PrismaClient, now: Date) {
  return prisma.$transaction(async (transaction) => {
    if (!await tryLockQueue(transaction)) return null;
    let run = await findActiveRun(transaction);
    const schedule = await transaction.automationSchedule.findUnique({ where: { id: SCHEDULE_ID } });
    const scheduleEnabled = schedule?.enabled && !schedule.paused && schedule.operatingMode === "AUTOMATIC";
    if (!scheduleEnabled && !run?.id.startsWith(PRIVATE_TEST_PREFIX)) return null;
    const channel = await getConnectedChannel(transaction);
    if (!channel?.refreshToken) return null;

    if (!run) {
      const { latest } = getScheduleSlots(now);
      if (!scheduleEnabled || latest < schedule.updatedAt) return null;
      const slot = latest.toISOString();
      const id = `shorts-${slot}`;
      run = await transaction.automationJob.upsert({
        where: { id },
        update: {},
        create: {
          id,
          queue: AUTOMATION_QUEUE,
          stage: "TOPIC",
          status: "QUEUED",
          payload: { slot, channelId: channel.id, visibility: getUploadVisibility() } satisfies Payload,
        },
      });
    }

    if (run.status === "RUNNING" && run.startedAt && now.getTime() - run.startedAt.getTime() < leaseMs) return null;
    if (run.status !== "RUNNING" && run.status !== "QUEUED") return null;
    const delay = 30_000 * 2 ** Math.max(0, run.retryCount - 1);
    if (run.error && run.retryCount && now.getTime() - run.updatedAt.getTime() < delay) return null;

    return transaction.automationJob.update({
      where: { id: run.id },
      data: { status: "RUNNING", startedAt: now },
    });
  });
}

async function checkpoint(
  prisma: Prisma.TransactionClient,
  run: AutomationJob,
  payload: Payload,
  changes: Checkpoint = {},
) {
  const status = changes.status ?? "QUEUED";
  const updated = await prisma.automationJob.updateMany({
    where: { id: run.id, status: "RUNNING", startedAt: run.startedAt },
    data: {
      ...changes,
      status,
      payload,
      error: changes.error ?? null,
      retryCount: changes.retryCount ?? 0,
      endedAt: status === "QUEUED" ? null : new Date(),
    },
  });
  if (updated.count !== 1) throw new LostLease();
}

async function pickTopic(prisma: PrismaClient, run: AutomationJob, payload: Payload) {
  await prisma.$transaction(async (transaction) => {
    const topic = await selectNextTopic(transaction);
    if (!topic) {
      await checkpoint(transaction, run, payload, { status: "CANCELLED", error: "No eligible topics in the library." });
      return;
    }
    const reserved = await transaction.topic.findUniqueOrThrow({
      where: { id: topic.id }, select: { queuedAt: true },
    });
    if (!reserved.queuedAt) throw new StopRun("The queued topic has no reservation time.");
    await checkpoint(transaction, run, {
      ...payload, topicId: topic.id, topicQueuedAt: reserved.queuedAt.toISOString(),
    }, { stage: "SCRIPT", progress: 10 });
  });
}

async function writeScript(prisma: PrismaClient, run: AutomationJob, payload: Payload) {
  if (!payload.topicId || !payload.topicQueuedAt) throw new StopRun("The scheduled topic is missing.");
  const topic = await prisma.topic.findUnique({ where: { id: payload.topicId } });
  if (topic?.libraryStatus !== "QUEUED" || topic.queuedAt?.toISOString() !== payload.topicQueuedAt) {
    throw new StopRun("The scheduled topic is no longer queued.");
  }
  const script = await generateScript({
    topic: topic.title,
    category: topic.category,
    summary: topic.summary ?? "",
    unattended: true,
    signal: AbortSignal.timeout(90_000),
  });
  const requiresReview = script.uncertainClaims.length > 0;
  await prisma.$transaction(async (transaction) => {
    const reserved = await transaction.topic.updateMany({
      where: { id: topic.id, libraryStatus: "QUEUED", queuedAt: topic.queuedAt },
      data: { errorMessage: null },
    });
    if (reserved.count !== 1) throw new StopRun("The topic changed during script generation.");
    const saved = await saveGeneratedScript(transaction, topic.id, script, requiresReview ? "REVIEW" : "SCRIPT_READY");
    const next = { ...payload, scriptId: saved.id };
    if (requiresReview) {
      await checkpoint(transaction, run, next, {
        status: "FAILED",
        error: scriptReviewMessage,
      });
      return;
    }
    await checkpoint(transaction, run, next, { stage: "RENDER", progress: 25 });
  });
}

async function renderShort(prisma: PrismaClient, run: AutomationJob, payload: Payload) {
  if (!payload.scriptId) throw new StopRun("The scheduled script is missing.");
  const { video, renderJob } = await startVideoRender(prisma, { scriptId: payload.scriptId, resume: true });
  if (renderJob.status === "FAILED" || renderJob.status === "CANCELLED") {
    throw new StopRun("Rendering failed. Check Video Studio for the render job.");
  }
  if (renderJob.status === "COMPLETED") {
    if (!video.filePath) throw new StopRun("The rendered video file is missing.");
    await prisma.$transaction(async (transaction) => {
      const uploadId = `${run.id}-upload`;
      await transaction.uploadJob.upsert({
        where: { id: uploadId },
        create: { id: uploadId, videoId: video.id, status: "QUEUED" },
        update: {},
      });
      await checkpoint(transaction, run, { ...payload, uploadId }, { stage: "UPLOAD", progress: 65 });
    });
    return;
  }
  if (Date.now() - renderJob.createdAt.getTime() > renderLimitMs) {
    const failed = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.renderJob.updateMany({
        where: { id: renderJob.id, status: { in: ["QUEUED", "RUNNING"] } },
        data: { status: "FAILED", endedAt: new Date(), error: "The render exceeded its time limit." },
      });
      if (updated.count === 1) {
        await transaction.video.update({ where: { id: video.id }, data: { status: "FAILED" } });
      }
      return updated.count === 1;
    });
    if (failed) throw new StopRun("The render exceeded its time limit.");
  }
  await checkpoint(prisma, run, payload, { progress: 25 + Math.floor(renderJob.progress * 0.4) });
}

async function uploadShort(prisma: PrismaClient, run: AutomationJob, payload: Payload) {
  if (!payload.uploadId) throw new StopRun("The upload job is missing.");
  const upload = await prisma.uploadJob.findUnique({
    where: { id: payload.uploadId },
    include: { video: { include: {
      metadata: true,
      script: { include: { scenes: { orderBy: { position: "asc" } } } },
      topic: { select: { title: true, category: true } },
    } } },
  });
  if (!upload?.video.filePath) throw new StopRun("The rendered video file is missing.");
  const channel = await getConnectedChannel(prisma);
  if (!channel || channel.id !== payload.channelId) throw new StopRun("The connected YouTube channel changed.");

  const file = await open(upload.video.filePath, "r").catch(() => {
    throw new StopRun("The worker could not open the rendered MP4.");
  });
  try {
    const stats = await file.stat();
    const { size } = stats;
    if (!stats.isFile() || size < 1024 || (payload.fileSize !== undefined && payload.fileSize !== size)) {
      throw new StopRun("The MP4 is empty or changed after the upload began.");
    }
    const token = await getYouTubeAccessToken(prisma, channel);
    if (!payload.uploadSession) {
      const { tags, categoryId } = upload.video.metadata
        ?? await generateVideoMetadata({ ...upload.video.script, topic: upload.video.topic });
      const { title, description } = await prisma.videoMetadata.upsert({
        where: { videoId: upload.videoId },
        create: { videoId: upload.videoId, ...youtubeUploadTemplate, tags, categoryId },
        update: youtubeUploadTemplate,
      });
      const url = await openUploadSession(token, size, { title, description, tags, categoryId }, payload.visibility);
      await prisma.$transaction(async (transaction) => {
        await transaction.uploadJob.update({
          where: { id: upload.id },
          data: { status: "RUNNING", startedAt: upload.startedAt ?? new Date(), error: null },
        });
        // Persist the URI before sending any bytes so a restarted worker resumes this upload.
        await checkpoint(transaction, run, {
          ...payload, uploadSession: sealYouTubeValue(url), fileSize: size,
        });
      });
      return;
    }

    const result = await uploadNextChunk(openYouTubeValue(payload.uploadSession), token, size, async (offset, length) => {
      const data = new Uint8Array(length);
      const { bytesRead } = await file.read(data, 0, length, offset);
      if (bytesRead !== length) throw new StopRun("The MP4 changed during upload.");
      return data;
    });

    await prisma.$transaction(async (transaction) => {
      if ("bytes" in result) {
        const progress = Math.min(99, Math.floor(result.bytes * 100 / size));
        await transaction.uploadJob.update({
          where: { id: upload.id }, data: { status: "RUNNING", progress, error: null },
        });
        await checkpoint(transaction, run, payload, { progress: 65 + Math.floor(progress * 0.35) });
        return;
      }

      const youtubeId = result.video.id;
      const visibility = result.video.status?.privacyStatus ?? payload.visibility;
      const publication = { channelId: channel.id, youtubeId, youtubeUrl: `https://www.youtube.com/watch?v=${youtubeId}`, visibility };
      await transaction.publishedVideo.upsert({
        where: { videoId: upload.videoId },
        create: { videoId: upload.videoId, ...publication },
        update: publication,
      });
      await transaction.uploadJob.update({
        where: { id: upload.id },
        data: { status: "COMPLETED", youtubeId, progress: 100, endedAt: new Date(), error: null },
      });
      await transaction.video.update({ where: { id: upload.videoId }, data: { status: "UPLOADED" } });
      await transaction.topic.update({
        where: { id: upload.video.topicId },
        data: { status: "UPLOADED", libraryStatus: "UPLOADED", usedAt: new Date(), allowRegeneration: false, errorMessage: null },
      });
      const finished = { ...payload };
      delete finished.uploadSession;
      await checkpoint(transaction, run, finished, { status: "COMPLETED", progress: 100 });
    });
  } finally {
    await file.close();
  }
}

async function recordFailure(prisma: PrismaClient, run: AutomationJob, payload: Payload, problem: unknown) {
  const known = problem instanceof StopRun || problem instanceof YouTubeError || problem instanceof RenderRequestError;
  const retryable = problem instanceof YouTubeError ? problem.retryable : !known;
  const databaseCode = problem && typeof problem === "object" && "code" in problem
    && typeof problem.code === "string" && /^P\d{4}$/.test(problem.code) ? problem.code : null;
  const upstreamStatus = problem instanceof Error ? problem.message.match(/^AI provider returned (\d{3}):/)?.[1] : null;
  const timedOut = problem instanceof Error && problem.name === "TimeoutError";
  const message = known ? problem.message
    : databaseCode ? `The database rejected the scheduled step (${databaseCode}).`
    : upstreamStatus ? `The AI provider returned HTTP ${upstreamStatus}.`
    : timedOut && run.stage === "SCRIPT" ? "The AI provider timed out during script generation."
    : `${run.stage === "SCRIPT" ? "Script generation" : "The scheduled step"} failed. Check service configuration and try again.`;
  const retryCount = run.retryCount + 1;
  const retry = retryable && retryCount <= maximumRetries;
  await prisma.$transaction(async (transaction) => {
    if (payload.uploadId) {
      await transaction.uploadJob.updateMany({
        where: { id: payload.uploadId, status: { not: "COMPLETED" } },
        data: { status: retry ? "QUEUED" : "FAILED", error: message, retryCount, endedAt: retry ? null : new Date() },
      });
    } else if (!retry && run.stage === "SCRIPT" && payload.topicId && payload.topicQueuedAt) {
      await transaction.topic.updateMany({
        where: { id: payload.topicId, libraryStatus: "QUEUED", queuedAt: new Date(payload.topicQueuedAt) },
        data: { status: "FAILED", libraryStatus: "FAILED", errorMessage: message },
      });
    }
    await checkpoint(transaction, run, payload, { status: retry ? "QUEUED" : "FAILED", retryCount, error: message });
  });
}

export async function runAutomationTick(prisma: PrismaClient, now = new Date()) {
  await prisma.applicationSettings.upsert({
    where: { key: WORKER_HEARTBEAT_KEY },
    create: { key: WORKER_HEARTBEAT_KEY, value: now.toISOString() },
    update: { value: now.toISOString() },
  });
  const run = await claimRun(prisma, now);
  if (!run) return "idle";
  const parsed = payloadSchema.safeParse(run.payload);
  if (!parsed.success) {
    await prisma.automationJob.updateMany({
      where: { id: run.id, status: "RUNNING", startedAt: run.startedAt },
      data: { status: "FAILED", endedAt: new Date(), error: "The scheduled run has invalid saved data." },
    });
    return "processed";
  }

  const payload = parsed.data;
  try {
    const channel = await getConnectedChannel(prisma);
    if (channel?.id !== payload.channelId) throw new StopRun("The connected YouTube channel changed.");
    switch (run.stage) {
      case "TOPIC": await pickTopic(prisma, run, payload); break;
      case "SCRIPT": await writeScript(prisma, run, payload); break;
      case "RENDER": await renderShort(prisma, run, payload); break;
      case "UPLOAD": await uploadShort(prisma, run, payload); break;
      default: throw new StopRun("The scheduled run has an unknown stage.");
    }
  } catch (error) {
    if (error instanceof LostLease) return "idle";
    await recordFailure(prisma, run, payload, error);
  }
  return "processed";
}
