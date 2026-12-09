import { getPrisma } from "@/lib/prisma";

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  const { id } = await context.params;
  try {
    const script = await prisma.contentScript.findUnique({ where: { id } });
    if (!script) return Response.json({ error: "Script not found." }, { status: 404 });

    if (script.status !== "REVIEW") {
      return Response.json({ error: "This script does not require pending approval." }, { status: 409 });
    }

    const approved = await prisma.contentScript.update({
      where: { id },
      data: {
        status: "SCRIPT_READY",
      },
      include: { topic: true, scenes: { orderBy: { position: "asc" } } },
    });

    return Response.json({ script: approved });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Could not approve this script." },
      { status: 503 },
    );
  }
}
