import { createHash, timingSafeEqual } from "node:crypto";
import { getPrisma } from "@/lib/prisma";
import { runAutomationTick } from "@/lib/shorts-automation";

export async function POST(request: Request) {
  const token = process.env.AUTOMATION_WORKER_SECRET?.trim();
  const supplied = request.headers.get("authorization");
  if (!token || token.length < 32 || !supplied || !timingSafeEqual(
    createHash("sha256").update(supplied).digest(),
    createHash("sha256").update(`Bearer ${token}`).digest(),
  )) {
    return Response.json({ error: "Worker authentication required." }, { status: 401 });
  }
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  try {
    return Response.json({ status: await runAutomationTick(prisma) });
  } catch {
    return Response.json({ error: "The automation state could not be updated." }, { status: 503 });
  }
}
