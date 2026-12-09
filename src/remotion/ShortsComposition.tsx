import React from "react";
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";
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

export function ShortsComposition(props: ShortsProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const time = frame / fps;
  const scene = props.scenes.find((item) => time >= item.startTime && time < item.endTime);

  if (!scene) return <AbsoluteFill style={{ backgroundColor: props.backgroundColor }} />;

  const sceneFrame = (time - scene.startTime) * fps;
  const progress = sceneFrame / Math.max(1, (scene.endTime - scene.startTime) * fps);
  const motion = sceneContainer(scene, progress);
  const fontSize = scene.fontSize ?? 78;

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
      <AbsoluteFill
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
            fontSize,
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
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
