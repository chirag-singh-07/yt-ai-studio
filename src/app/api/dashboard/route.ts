import { getPrisma } from "@/lib/prisma";
import { getAIProviderConfig } from "@/lib/ai-provider";
import {
  AUTOMATION_QUEUE, getScheduleSlots, getUploadVisibility, PRIVATE_TEST_PREFIX, SCHEDULE_ID, SCHEDULE_TIMES,
  WORKER_HEARTBEAT_KEY, workerIsOnline,
} from "@/lib/automation-schedule";
import { getConnectedChannel, getYouTubeConfig } from "@/lib/youtube";

export async function GET() {
  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  try {
    const [
      totalTopics,
      pendingTopics,
      scriptsForReview,
      totalVideos,
      renderingVideos,
      publishedVideos,
      failedJobs,
      scripts,
      videos,
      schedule,
      channel,
      heartbeat,
      latestRun,
      uploads,
    ] = await Promise.all([
      prisma.topic.count(),
      prisma.topic.count({
        where: {
          libraryStatus: "PENDING",
          OR: [
            { allowRegeneration: true },
            { scripts: { none: {} }, videos: { none: {} } },
          ],
        },
      }),
      prisma.contentScript.count({ where: { status: "REVIEW" } }),
      prisma.video.count(),
      prisma.video.count({ where: { status: "RENDERING" } }),
      prisma.video.count({ where: { published: { isNot: null } } }),
      prisma.renderJob.count({ where: { status: "FAILED" } }),
      prisma.contentScript.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          status: true,
          createdAt: true,
          topic: { select: { title: true } },
        },
      }),
      prisma.video.findMany({
        orderBy: { createdAt: "desc" },
        take: 5,
        select: {
          id: true,
          status: true,
          createdAt: true,
          topic: { select: { title: true } },
        },
      }),
      prisma.automationSchedule.findUnique({ where: { id: SCHEDULE_ID } }),
      getConnectedChannel(prisma),
      prisma.applicationSettings.findUnique({
        where: { key: WORKER_HEARTBEAT_KEY }, select: { updatedAt: true },
      }),
      prisma.automationJob.findFirst({
        where: { queue: AUTOMATION_QUEUE },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, stage: true, progress: true, error: true },
      }),
      prisma.uploadJob.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
        select: {
          id: true, status: true, progress: true, error: true, youtubeId: true, createdAt: true, endedAt: true,
          video: {
            select: {
              topic: { select: { title: true } },
              metadata: { select: { title: true, description: true, hashtags: true, tags: true } },
              published: { select: { visibility: true } },
            },
          },
        },
      }),
    ]);

    const recentActivity = [
      ...scripts.map((script) => ({
        id: `script-${script.id}`,
        title: script.topic.title,
        type: "script" as const,
        status: script.status,
        createdAt: script.createdAt,
      })),
      ...videos.map((video) => ({
        id: `video-${video.id}`,
        title: video.topic.title,
        type: "video" as const,
        status: video.status,
        createdAt: video.createdAt,
      })),
    ]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, 6);

    const enabled = Boolean(schedule?.enabled && !schedule.paused && schedule.operatingMode === "AUTOMATIC");
    const canConnect = Boolean(getYouTubeConfig());
    return Response.json({
      stats: {
        totalTopics,
        pendingTopics,
        scriptsForReview,
        totalVideos,
        renderingVideos,
        publishedVideos,
        failedJobs,
      },
      recentActivity,
      publishing: {
        ...SCHEDULE_TIMES,
        enabled,
        paused: Boolean(schedule?.enabled && schedule.paused),
        canConnect,
        canEnable: Boolean(canConnect && channel?.refreshToken && getAIProviderConfig()
          && (process.env.AUTOMATION_WORKER_SECRET?.trim().length ?? 0) >= 32),
        workerOnline: workerIsOnline(heartbeat?.updatedAt),
        nextSlot: enabled ? getScheduleSlots(new Date()).next.toISOString() : null,
        visibility: getUploadVisibility(),
        channel: channel?.refreshToken ? { name: channel.name } : null,
        latestRun: latestRun && { ...latestRun, privateTest: latestRun.id.startsWith(PRIVATE_TEST_PREFIX) },
        uploads: uploads.map(({ video, ...upload }) => ({
          ...upload, title: video.metadata?.title ?? video.topic.title,
          visibility: video.published?.visibility ?? null, metadata: video.metadata,
        })),
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Dashboard data could not be loaded.", error);
    return Response.json(
      { error: "Dashboard data could not be loaded." },
      { status: 503 },
    );
  }
}
