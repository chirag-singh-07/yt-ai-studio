const DEFAULT_MODEL = "nvidia/nemotron-3.5-rerank-1b";
const DEFAULT_BASE_URL = "https://ai.api.nvidia.com/v1";
const MAX_PASSAGES = 512;

export interface TopicPassage {
  id: string;
  text: string;
}

export async function rerankTopics(query: string, passages: TopicPassage[]) {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) throw new Error("NVIDIA API key is not configured. Set AI_API_KEY.");
  if (!passages.length) throw new Error("There are no topics available to rank.");

  const model = process.env.AI_RERANK_MODEL?.trim() || DEFAULT_MODEL;
  const baseUrl = (process.env.AI_RERANK_API_BASE_URL?.trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
  let bestIndex = -1;
  let bestLogit = Number.NEGATIVE_INFINITY;

  for (let offset = 0; offset < passages.length; offset += MAX_PASSAGES) {
    const batch = passages.slice(offset, offset + MAX_PASSAGES);
    const response = await fetch(`${baseUrl}/retrieval/nvidia/nemotron-3.5-rerank-1b/reranking`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        query: { text: query },
        passages: batch.map(({ text }) => ({ text })),
      }),
    });

    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`NVIDIA reranker returned ${response.status}: ${detail.slice(0, 500)}`);
    }

    const payload: unknown = await response.json();
    if (typeof payload !== "object" || payload === null || !("rankings" in payload)) {
      throw new Error("NVIDIA reranker returned an invalid ranking response.");
    }

    const rankings = payload.rankings;
    if (!Array.isArray(rankings) || rankings.length === 0) {
      throw new Error("NVIDIA reranker returned no topic rankings.");
    }

    for (const ranking of rankings) {
      if (
        typeof ranking !== "object" ||
        ranking === null ||
        !("index" in ranking) ||
        !("logit" in ranking) ||
        typeof ranking.index !== "number" ||
        !Number.isInteger(ranking.index) ||
        ranking.index < 0 ||
        ranking.index >= batch.length ||
        typeof ranking.logit !== "number" ||
        !Number.isFinite(ranking.logit)
      ) {
        throw new Error("NVIDIA reranker returned an invalid topic ranking.");
      }
      if (ranking.logit > bestLogit) {
        bestIndex = offset + ranking.index;
        bestLogit = ranking.logit;
      }
    }
  }

  if (bestIndex < 0) throw new Error("NVIDIA reranker returned no topic rankings.");
  return passages[bestIndex];
}

export function getTopicRerankerStatus() {
  return {
    model: process.env.AI_RERANK_MODEL?.trim() || DEFAULT_MODEL,
    configured: Boolean(process.env.AI_API_KEY?.trim()),
  };
}
