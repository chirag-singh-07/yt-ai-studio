export const DEFAULT_SOUNDTRACK_VOLUME = 0.62;

export type TextAnimation =
  | "FADE_IN"
  | "SLIDE_UP"
  | "SLIDE_LEFT"
  | "SLIDE_RIGHT"
  | "WORD_BY_WORD"
  | "TYPEWRITER"
  | "SCALE_IN"
  | "BLUR_TO_CLEAR"
  | "CHARACTER_BY_CHARACTER";

export interface ShortsScene {
  text: string;
  startTime: number;
  endTime: number;
  animation: TextAnimation;
  emphasizedWords: string[];
  position?: "TOP" | "CENTER" | "BOTTOM";
  textAlign?: "left" | "center" | "right";
  fontSize?: number;
}

export interface ShortsProps {
  scenes: ShortsScene[];
  durationSeconds: number;
  backgroundColor: string;
  backgroundImage?: string;
  primaryColor: string;
  fontWeight: number;
  lineSpacing: number;
  presentation?: "typewriter" | "scenes";
  music?: { src: string; bundled?: boolean; volume: number };
}

export const shortsSchema = z.object({
  scenes: z.array(z.object({
    text: z.string(),
    startTime: z.number(),
    endTime: z.number(),
    animation: z.enum([
      "FADE_IN",
      "SLIDE_UP",
      "SLIDE_LEFT",
      "SLIDE_RIGHT",
      "WORD_BY_WORD",
      "TYPEWRITER",
      "SCALE_IN",
      "BLUR_TO_CLEAR",
      "CHARACTER_BY_CHARACTER",
    ]),
    emphasizedWords: z.array(z.string()),
    position: z.enum(["TOP", "CENTER", "BOTTOM"]).optional(),
    textAlign: z.enum(["left", "center", "right"]).optional(),
    fontSize: z.number().optional(),
  })),
  durationSeconds: z.number(),
  backgroundColor: z.string(),
  backgroundImage: z.string().optional(),
  primaryColor: z.string(),
  fontWeight: z.number(),
  lineSpacing: z.number(),
  presentation: z.enum(["typewriter", "scenes"]).optional(),
  music: z.object({ src: z.string(), bundled: z.boolean().optional(), volume: z.number().min(0).max(1) }).optional(),
});
import { z } from "zod";

