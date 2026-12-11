import { getAIProviderConfig } from "@/lib/ai-provider";
import { SCHEDULE_ID, SCHEDULE_TIMES } from "@/lib/automation-schedule";
import { getPrisma } from "@/lib/prisma";
import { getConnectedChannel, getYouTubeConfig } from "@/lib/youtube";

export async function PATCH(request: Request) {
  const body: { enabled?: unknown } | null = await request.json().catch(() => null);
  if (typeof body?.enabled !== "boolean") {
    return Response.json({ error: "Provide an enabled value." }, { status: 400 });
  }
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  const { enabled } = body;
  try {
    const schedule = await prisma.$transaction(async (transaction) => {
      if (enabled) {
        const channel = await getConnectedChannel(transaction);
        if (!channel?.refreshToken || !getYouTubeConfig()) return null;
        if (!getAIProviderConfig() || (process.env.AUTOMATION_WORKER_SECRET?.trim().length ?? 0) < 32) return null;
      }
      const current = await transaction.automationSchedule.findUnique({ where: { id: SCHEDULE_ID } });
      if (current && (current.enabled && !current.paused && current.operatingMode === "AUTOMATIC") === enabled) {
        return current;
      }
      return transaction.automationSchedule.upsert({
        where: { id: SCHEDULE_ID },
        create: { id: SCHEDULE_ID, ...SCHEDULE_TIMES, enabled, paused: !enabled, operatingMode: "AUTOMATIC" },
        update: { enabled: enabled || current?.enabled, paused: !enabled, operatingMode: "AUTOMATIC" },
      });
    });
    if (!schedule) {
      return Response.json({ error: "Connect YouTube and configure the AI provider and worker before enabling automation." }, { status: 409 });
    }
    return Response.json({ enabled: schedule.enabled && !schedule.paused });
  } catch {
    return Response.json({ error: "Could not save the publishing schedule." }, { status: 503 });
  }
}
