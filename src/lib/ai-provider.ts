export type AIProviderName = "openai" | "nvidia" | "compatible";

export interface AIProviderConfig {
  name: AIProviderName;
  apiKey: string;
  model: string;
  baseUrl?: string;
}

export function getAIProviderConfig(): AIProviderConfig | null {
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim();
  const provider = process.env.AI_PROVIDER?.trim().toLowerCase();
  if (!apiKey || !model || !provider) return null;

  if (provider === "openai" || provider === "nvidia" || provider === "compatible") {
    return {
      name: provider,
      apiKey,
      model,
      baseUrl: process.env.AI_API_BASE_URL?.trim() || undefined,
    };
  }

  return null;
}

export async function generateStructuredJSON<T>(
  prompt: string,
  signal?: AbortSignal,
): Promise<T> {
  const config = getAIProviderConfig();
  if (!config) {
    throw new Error("AI provider is not configured. Set AI_PROVIDER, AI_API_KEY, and AI_MODEL.");
  }

  const baseUrl = config.baseUrl ?? "https://api.openai.com/v1";
  const nemotronLightning = config.name === "nvidia" && config.model === "nvidia/nemotron-3.5-lightning-30b-a3b";
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal,
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.model,
      temperature: 0.4,
      stream: false,
      response_format: { type: "json_object" },
      ...(nemotronLightning && {
        max_tokens: 2048,
        chat_template_kwargs: { enable_thinking: false },
      }),
      messages: [
        { role: "system", content: "Return only valid JSON. Do not invent sources or claims." },
        { role: "user", content: prompt },
      ],
    }),
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`AI provider returned ${response.status}: ${detail.slice(0, 500)}`);
  }

  const payload = await response.json();
  const text: string | undefined = payload?.choices?.[0]?.message?.content;

  if (!text) throw new Error("AI provider returned no structured text.");

  const cleaned: string = String(text)
    .replace(/^```(?:json)?/i, "")
    .replace(/```$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new Error("AI provider returned invalid JSON.");
  }
}
