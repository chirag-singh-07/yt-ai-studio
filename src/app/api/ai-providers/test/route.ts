import { generateStructuredJSON } from "@/lib/ai-provider";

export async function POST() {
  try {
    const result = await generateStructuredJSON<{ status: string }>(
      'Return exactly this JSON object: {"status":"connected"}',
    );
    return Response.json({ status: result.status === "connected" ? "connected" : "unexpected-response" });
  } catch (error) {
    return Response.json(
      { status: "error", message: error instanceof Error ? error.message : "Unknown provider error." },
      { status: 503 },
    );
  }
}
