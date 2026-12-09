import { getPrisma } from "@/lib/prisma";
import { validateScriptDuration } from "@/lib/script-engine";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  const { id } = await context.params;
  try {
    const script = await prisma.contentScript.findUnique({
      where: { id },
      include: { topic: true, scenes: { orderBy: { position: "asc" } } },
    });
    if (!script) return Response.json({ error: "Script not found." }, { status: 404 });
    return Response.json({ script });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Script query failed." },
      { status: 503 },
    );
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  let body: {
    hook?: string;
    narration?: string;
    finalReveal?: string;
    engagementQuestion?: string;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const { id } = await context.params;
  try {
    const existing = await prisma.contentScript.findUnique({
      where: { id },
      include: { scenes: { orderBy: { position: "asc" } } },
    }) as {
      hook: string;
      narration: string;
      finalReveal: string;
      engagementQ: string;
      estimatedSeconds: number;
      scenes: Array<{ id: string }>;
    } | null;

    if (!existing) return Response.json({ error: "Script not found." }, { status: 404 });

    const hook = body.hook?.trim() ?? existing.hook;
    const narration = body.narration?.trim() ?? existing.narration;
    const finalReveal = body.finalReveal?.trim() ?? existing.finalReveal;
    const engagementQuestion = body.engagementQuestion?.trim() ?? existing.engagementQ;
    const validation = validateScriptDuration({
      videoTopic: "",
      titleIdeas: [],
      hook,
      narration,
      scenes: existing.scenes.map((_, index) => ({
        text: index === 0 ? hook : "",
      })),
      finalReveal,
      engagementQuestion,
      estimatedSeconds: existing.estimatedSeconds,
      uncertainClaims: [],
    });

    if (!validation.valid) {
      return Response.json({ error: validation.reason }, { status: 422 });
    }

    const updated = await prisma.contentScript.update({
      where: { id },
      data: {
        hook,
        narration,
        finalReveal,
        engagementQ: engagementQuestion,
        status: "REVIEW",
      },
      include: { topic: true, scenes: { orderBy: { position: "asc" } } },
    });

    return Response.json({ script: updated });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Script update failed." },
      { status: 503 },
    );
  }
}
