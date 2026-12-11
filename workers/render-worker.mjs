import { spawn } from "node:child_process";
import { copyFile, cp, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

const [scriptId, propsPath, outputPath, renderJobId, musicPath] = process.argv.slice(2);
if (!scriptId || !propsPath || !outputPath || !renderJobId) {
  console.error("Usage: render-worker <scriptId> <propsPath> <outputPath> <renderJobId>");
  process.exit(1);
}

const prisma = new PrismaClient();

async function completeJob(status, updates, videoUpdates) {
  await prisma.$transaction(async (transaction) => {
    const result = await transaction.renderJob.updateMany({
      where: { id: renderJobId, status: "RUNNING" },
      data: { status, progress: 100, endedAt: new Date(), ...updates },
    });
    if (result.count !== 1) return;
    const job = await transaction.renderJob.findUnique({ where: { id: renderJobId } });
    if (job?.videoId) {
      await transaction.video.update({ where: { id: job.videoId }, data: videoUpdates });
    }
  });
}

async function runRemotion(publicDirectory) {
  const entry = path.resolve(process.cwd(), "src/remotion/index.tsx");
  const packageDirectory = path.resolve(process.cwd(), "node_modules/@remotion/cli");
  const manifest = JSON.parse(await readFile(path.join(packageDirectory, "package.json"), "utf8"));
  const cli = path.join(packageDirectory, typeof manifest.bin === "string" ? manifest.bin : manifest.bin.remotion);
  const chromeExecutable = process.env.REMOTION_CHROME_EXECUTABLE?.trim();
  const chromeOptions = chromeExecutable
    ? ["--chrome-mode", "chrome-for-testing", "--browser-executable", chromeExecutable]
    : [];
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [
      cli, "render", entry, "VerticalShort", outputPath, "--codec", "h264", `--props=${propsPath}`,
      ...chromeOptions,
      ...(publicDirectory ? ["--public-dir", publicDirectory] : []),
    ], {
      cwd: process.cwd(),
      stdio: ["ignore", "ignore", "pipe"],
      windowsHide: true,
      timeout: 50 * 60_000,
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk.toString()).slice(-1000); });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolve() : reject(new Error(stderr || `Remotion exited with code ${code}.`)));
  });
}

try {
  const claimed = await prisma.renderJob.updateMany({
    where: { id: renderJobId, status: "QUEUED" },
    data: { status: "RUNNING", startedAt: new Date(), progress: 5 },
  });
  if (claimed.count === 1) {
    let publicDirectory;
    try {
      const props = JSON.parse(await readFile(propsPath, "utf8"));
      if (musicPath && props.music?.bundled) {
        publicDirectory = await mkdtemp(path.join(tmpdir(), "yt-shorts-render-"));
        await cp(path.resolve(process.cwd(), "public"), publicDirectory, { recursive: true }).catch((error) => {
          if (error.code !== "ENOENT") throw error;
        });
        const asset = `shorts-soundtrack${path.extname(musicPath).toLowerCase()}`;
        if (props.music.src !== asset) throw new Error("The selected soundtrack does not match the render props.");
        await copyFile(musicPath, path.join(publicDirectory, asset));
      }
      await runRemotion(publicDirectory);
      const file = await stat(outputPath);
      if (!file.isFile() || file.size <= 1024) throw new Error("Rendered output is missing or too small.");
      await completeJob("COMPLETED", { outputPath }, {
        status: "GENERATED",
        filePath: outputPath,
        duration: Number(props.durationSeconds),
      });
      console.log(`Rendered ${outputPath}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown render error.";
      await completeJob("FAILED", { error: message }, { status: "FAILED" });
      console.error(message);
      process.exitCode = 1;
    } finally {
      if (publicDirectory) await rm(publicDirectory, { recursive: true, force: true });
    }
  }
} finally {
  await prisma.$disconnect();
}
