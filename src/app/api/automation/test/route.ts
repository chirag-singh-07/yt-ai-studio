import { getAIProviderConfig } from "@/lib/ai-provider";
import { getPrisma } from "@/lib/prisma";
import { queuePrivateTest } from "@/lib/shorts-automation";
import { getYouTubeConfig } from "@/lib/youtube";

export async function POST() {
  const prisma = getPrisma();
  if (!prisma || !getAIProviderConfig() || !getYouTubeConfig()
    || (process.env.AUTOMATION_WORKER_SECRET?.trim().length ?? 0) < 32) {
    return Response.json({ error: "Configure PostgreSQL, the AI provider, Google OAuth, and the worker first." }, { status: 503 });
  }
  try {
    const result = await queuePrivateTest(prisma);
    if (result.status === "queued") return Response.json({ id: result.id }, { status: 202 });
    const errors = {
      busy: "A production run is already in progress. Wait for it before testing another upload.",
      channel: "Connect your YouTube channel before running a test.",
      review: "Approve the held script in Script Studio, then run the private test again.",
      topics: "Add a pending topic or select an unused topic in the Topic Library before running a test.",
    };
    return Response.json({ error: errors[result.status] }, { status: 409 });
  } catch {
    return Response.json({ error: "Could not queue the private test." }, { status: 503 });
  }
}
