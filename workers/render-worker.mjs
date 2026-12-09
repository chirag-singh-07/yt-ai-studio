import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const [scriptId, propsPath, outputPath, renderJobId] = process.argv.slice(2);

if (!scriptId || !propsPath || !outputPath || !renderJobId) {
  console.error("Usage: render-worker <scriptId> <propsPath> <outputPath> <renderJobId>");
  process.exit(1);
}

const prisma = new PrismaClient();
async function setJobStatus(status, updates = {}) {
  await prisma.renderJob.update({
    where: { id: renderJobId },
    data: { status, ...updates },
  });

  if (status === "COMPLETED" || status === "FAILED") {
    const job = await prisma.renderJob.findUnique({
      where: { id: renderJobId },
    });
    if (job?.videoId) {
      let duration = 40;
      if (status === "COMPLETED") {
        try {
          const props = JSON.parse(await readFile(propsPath, "utf8"));
          duration = Number(props.durationSeconds);
          if (!Number.isFinite(duration) || duration < 30 || duration > 50) duration = 40;
        } catch {
          duration = 40;
        }
      }
      await prisma.video.update({
        where: { id: job.videoId },
        data: {
          status: status === "COMPLETED" ? "GENERATED" : "FAILED",
          filePath: status === "COMPLETED" ? outputPath : undefined,
          duration: status === "COMPLETED" ? duration : undefined,
        },
      });
    }
  }
}

function runRemotion() {
  const entry = path.resolve(process.cwd(), "src/remotion/index.tsx");
  const remotionExecutable = process.platform === "win32"
    ? path.resolve(process.cwd(), "node_modules/.bin/remotion.cmd")
    : path.resolve(process.cwd(), "node_modules/.bin/remotion");

  return new Promise((resolve, reject) => {
    const child = spawn(
      remotionExecutable,
      [
        "render",
        entry,
        "VerticalShort",
        outputPath,
        "--codec",
        "h264",
        `--props=${propsPath}`,
      ],
      {
        cwd: process.cwd(),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk.toString(); });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.slice(-1000) || `Remotion exited with code ${code}`));
    });
  });
}

try {
  await setJobStatus("RUNNING", { startedAt: new Date(), progress: 5 });
  await runRemotion();

  const file = await stat(outputPath);
  if (!file.isFile() || file.size <= 1024) {
    throw new Error("Rendered output is missing or too small.");
  }

  await setJobStatus("COMPLETED", {
    progress: 100,
    outputPath,
    endedAt: new Date(),
  });
  console.log(`Rendered ${outputPath}`);
} catch (error) {
  await setJobStatus("FAILED", {
    progress: 100,
    error: error instanceof Error ? error.message : "Unknown render error",
    endedAt: new Date(),
  });
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
