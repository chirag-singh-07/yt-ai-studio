import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  try {
    const topic = await prisma.topic.update({
      where: { id },
      data: {
        libraryStatus: "PENDING",
        status: "DRAFT",
        queuedAt: null,
        errorMessage: null,
        allowRegeneration: true,
      },
    });
    return Response.json({ topic });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") return Response.json({ error: "Topic not found." }, { status: 404 });
      if (error.code === "P2034") {
        return Response.json(
          { error: "The topic changed concurrently. Refresh and try again." },
          { status: 409 },
        );
      }
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Topic could not be reset." },
      { status: 503 },
    );
  }
}
