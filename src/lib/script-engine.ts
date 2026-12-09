import { generateStructuredJSON } from "@/lib/ai-provider";

export interface ScriptSceneInput {
  text: string;
  emphasizedWords?: string[];
  animation?: string;
}

export interface GeneratedScript {
  videoTopic: string;
  titleIdeas: string[];
  hook: string;
  narration: string;
  scenes: ScriptSceneInput[];
  finalReveal: string;
  engagementQuestion: string;
  estimatedSeconds: number;
  uncertainClaims: string[];
}

interface ScriptPayload {
  videoTopic: string;
  titleIdeas: string[];
  hook: string;
  narration: string;
  scenes: Array<{
    text: string;
    emphasizedWords?: string[];
    animation?: string;
  }>;
  finalReveal: string;
  engagementQuestion: string;
  uncertainClaims?: string[];
}

const allowedAnimations = new Set([
  "FADE_IN",
  "SLIDE_UP",
  "SLIDE_LEFT",
  "SLIDE_RIGHT",
  "WORD_BY_WORD",
  "TYPEWRITER",
  "SCALE_IN",
  "BLUR_TO_CLEAR",
  "CHARACTER_BY_CHARACTER",
]);

function words(text: string) {
  return text.trim().split(/\s+/).filter(Boolean);
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.max(minimum, Math.min(maximum, value));
}

export function validateScriptDuration(script: GeneratedScript) {
  if (script.estimatedSeconds < 30 || script.estimatedSeconds > 50) {
    return {
      valid: false,
      reason: `Estimated duration ${script.estimatedSeconds}s is outside the 30–50 second range.`,
    };
  }

  if (!script.hook.trim() || !script.narration.trim() || !script.finalReveal.trim()) {
    return { valid: false, reason: "Hook, narration, or final reveal is missing." };
  }

  if (!script.engagementQuestion.trim().endsWith("?")) {
    return { valid: false, reason: "The audience engagement question must end with a question mark." };
  }

  if (script.scenes.length < 4) {
    return { valid: false, reason: "The script must contain at least four scenes." };
  }

  return { valid: true, reason: "Script duration and required sections are valid." };
}

export async function generateScript(input: {
  topic: string;
  category: string;
  summary: string;
}) {
  const payload = await generateStructuredJSON<ScriptPayload>(`
Create a factual YouTube Shorts script for this topic:
Topic: ${input.topic}
Category: ${input.category}
User-provided context (not independently verified): ${input.summary || "None"}

Target approximately 40 seconds at a natural narration pace. Final duration must be 30 to 50 seconds.
Return exactly valid JSON with:
- videoTopic
- titleIdeas (exactly 3 concise curiosity-driven options)
- hook (1-2 sentences, 0-3 second opening, no greetings)
- narration (complete script body)
- scenes (5-9 short readable objects with text, emphasizedWords, and animation)
- finalReveal (satisfying conclusion)
- engagementQuestion (topic-specific question ending with "?")
- uncertainClaims (array of claims that should be manually checked)

The supplied topic and context have not been independently fact-checked. Use only broadly established knowledge.
Avoid unsupported statistics, specific historical dates, quotations, precise scientific claims, or causal explanations.
Put uncertain or specific factual claims in uncertainClaims. Do not claim that you verified facts or sources.
Keep the narration concise. The script must be manually approved before rendering.
`);

  if (!Array.isArray(payload.scenes) || payload.scenes.length < 4) {
    throw new Error("AI provider did not return a valid scene breakdown.");
  }

  const cleanScenes = payload.scenes.map((scene) => ({
    text: String(scene.text ?? "").trim(),
    emphasizedWords: Array.isArray(scene.emphasizedWords)
      ? [...new Set(scene.emphasizedWords.map((word) => String(word).trim()).filter(Boolean))]
      : [],
    animation: allowedAnimations.has(String(scene.animation).toUpperCase())
      ? String(scene.animation).toUpperCase()
      : "FADE_IN",
  })).filter((scene) => scene.text);

  if (cleanScenes.length < 4) throw new Error("The generated script contains too few readable scenes.");

  const narrationText = [
    payload.hook,
    payload.narration,
    payload.finalReveal,
    payload.engagementQuestion,
  ].join(" ");
  const estimatedSeconds = clamp(Math.round(words(narrationText).length / 2.5), 30, 50);

  const script: GeneratedScript = {
    videoTopic: String(payload.videoTopic ?? input.topic),
    titleIdeas: Array.isArray(payload.titleIdeas)
      ? payload.titleIdeas.map((title) => String(title).trim()).filter(Boolean).slice(0, 3)
      : [],
    hook: String(payload.hook ?? "").trim(),
    narration: String(payload.narration ?? "").trim(),
    scenes: cleanScenes,
    finalReveal: String(payload.finalReveal ?? "").trim(),
    engagementQuestion: String(payload.engagementQuestion ?? "").trim(),
    estimatedSeconds,
    uncertainClaims: Array.isArray(payload.uncertainClaims)
      ? payload.uncertainClaims.map((claim) => String(claim).trim()).filter(Boolean).slice(0, 20)
      : ["Claims were generated from model knowledge and have not been independently verified."],
  };

  const validation = validateScriptDuration(script);
  if (!validation.valid) throw new Error(validation.reason);

  return script;
}
