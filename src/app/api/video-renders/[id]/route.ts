import { getPrisma } from "@/lib/prisma";
import fs from "fs";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  const { id } = await context.params;
  try {
    const renderJob = await prisma.renderJob.findUnique({
      where: { id },
      include: { video: true },
    });
    if (!renderJob) return Response.json({ error: "Render job not found." }, { status: 404 });

    const job = renderJob as {
      status: string;
      progress: number;
      outputPath: string | null;
      error: string | null;
      retryCount: number;
      startedAt: Date | null;
      endedAt: Date | null;
    };

    let outputVerified = false;
    if (job.outputPath) {
      try {
        const file = await fs.promises.stat(job.outputPath);
        outputVerified = file.isFile() && file.size > 1024;
      } catch {
        outputVerified = false;
      }
    }

    return Response.json({ ...job, outputVerified });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not read render status." },
      { status: 503 },
    );
  }
}
