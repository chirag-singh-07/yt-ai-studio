import { z } from "zod";
import { generateStructuredJSON } from "@/lib/ai-provider";
import { editorialStyles, inferEditorialStyle } from "@/lib/shorts-editorial";

const hashtags = ["#shorts", "#motivation", "#dailymotivation", "#lifelessons", "#mindset"];

export const youtubeUploadTemplate = {
  title: "A Daily Reminder You Need to Hear 🖤 | Motivation #Shorts",
  description: [
    "A little reminder to keep going, believe in yourself, protect your peace and never stop growing. Every day is another chance to become a better version of yourself. 🖤",
    "Stay motivated. Stay disciplined. Keep moving forward.",
    "Subscribe for daily motivation, life lessons and positive thoughts!",
    hashtags.join(" "),
  ].join("\n\n"),
  hashtags,
};

const tagsSchema = z.object({ tags: z.array(z.string()) });

export type MetadataSource = {
  topic: { title: string; category: string };
  hook: string;
  narration: string;
  finalReveal: string;
  scenes: { text: string }[];
};

function cleanLine(value: string) {
  return value.replace(/[<>\p{Cc}]/gu, " ").replace(/\s+/g, " ").trim();
}

function limitCharacters(value: string, limit: number) {
  return Array.from(value).slice(0, limit).join("").trim();
}

function distinct(values: string[]) {
  const known = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!value || known.has(key)) return false;
    known.add(key);
    return true;
  });
}

function normalizeTags(values: string[]) {
  const tags: string[] = [];
  let budget = 500;
  for (const tag of distinct(values.map((item) => limitCharacters(cleanLine(item), 70)))) {
    if (tag.length < 2) continue;
    const cost = tag.length + (tag.includes(" ") ? 2 : 0) + (tags.length ? 1 : 0);
    if (cost > budget) continue;
    tags.push(tag);
    budget -= cost;
    if (tags.length === 12) break;
  }
  return tags;
}

export async function generateVideoMetadata(source: MetadataSource) {
  const style = inferEditorialStyle(source.topic.category, source.topic.title);
  const label = style === "general" ? source.topic.category : editorialStyles[style].label;
  const fallbackTags = [source.topic.title, label, "YouTube Shorts"];
  let suggestedTags: string[] = [];

  try {
    const payload = await generateStructuredJSON<unknown>(`
Return a JSON object with a single tags field containing 5–10 relevant YouTube search phrases.
Base the tags on the actual video content. Avoid hashtags, invented names, and claims about popularity.
${JSON.stringify({
      topic: source.topic.title,
      category: label,
      hook: source.hook,
      narration: source.narration.slice(0, 2000),
      captions: source.scenes.map(({ text }) => text).join(" ").slice(0, 2000),
      takeaway: source.finalReveal,
    })}
`, AbortSignal.timeout(30_000));
    suggestedTags = tagsSchema.parse(payload).tags;
  } catch {
    // Topic-based tags remain available if the provider fails.
  }
  return { ...youtubeUploadTemplate, tags: normalizeTags([...suggestedTags, ...fallbackTags]), categoryId: "22" };
}
