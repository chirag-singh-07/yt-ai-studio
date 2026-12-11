import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import { listMusic } from "@/lib/music";
import { MIN_SHORT_SECONDS, MAX_SHORT_SECONDS } from "@/lib/shorts-editorial";
import { generateVideoMetadata } from "@/lib/video-metadata";
import { DEFAULT_SOUNDTRACK_VOLUME } from "@/remotion/types";

export class RenderRequestError extends Error {
  constructor(message: string, public readonly status: number) {
    super(message);
  }
}

export async function startVideoRender(prisma: PrismaClient, options: {
  scriptId: string;
  backgroundColor?: string;
  backgroundImage?: string;
  templateId?: string;
  presentation?: "typewriter" | "scenes";
  musicTrack?: string | null;
  resume?: boolean;
}) {
  const script = await prisma.contentScript.findUnique({
    where: { id: options.scriptId },
    include: { topic: true, video: { select: { id: true } }, scenes: { orderBy: { position: "asc" } } },
  });
  if (!script) throw new RenderRequestError("Script not found.", 404);
  if (script.status !== "SCRIPT_READY") {
    throw new RenderRequestError("Approve the script before rendering.", 409);
  }
  if (script.estimatedSeconds < MIN_SHORT_SECONDS || script.estimatedSeconds > MAX_SHORT_SECONDS) {
    throw new RenderRequestError(`Script duration must be between ${MIN_SHORT_SECONDS} and ${MAX_SHORT_SECONDS} seconds.`, 422);
  }
  if (script.video && !options.resume) throw new RenderRequestError("This script already has a video.", 409);

  const requestedMusic = typeof options.musicTrack === "string"
    ? (await listMusic()).find(({ name }) => name === options.musicTrack)
    : undefined;
  if (typeof options.musicTrack === "string" && !requestedMusic) {
    throw new RenderRequestError("The selected music track is no longer available.", 422);
  }
  const metadata = script.video ? undefined : await generateVideoMetadata(script);

  const { video, renderJob } = await prisma.$transaction(async (transaction) => {
    const existing = await transaction.video.findUnique({
      where: { scriptId: script.id },
      include: { metadata: true, renderJobs: { orderBy: { createdAt: "desc" }, take: 1 } },
    });
    if (existing) {
      if (!options.resume || !existing.renderJobs[0]) {
        throw new RenderRequestError("This script already has a video.", 409);
      }
      return { video: existing, renderJob: existing.renderJobs[0] };
    }
    const video = await transaction.video.create({
      data: {
        topicId: script.topicId,
        scriptId: script.id,
        templateId: options.templateId,
        status: "RENDERING",
        metadata: metadata ? { create: metadata } : undefined,
      },
      include: { metadata: true },
    });
    const renderJob = await transaction.renderJob.create({
      data: { videoId: video.id, status: "QUEUED" },
    });
    return { video, renderJob };
  });

  const outputDirectory = path.resolve(process.cwd(), process.env.VIDEO_OUTPUT_DIRECTORY ?? "./generated/videos");
  const outputPath = path.join(outputDirectory, `${script.id}.mp4`);
  const propsPath = path.join(outputDirectory, `${renderJob.id}.props.json`);

  if (renderJob.status === "QUEUED") {
    try {
      const music = options.musicTrack === undefined ? (await listMusic())[0] : requestedMusic;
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
      await mkdir(outputDirectory, { recursive: true });
      const tempPath = `${propsPath}.${randomUUID()}.tmp`;
      try {
        await writeFile(tempPath, JSON.stringify({
          scenes,
          durationSeconds: script.estimatedSeconds,
          backgroundColor: /^#[0-9A-F]{6}$/i.test(options.backgroundColor ?? "") ? options.backgroundColor : "#000000",
          backgroundImage: options.backgroundImage,
          primaryColor: "#FFFFFF",
          fontWeight: 800,
          lineSpacing: 1.12,
          presentation: options.presentation ?? "typewriter",
          music: music ? { src: `shorts-soundtrack${music.extension}`, bundled: true, volume: DEFAULT_SOUNDTRACK_VOLUME } : undefined,
        }), "utf8");
        await rename(tempPath, propsPath);
      } finally {
        await rm(tempPath, { force: true });
      }

      await new Promise<void>((resolve, reject) => {
        const worker = spawn(process.execPath, [
          path.join(process.cwd(), "workers", "render-worker.mjs"),
          script.id, propsPath, outputPath, renderJob.id,
          ...(music ? [music.filename] : []),
        ], { cwd: process.cwd(), detached: true, stdio: "ignore", windowsHide: true });
        worker.once("error", reject);
        worker.once("spawn", () => {
          worker.unref();
          resolve();
        });
      });
    } catch (error) {
      if (!options.resume) {
        await prisma.$transaction([
          prisma.renderJob.update({
            where: { id: renderJob.id },
            data: { status: "FAILED", error: "Could not start the render worker.", endedAt: new Date() },
          }),
          prisma.video.update({ where: { id: video.id }, data: { status: "FAILED" } }),
        ]);
      }
      throw error;
    }
  }
  return { video, renderJob, outputPath };
}
