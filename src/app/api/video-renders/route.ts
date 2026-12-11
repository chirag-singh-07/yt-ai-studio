import { getPrisma } from "@/lib/prisma";
import { RenderRequestError, startVideoRender } from "@/lib/video-render";

export async function POST(request: Request) {
  const body: {
    scriptId?: string;
    backgroundColor?: string;
    backgroundImage?: string;
    templateId?: string;
    presentation?: "typewriter" | "scenes";
    musicTrack?: string | null;
  } | null = await request.json().catch(() => null);
  if (!body || typeof body.scriptId !== "string" || !body.scriptId) {
    return Response.json({ error: "scriptId is required." }, { status: 400 });
  }
  if ((body.presentation !== undefined && body.presentation !== "typewriter" && body.presentation !== "scenes")
    || (body.musicTrack !== undefined && body.musicTrack !== null && typeof body.musicTrack !== "string")) {
    return Response.json({ error: "Choose a valid caption style and soundtrack." }, { status: 400 });
  }
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  try {
    const { video, renderJob, outputPath } = await startVideoRender(prisma, {
      scriptId: body.scriptId, backgroundColor: body.backgroundColor, backgroundImage: body.backgroundImage,
      templateId: body.templateId, presentation: body.presentation, musicTrack: body.musicTrack,
    });
    return Response.json({
      renderJobId: renderJob.id,
      videoId: video.id,
      status: renderJob.status,
      outputPath,
      metadata: video.metadata,
      note: "The worker is detached from this request. Poll the render status endpoint.",
    }, { status: 202 });
  } catch (error) {
    if (error instanceof RenderRequestError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "Could not start video rendering." }, { status: 503 });
  }
}
