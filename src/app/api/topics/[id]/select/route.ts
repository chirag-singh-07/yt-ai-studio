import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { selectTopicById, TopicSelectionError } from "@/lib/topic-selector";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  try {
    const topic = await prisma.$transaction(
      async (transaction) => selectTopicById(transaction, id),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return Response.json({ topic });
  } catch (error) {
    if (error instanceof TopicSelectionError) {
      const status = error.code === "TOPIC_NOT_PENDING" ? 409 : 409;
      return Response.json({ error: error.message, code: error.code }, { status });
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json(
        { error: "The topic changed concurrently. Refresh and try again.", code: "CONCURRENT_SELECTION" },
        { status: 409 },
      );
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Topic selection failed." },
      { status: 503 },
    );
  }
}
