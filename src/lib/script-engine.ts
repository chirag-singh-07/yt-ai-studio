import { generateStructuredJSON } from "@/lib/ai-provider";
import {
  editorialStyles, inferEditorialStyle, MIN_SHORT_SECONDS, MAX_SHORT_SECONDS, type EditorialStyle,
} from "@/lib/shorts-editorial";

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
  if (!Number.isFinite(script.estimatedSeconds) || script.estimatedSeconds < MIN_SHORT_SECONDS || script.estimatedSeconds > MAX_SHORT_SECONDS) {
    return {
      valid: false,
      reason: `Estimated duration ${script.estimatedSeconds}s is outside the ${MIN_SHORT_SECONDS}–${MAX_SHORT_SECONDS} second range.`,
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
  style?: EditorialStyle;
  unattended?: boolean;
  signal?: AbortSignal;
}) {
  const style = input.style ?? inferEditorialStyle(input.category, input.topic);
  const quote = style !== "general";
  const direction = quote
    ? `Write one original, self-contained quote in about 30–42 words. ${editorialStyles[style].direction}
Write the scenes as 5–9 consecutive phrases that combine verbatim into that quote. Each scene must contain actual on-screen words, without camera directions or descriptions of images. The quote should read naturally as one paragraph. Use no author attribution, borrowed lyrics, or recognizable quotations.
Mirror the quote in the narration. Provide a separate engagement question and keep it out of the on-screen quote.`
    : "Target approximately 40 seconds. Write each scene as a consecutive phrase of the actual on-screen explanation, with no camera directions or image labels.";
  const payload = await generateStructuredJSON<ScriptPayload>(`
Create a ${quote ? editorialStyles[style].label.toLowerCase() : "factual"} YouTube Shorts script for this topic:
Topic: ${input.topic}
Category: ${input.category}
User-provided context (not independently verified): ${input.summary || "None"}

${direction}
Return exactly valid JSON with:
- videoTopic
- titleIdeas (exactly 3 concise curiosity-driven options)
- hook (1-2 sentences, 0-3 second opening, no greetings)
- narration (complete script body)
- scenes (5-9 consecutive captions with text, emphasizedWords, and animation)
- finalReveal (satisfying conclusion)
- engagementQuestion (topic-specific question ending with "?")
- uncertainClaims (array of claims that should be manually checked)

The supplied topic and context have not been independently fact-checked. Use only broadly established knowledge.
Avoid unsupported statistics, specific historical dates, quotations, precise scientific claims, or causal explanations.
Put uncertain or specific factual claims in uncertainClaims. Do not claim that you verified facts or sources.
Keep the narration concise. ${input.unattended
    ? "This script may be rendered automatically. Omit doubtful claims and flag any unresolved factual uncertainty."
    : "The script must be manually approved before rendering."}
`, input.signal);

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
  const captionText = cleanScenes.map((scene) => scene.text).join(" ");
  const estimatedSeconds = quote
    ? clamp(Math.round(Array.from(captionText).length / 11 + 1.5), MIN_SHORT_SECONDS, 25)
    : clamp(Math.round(words(narrationText).length / 2.5), 30, MAX_SHORT_SECONDS);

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
