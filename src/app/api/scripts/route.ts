import { getPrisma } from "@/lib/prisma";
import { generateScript } from "@/lib/script-engine";
import { saveGeneratedScript } from "@/lib/save-generated-script";
import { availableTopicWhere } from "@/lib/topic-selector";
import { rerankTopics } from "@/lib/topic-reranker";
import { isEditorialStyle } from "@/lib/shorts-editorial";
import type { Topic } from "@prisma/client";

export async function GET(request: Request) {
  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  const url = new URL(request.url);
  const topicId = url.searchParams.get("topicId");

  try {
    const scripts = await prisma.contentScript.findMany({
      where: topicId ? { topicId } : undefined,
      include: { topic: true, scenes: { orderBy: { position: "asc" } }, video: { select: { metadata: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return Response.json({ scripts });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Script query failed." },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Request body must be an object." }, { status: 400 });
  }
  const topicInput = body as { topicId?: unknown; topicQuery?: unknown; style?: unknown };
  if (topicInput.style !== undefined && !isEditorialStyle(topicInput.style)) {
    return Response.json({ error: "Choose a valid writing style." }, { status: 400 });
  }
  const style = topicInput.style;

  const topicId = typeof topicInput.topicId === "string" ? topicInput.topicId.trim() : "";
  const topicQuery = typeof topicInput.topicQuery === "string" ? topicInput.topicQuery.trim() : "";
  if (Boolean(topicId) === Boolean(topicQuery)) {
    return Response.json({ error: "Provide either topicId or topicQuery." }, { status: 400 });
  }
  if (topicQuery.length > 500) {
    return Response.json({ error: "Topic search must be 500 characters or fewer." }, { status: 400 });
  }

  const prisma = getPrisma();
  if (!prisma) {
    return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  }

  try {
    let topic: Pick<Topic, "id" | "title" | "category" | "summary" | "libraryStatus" | "allowRegeneration"> | null = topicId
      ? await prisma.topic.findUnique({ where: { id: topicId } })
      : null;

    if (topicQuery) {
      const candidates = await prisma.topic.findMany({
        where: availableTopicWhere(),
        select: {
          id: true,
          title: true,
          category: true,
          summary: true,
          libraryStatus: true,
          allowRegeneration: true,
        },
        orderBy: [{ priority: "desc" }, { createdAt: "asc" }, { id: "asc" }],
      });
      if (!candidates.length) {
        return Response.json({ error: "There are no pending topics available for AI selection." }, { status: 409 });
      }

      const bestMatch = await rerankTopics(
        topicQuery,
        candidates.map((candidate) => ({
          id: candidate.id,
          text: `${candidate.title} — ${candidate.category}${candidate.summary ? `. ${candidate.summary}` : ""}`,
        })),
      );
      topic = candidates.find((candidate) => candidate.id === bestMatch.id) ?? null;
    }

    if (!topic) return Response.json({ error: "Topic not found." }, { status: 404 });
    if (topic.libraryStatus === "UPLOADED" && !topic.allowRegeneration) {
      return Response.json(
        { error: "This topic already has a completed upload. Reset it manually before generating again." },
        { status: 409 },
      );
    }

    const script = await generateScript({
      topic: topic.title,
      category: topic.category,
      summary: topic.summary ?? "",
      style,
    });

    const created = await prisma.$transaction((transaction) =>
      saveGeneratedScript(transaction, topic.id, script, "REVIEW")
    );
    return Response.json({ script: created, selectedByAI: Boolean(topicQuery) }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Script generation failed." },
      { status: 503 },
    );
  }
}
