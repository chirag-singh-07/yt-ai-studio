import { Prisma } from "@prisma/client";
import type { PrismaClient, TopicPriority } from "@prisma/client";

export interface SelectedTopic {
  id: string;
  title: string;
  category: string;
  priority: TopicPriority;
  importBatchId: string | null;
  importPosition: number | null;
  createdAt: Date;
}

export type TopicSelectionReason =
  | "NO_PENDING_TOPICS"
  | "TOPIC_NOT_PENDING"
  | "TOPIC_HAS_COMPLETED_VIDEO"
  | "TOPIC_HAS_VIDEO";

export class TopicSelectionError extends Error {
  constructor(
    message: string,
    public readonly code: TopicSelectionReason,
  ) {
    super(message);
    this.name = "TopicSelectionError";
  }
}

export function availableTopicWhere() {
  return {
    libraryStatus: "PENDING" as const,
    OR: [
      { allowRegeneration: true },
      { scripts: { none: {} }, videos: { none: {} } },
    ],
  } satisfies Prisma.TopicWhereInput;
}

export async function selectNextTopic(
  prisma: Pick<PrismaClient, "topic">,
): Promise<SelectedTopic | null> {
  const priorities: TopicPriority[] = ["HIGH", "MEDIUM", "LOW"];

  for (const priority of priorities) {
    const candidate = await prisma.topic.findFirst({
      where: { ...availableTopicWhere(), priority },
      select: {
        id: true,
        title: true,
        category: true,
        priority: true,
        importBatchId: true,
        importPosition: true,
        createdAt: true,
      },
      orderBy: [
        { importPosition: "asc" },
        { createdAt: "asc" },
        { id: "asc" },
      ],
    });
    if (!candidate) continue;

    const result = await prisma.topic.updateMany({
      where: {
        id: candidate.id,
        ...availableTopicWhere(),
      },
      data: {
        libraryStatus: "QUEUED",
        status: "QUEUED",
        queuedAt: new Date(),
        errorMessage: null,
        allowRegeneration: false,
      },
    });
    if (result.count === 1) return candidate;
  }

  return null;
}

export async function selectTopicById(
  prisma: Pick<PrismaClient, "topic">,
  topicId: string,
): Promise<SelectedTopic> {
  const topic = await prisma.topic.findUnique({
    where: { id: topicId },
    select: {
      id: true,
      title: true,
      category: true,
      priority: true,
      importBatchId: true,
      importPosition: true,
      createdAt: true,
      allowRegeneration: true,
      libraryStatus: true,
      _count: { select: { videos: true, scripts: true } },
    },
  });
  if (!topic) throw new TopicSelectionError("Topic not found.", "TOPIC_NOT_PENDING");
  if (topic.libraryStatus === "UPLOADED" && !topic.allowRegeneration) {
    throw new TopicSelectionError(
      "A topic with a completed upload cannot be selected again. Reset it manually first.",
      "TOPIC_HAS_COMPLETED_VIDEO",
    );
  }
  if (topic._count.videos > 0 && !topic.allowRegeneration) {
    throw new TopicSelectionError(
      "A topic that already has a generated video cannot be selected again.",
      "TOPIC_HAS_VIDEO",
    );
  }
  if (topic._count.scripts > 0 && !topic.allowRegeneration) {
    throw new TopicSelectionError(
      "A topic that already has a generated script cannot be selected again.",
      "TOPIC_NOT_PENDING",
    );
  }
  if (topic.libraryStatus !== "PENDING") {
    throw new TopicSelectionError(
      "Only PENDING topics can be manually selected.",
      "TOPIC_NOT_PENDING",
    );
  }

  const updated = await prisma.topic.updateMany({
    where: { id: topicId, ...availableTopicWhere() },
    data: {
      libraryStatus: "QUEUED",
      status: "QUEUED",
      queuedAt: new Date(),
      errorMessage: null,
      allowRegeneration: false,
    },
  });
  if (updated.count !== 1) {
    throw new TopicSelectionError(
      "The topic changed before it could be selected. Refresh and try again.",
      "TOPIC_NOT_PENDING",
    );
  }
  return topic;
}
