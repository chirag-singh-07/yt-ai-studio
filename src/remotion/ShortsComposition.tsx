import React from "react";
import { AbsoluteFill, Html5Audio, interpolate, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import type { ShortsProps, ShortsScene } from "./types";

function sceneContainer(scene: ShortsScene, progress: number) {
  const position =
    scene.position === "TOP" ? { justifyContent: "flex-start", paddingTop: 260 } :
    scene.position === "BOTTOM" ? { justifyContent: "flex-end", paddingBottom: 300 } :
    { justifyContent: "center", paddingBottom: 40 };

  let transform = "none";
  let opacity = 1;
  let filter = "none";

  if (scene.animation === "FADE_IN") opacity = interpolate(progress, [0, 0.18], [0, 1], { extrapolateRight: "clamp" });
  if (scene.animation === "SLIDE_UP") transform = `translateY(${interpolate(progress, [0, 0.2], [80, 0], { extrapolateRight: "clamp" })}px)`;
  if (scene.animation === "SLIDE_LEFT") transform = `translateX(${interpolate(progress, [0, 0.2], [-160, 0], { extrapolateRight: "clamp" })}px)`;
  if (scene.animation === "SLIDE_RIGHT") transform = `translateX(${interpolate(progress, [0, 0.2], [160, 0], { extrapolateRight: "clamp" })}px)`;
  if (scene.animation === "SCALE_IN") transform = `scale(${interpolate(progress, [0, 0.2], [0.88, 1], { extrapolateRight: "clamp" })})`;
  if (scene.animation === "BLUR_TO_CLEAR") {
    opacity = interpolate(progress, [0, 0.2], [0, 1], { extrapolateRight: "clamp" });
    filter = `blur(${interpolate(progress, [0, 0.2], [16, 0], { extrapolateRight: "clamp" })}px)`;
  }

  return { position, transform, opacity, filter };
}

function emphasizedText(scene: ShortsScene, frameInScene: number, fps: number) {
  if (scene.animation === "TYPEWRITER") {
    return Array.from(scene.text).slice(0, Math.floor(frameInScene * 16 / fps) + 1).join("");
  }
  const words = scene.text.split(/\s+/);
  if (scene.animation === "WORD_BY_WORD" || scene.animation === "CHARACTER_BY_CHARACTER") {
    const visibleWords = scene.animation === "CHARACTER_BY_CHARACTER"
      ? Math.ceil(interpolate(frameInScene, [0, Math.max(1, fps * 1.2)], [0, scene.text.length], { extrapolateRight: "clamp" }))
      : Math.floor(interpolate(frameInScene, [0, Math.max(1, fps * 1.4)], [0, words.length], { extrapolateRight: "clamp" }));

    if (scene.animation === "CHARACTER_BY_CHARACTER") {
      const visibleText = scene.text.slice(0, visibleWords);
      return <>{visibleText}</>;
    }

    return (
      <>
        {words.map((word, index) => {
          if (index >= visibleWords) return null;
          const emphasized = scene.emphasizedWords.some((item) =>
            word.toLowerCase().replace(/[^\w]/g, "") === item.toLowerCase().replace(/[^\w]/g, ""),
          );
          return (
            <React.Fragment key={`${word}-${index}`}>
              <span style={{ fontWeight: emphasized ? 900 : 700 }}>{word}</span>{" "}
            </React.Fragment>
          );
        })}
      </>
    );
  }

  return (
    <>
      {words.map((word, index) => {
        const cleanWord = word.replace(/[^\w]/g, "");
        const emphasized = scene.emphasizedWords.some((item) =>
          cleanWord.toLowerCase() === item.toLowerCase().replace(/[^\w]/g, ""),
        );
        return (
          <React.Fragment key={`${word}-${index}`}>
            <span style={{ fontWeight: emphasized ? 900 : undefined }}>{word}</span>{" "}
          </React.Fragment>
        );
      })}
    </>
  );
}

function QuoteTypewriter({ scenes }: { scenes: ShortsScene[] }) {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const quote = scenes.map(({ text }) => text.trim()).filter(Boolean).join(" ");
  const characters = Array.from(quote);
  const hold = Math.round(fps * 1.1);
  const finish = Math.max(1, durationInFrames - hold - 1);
  const visible = Math.min(characters.length, Math.floor(frame * characters.length / finish) + 1);

  return (
    <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", boxSizing: "border-box", padding: "0 68px 90px" }}>
      <div style={{
        width: "100%", textAlign: "center", fontFamily: "Arial, Helvetica, sans-serif",
        fontSize: quote.length > 370 ? 42 : 49, fontWeight: 500, fontStyle: "italic",
        lineHeight: 1.34, whiteSpace: "pre-wrap", overflowWrap: "break-word",
      }}>
        {characters.slice(0, visible).join("")}
        <span style={{ visibility: "hidden" }}>{characters.slice(visible).join("")}</span>
      </div>
    </AbsoluteFill>
  );
}

export function ShortsComposition(props: ShortsProps) {
  const frame = useCurrentFrame();
  const { durationInFrames, fps } = useVideoConfig();
  const time = frame / fps;
  const scene = props.scenes.find((item) => time >= item.startTime && time < item.endTime);
  const sceneFrame = scene ? (time - scene.startTime) * fps : 0;
  const motion = scene ? sceneContainer(scene, sceneFrame / Math.max(1, (scene.endTime - scene.startTime) * fps)) : null;
  const fadeIn = Math.min(1, frame / Math.max(1, fps * .2));
  const fadeOut = Math.max(0, Math.min(1, (durationInFrames - 1 - frame) / Math.max(1, fps * .75)));

  return (
    <AbsoluteFill
      style={{
        backgroundColor: props.backgroundColor,
        backgroundImage: props.backgroundImage ? `url("${props.backgroundImage}")` : undefined,
        backgroundSize: "cover",
        backgroundPosition: "center",
        color: props.primaryColor,
        fontFamily: "Arial, Helvetica, sans-serif",
      }}
    >
      {props.backgroundImage ? <AbsoluteFill style={{ background: "rgba(0,0,0,.28)" }} /> : null}
      {props.music && <Html5Audio
        src={props.music.bundled ? staticFile(props.music.src) : props.music.src}
        volume={props.music.volume * fadeIn * fadeOut}
        loop
      />}
      {props.presentation === "typewriter" ? <QuoteTypewriter scenes={props.scenes} /> : scene && motion && <AbsoluteFill
        style={{
          ...motion.position,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          paddingLeft: 88,
          paddingRight: 88,
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            maxWidth: 920,
            textAlign: scene.textAlign ?? "center",
            fontSize: scene.fontSize ?? 78,
            fontWeight: props.fontWeight,
            lineHeight: props.lineSpacing,
            letterSpacing: -2,
            opacity: motion.opacity,
            transform: motion.transform,
            filter: motion.filter,
            textWrap: "balance",
          }}
        >
          {emphasizedText(scene, sceneFrame, fps)}
        </div>
      </AbsoluteFill>}
    </AbsoluteFill>
  );
}
