import { getPrisma } from "@/lib/prisma";
import { Prisma, TopicPriority } from "@prisma/client";
import { MAX_TOPIC_TITLE_LENGTH, topicFingerprint } from "@/lib/topic-import";

export const dynamic = "force-dynamic";

function isTopicPriority(value: string): value is TopicPriority {
  return value === TopicPriority.LOW || value === TopicPriority.MEDIUM || value === TopicPriority.HIGH;
}

export async function GET(request: Request) {
  const prisma = getPrisma();
  if (!prisma) {
    return Response.json(
      { error: "PostgreSQL is not configured. Set DATABASE_URL and run Prisma migrations." },
      { status: 503 },
    );
  }

  const url = new URL(request.url);
  const category = url.searchParams.get("category");
  const search = url.searchParams.get("q")?.trim().slice(0, 100);

  try {
    const where = {
      ...(category ? { category: { contains: category, mode: "insensitive" as const } } : {}),
      ...(search
        ? {
            OR: [
              { title: { contains: search, mode: "insensitive" as const } },
              { category: { contains: search, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [topics, total, pending, queued, scriptsGenerated, videosGenerated, uploaded, failed, categories] =
      await Promise.all([
        prisma.topic.findMany({
          where,
          include: {
            scripts: { select: { id: true }, take: 1 },
            videos: {
              select: {
                id: true,
                status: true,
                published: { select: { youtubeId: true, youtubeUrl: true } },
                metadata: { select: { title: true } },
              },
              take: 1,
              orderBy: { createdAt: "desc" },
            },
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 500,
        }),
        prisma.topic.count(),
        prisma.topic.count({
          where: {
            libraryStatus: "PENDING",
            OR: [
              { allowRegeneration: true },
              { scripts: { none: {} }, videos: { none: {} } },
            ],
          },
        }),
        prisma.topic.count({ where: { libraryStatus: "QUEUED" } }),
        prisma.topic.count({
          where: { OR: [{ libraryStatus: "SCRIPT_GENERATED" }, { scripts: { some: {} } }] },
        }),
        prisma.topic.count({
          where: {
            OR: [
              { libraryStatus: "VIDEO_GENERATED" },
              { videos: { some: { status: { in: ["GENERATED", "UPLOADED", "PUBLISHED"] } } } },
            ],
          },
        }),
        prisma.topic.count({
          where: {
            OR: [
              { libraryStatus: "UPLOADED" },
              { videos: { some: { published: { isNot: null } } } },
              { videos: { some: { status: { in: ["UPLOADED", "PUBLISHED"] } } } },
            ],
          },
        }),
        prisma.topic.count({ where: { libraryStatus: "FAILED" } }),
        prisma.topic.findMany({ select: { category: true }, distinct: ["category"], orderBy: { category: "asc" } }),
      ]);
    return Response.json({
      topics,
      categories: categories.map((item) => item.category),
      stats: { total, pending, queued, scriptsGenerated, videosGenerated, uploaded, failed },
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Database query failed." },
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
    return Response.json({ error: "Request body must be a topic object." }, { status: 400 });
  }
  const topicInput = body as { title?: unknown; category?: unknown; priority?: unknown };

  const title = typeof topicInput.title === "string" ? topicInput.title.trim() : "";
  if (topicInput.category !== undefined && typeof topicInput.category !== "string") {
    return Response.json({ error: "Category must be text." }, { status: 400 });
  }
  if (topicInput.priority !== undefined && typeof topicInput.priority !== "string") {
    return Response.json({ error: "Priority must be High, Medium, or Low." }, { status: 400 });
  }
  const category = typeof topicInput.category === "string" ? topicInput.category.trim() : "Uncategorized";
  const priority = typeof topicInput.priority === "string" ? topicInput.priority.toUpperCase() : "MEDIUM";
  if (!title) return Response.json({ error: "Topic title is required." }, { status: 400 });
  if (title.length > MAX_TOPIC_TITLE_LENGTH) {
    return Response.json({ error: `Topic title must be ${MAX_TOPIC_TITLE_LENGTH} characters or fewer.` }, { status: 400 });
  }
  if (category.length > 80) {
    return Response.json({ error: "Category must be 80 characters or fewer." }, { status: 400 });
  }
  if (!isTopicPriority(priority)) {
    return Response.json({ error: "Priority must be High, Medium, or Low." }, { status: 400 });
  }

  const prisma = getPrisma();
  if (!prisma) return Response.json({ error: "PostgreSQL is not configured." }, { status: 503 });
  try {
    const fingerprint = topicFingerprint(title);
    const existing = await prisma.topic.findMany({ select: { title: true } });
    if (existing.some((topic) => topicFingerprint(topic.title) === fingerprint)) {
      return Response.json({ error: "This topic already exists in the Topic Library." }, { status: 409 });
    }
    const topic = await prisma.topic.create({
      data: {
        title,
        category: category || "Uncategorized",
        priority,
        libraryStatus: "PENDING",
        fingerprint,
      },
    });
    return Response.json({ topic }, { status: 201 });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return Response.json({ error: "This topic already exists in the Topic Library." }, { status: 409 });
    }
    return Response.json(
      { error: error instanceof Error ? error.message : "Topic could not be saved." },
      { status: 503 },
    );
  }
}
