import { getPrisma } from "@/lib/prisma";
import { generateScript } from "@/lib/script-engine";
import { availableTopicWhere } from "@/lib/topic-selector";
import { rerankTopics } from "@/lib/topic-reranker";
import type { Topic } from "@prisma/client";

export const dynamic = "force-dynamic";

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
      include: { topic: true, scenes: { orderBy: { position: "asc" } } },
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
  const topicInput = body as { topicId?: unknown; topicQuery?: unknown };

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
    });

    const sceneCount = script.scenes.length;
    const totalWeight = script.scenes.reduce(
      (sum, scene) => sum + Math.max(1, scene.text.split(/\s+/).length),
      0,
    );
    let cursor = 0;
    const sceneRecords = script.scenes.map((scene, index) => {
      const weight = Math.max(1, scene.text.split(/\s+/).length);
      const startTime = cursor;
      const remaining = sceneCount - index - 1;
      const endTime = remaining === 0
        ? script.estimatedSeconds
        : cursor + (script.estimatedSeconds * weight / totalWeight);
      cursor = endTime;
      return {
        position: index + 1,
        text: scene.text,
        startTime: Number(startTime.toFixed(2)),
        endTime: Number(endTime.toFixed(2)),
        animation: scene.animation ?? "FADE_IN",
        config: { emphasizedWords: scene.emphasizedWords ?? [] },
      };
    });

    const created = await prisma.contentScript.create({
      data: {
        topicId: topic.id,
        hook: script.hook,
        narration: [
          script.narration,
          script.finalReveal,
          script.engagementQuestion,
        ].filter(Boolean).join("\n"),
        finalReveal: script.finalReveal,
        engagementQ: script.engagementQuestion,
        estimatedSeconds: script.estimatedSeconds,
        uncertainClaims: script.uncertainClaims,
        status: "REVIEW",
        scenes: { create: sceneRecords },
      },
      include: { topic: true, scenes: { orderBy: { position: "asc" } } },
    });

    await prisma.topic.update?.({
      where: { id: topic.id },
      data: {
        status: "REVIEW",
        libraryStatus: "SCRIPT_GENERATED",
        allowRegeneration: false,
        errorMessage: null,
      },
    });

    return Response.json({ script: created, selectedByAI: Boolean(topicQuery) }, { status: 201 });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Script generation failed." },
      { status: 503 },
    );
  }
}
