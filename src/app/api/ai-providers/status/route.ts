import { getTopicRerankerStatus } from "@/lib/topic-reranker";

export const dynamic = "force-dynamic";

export async function GET() {
  const provider = process.env.AI_PROVIDER?.trim() || null;
  const model = process.env.AI_MODEL?.trim() || null;

  return Response.json({
    ai: {
      provider,
      model,
      configured: Boolean(provider && process.env.AI_API_KEY && model),
      keyStored: Boolean(process.env.AI_API_KEY),
    },
    reranker: getTopicRerankerStatus(),
  });
}
