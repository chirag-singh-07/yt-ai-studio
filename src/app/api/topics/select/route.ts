import { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { selectNextTopic } from "@/lib/topic-selector";

export const dynamic = "force-dynamic";

export async function POST() {
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  try {
    const topic = await prisma.$transaction(
      async (transaction) => selectNextTopic(transaction),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    if (!topic) {
      return Response.json(
        {
          error: "No eligible pending topic is available.",
          code: "NO_PENDING_TOPICS",
        },
        { status: 409 },
      );
    }
    return Response.json({ topic }, { status: 200 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json(
        { error: "The topic library changed concurrently. Try selection again.", code: "CONCURRENT_SELECTION" },
        { status: 409 },
      );
    }
    console.error("Automatic topic selection failed.", error);
    return Response.json(
      { error: error instanceof Error ? error.message : "Topic selection failed." },
      { status: 503 },
    );
  }
}
