import { getPrisma } from "@/lib/prisma";
import { spawn } from "node:child_process";
import fs from "fs";
import path from "node:path";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: { scriptId?: string; backgroundColor?: string; backgroundImage?: string; templateId?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  if (!body.scriptId) {
    return Response.json({ error: "scriptId is required." }, { status: 400 });
  }

  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  try {
    const script = await prisma.contentScript.findUnique({
      where: { id: body.scriptId },
      include: { topic: true, scenes: { orderBy: { position: "asc" } } },
    }) as {
      id: string;
      topicId: string;
      estimatedSeconds: number;
      status: string;
      scenes: Array<{
        text: string;
        startTime: number;
        endTime: number;
        animation: string;
        config: unknown;
      }>;
    } | null;

    if (!script) return Response.json({ error: "Script not found." }, { status: 404 });
    if (script.status !== "SCRIPT_READY") {
      return Response.json(
        { error: "Approve the script manually before rendering the video." },
        { status: 409 },
      );
    }
    if (script.estimatedSeconds < 30 || script.estimatedSeconds > 50) {
      return Response.json({ error: "Script duration must be between 30 and 50 seconds." }, { status: 422 });
    }

    const outputDirectory = path.resolve(process.cwd(), process.env.VIDEO_OUTPUT_DIRECTORY ?? "./generated/videos");
    await fs.promises.mkdir(outputDirectory, { recursive: true });
    const outputPath = path.join(outputDirectory, `${script.id}.mp4`);
    const propsPath = path.join(outputDirectory, `${script.id}.props.json`);

    const scenes = script.scenes.map((scene) => {
      const config = scene.config as { emphasizedWords?: string[] } | null;
      return {
        text: scene.text,
        startTime: scene.startTime,
        endTime: scene.endTime,
        animation: scene.animation,
        emphasizedWords: config?.emphasizedWords ?? [],
      };
    });

    await fs.promises.writeFile(propsPath, JSON.stringify({
      scenes,
      durationSeconds: script.estimatedSeconds,
      backgroundColor: /^#[0-9A-F]{6}$/i.test(body.backgroundColor ?? "") ? body.backgroundColor : "#000000",
      backgroundImage: body.backgroundImage,
      primaryColor: "#FFFFFF",
      fontWeight: 800,
      lineSpacing: 1.12,
    }), "utf8");

    const video = await prisma.video.create({
      data: {
        topicId: script.topicId,
        scriptId: script.id,
        templateId: body.templateId,
        status: "RENDERING",
      },
    }) as { id: string };

    const renderJob = await prisma.renderJob.create({
      data: {
        videoId: video.id,
        status: "QUEUED",
        progress: 0,
      },
    }) as { id: string };

    const worker = spawn(
      process.execPath,
      [
        path.join(process.cwd(), "workers", "render-worker.mjs"),
        script.id,
        propsPath,
        outputPath,
        renderJob.id,
      ],
      {
        cwd: process.cwd(),
        detached: true,
        stdio: "ignore",
        windowsHide: true,
      },
    );
    worker.unref();

    return Response.json({
      renderJobId: renderJob.id,
      videoId: video.id,
      status: "QUEUED",
      outputPath,
      note: "The worker is detached from this request. Poll the render status endpoint.",
    }, { status: 202 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not start video rendering." },
      { status: 503 },
    );
  }
}
