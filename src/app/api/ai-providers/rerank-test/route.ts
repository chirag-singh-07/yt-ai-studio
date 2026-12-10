import { rerankTopics } from "@/lib/topic-reranker";

export async function POST() {
  try {
    const result = await rerankTopics("Which option is a fruit?", [
      { id: "fruit", text: "A ripe apple is a crisp, sweet fruit." },
      { id: "vehicle", text: "A commuter train carries passengers between cities." },
    ]);
    return Response.json({ status: result.id === "fruit" ? "connected" : "unexpected-response" });
  } catch (error) {
    return Response.json(
      { status: "error", message: error instanceof Error ? error.message : "Unknown reranker error." },
      { status: 503 },
    );
  }
}
