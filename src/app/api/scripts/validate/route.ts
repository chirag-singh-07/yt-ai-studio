import { validateScriptDuration } from "@/lib/script-engine";

export async function POST(request: Request) {
  let body: {
    hook?: string;
    narration?: string;
    finalReveal?: string;
    engagementQuestion?: string;
    estimatedSeconds?: number;
    scenes?: unknown[];
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Request body must be valid JSON." }, { status: 400 });
  }

  const scenes = Array.isArray(body.scenes)
    ? body.scenes.map((scene) => ({
        text: typeof scene === "object" && scene !== null && "text" in scene
          ? String(scene.text ?? "")
          : "",
      }))
    : [];

  const result = validateScriptDuration({
    videoTopic: "",
    titleIdeas: [],
    hook: body.hook?.trim() ?? "",
    narration: body.narration?.trim() ?? "",
    scenes,
    finalReveal: body.finalReveal?.trim() ?? "",
    engagementQuestion: body.engagementQuestion?.trim() ?? "",
    estimatedSeconds: Number(body.estimatedSeconds ?? 0),
    uncertainClaims: [],
  });

  return Response.json(result, { status: result.valid ? 200 : 422 });
}
