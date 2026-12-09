import { Prisma, TopicPriority } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { MAX_TOPIC_TITLE_LENGTH, topicFingerprint } from "@/lib/topic-import";

function isTopicPriority(value: string): value is TopicPriority {
  return value === TopicPriority.LOW || value === TopicPriority.MEDIUM || value === TopicPriority.HIGH;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Request body must be a topic object." }, { status: 400 });
  }
  const topicInput = body as { title?: unknown; category?: unknown; priority?: unknown };

  const data: Prisma.TopicUpdateInput = {};
  if ("title" in topicInput) {
    if (typeof topicInput.title !== "string" || !topicInput.title.trim()) {
      return Response.json({ error: "Topic title is required." }, { status: 400 });
    }
    const title = topicInput.title.trim();
    if (title.length > MAX_TOPIC_TITLE_LENGTH) {
      return Response.json({ error: `Topic title must be ${MAX_TOPIC_TITLE_LENGTH} characters or fewer.` }, { status: 400 });
    }
    data.title = title;
    data.fingerprint = topicFingerprint(title);
  }
  if ("category" in topicInput) {
    if (typeof topicInput.category !== "string" || topicInput.category.trim().length > 80) {
      return Response.json({ error: "Category must be 80 characters or fewer." }, { status: 400 });
    }
    data.category = topicInput.category.trim() || "Uncategorized";
  }
  if ("priority" in topicInput) {
    if (typeof topicInput.priority !== "string") {
      return Response.json({ error: "Priority must be High, Medium, or Low." }, { status: 400 });
    }
    const priority = topicInput.priority.toUpperCase();
    if (!isTopicPriority(priority)) {
      return Response.json({ error: "Priority must be High, Medium, or Low." }, { status: 400 });
    }
    data.priority = priority;
  }
  if (Object.keys(data).length === 0) {
    return Response.json({ error: "Provide at least one topic field to update." }, { status: 400 });
  }

  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  try {
    if (typeof data.fingerprint === "string") {
      const existing = await prisma.topic.findMany({ where: { id: { not: id } }, select: { title: true } });
      if (existing.some((topic) => topicFingerprint(topic.title) === data.fingerprint)) {
        return Response.json({ error: "Another topic with this title already exists." }, { status: 409 });
      }
    }
    const topic = await prisma.topic.update({ where: { id }, data });
    return Response.json({ topic });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2025") return Response.json({ error: "Topic not found." }, { status: 404 });
      if (error.code === "P2002") {
        return Response.json({ error: "Another topic with this title already exists." }, { status: 409 });
      }
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Topic could not be updated." },
      { status: 503 },
    );
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });

  try {
    await prisma.$transaction(
      async (transaction) => {
        const topic = await transaction.topic.findUnique({
          where: { id },
          select: { id: true, _count: { select: { scripts: true, videos: true } } },
        });
        if (!topic) throw new Error("TOPIC_NOT_FOUND");
        if (topic._count.scripts > 0 || topic._count.videos > 0) throw new Error("TOPIC_HAS_HISTORY");
        await transaction.topic.delete({ where: { id } });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return Response.json({ success: true });
  } catch (error) {
    if (error instanceof Error && error.message === "TOPIC_NOT_FOUND") {
      return Response.json({ error: "Topic not found." }, { status: 404 });
    }
    if (error instanceof Error && error.message === "TOPIC_HAS_HISTORY") {
      return Response.json(
        { error: "Topics with generated scripts or videos cannot be deleted, to preserve production history." },
        { status: 409 },
      );
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return Response.json(
        { error: "This topic changed while deletion was in progress. Refresh the library and try again." },
        { status: 409 },
      );
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Topic could not be deleted." },
      { status: 503 },
    );
  }
}
