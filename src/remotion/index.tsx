import React from "react";
import { Composition, registerRoot } from "remotion";
import { ShortsComposition } from "./ShortsComposition";
import { shortsSchema, type ShortsProps } from "./types";

const defaultProps: ShortsProps = {
  durationSeconds: 40,
  scenes: [
    { text: "This discovery changed what scientists believed.", startTime: 0, endTime: 4, animation: "SLIDE_UP", emphasizedWords: ["discovery"] },
  ],
  backgroundColor: "#000000",
  primaryColor: "#FFFFFF",
  fontWeight: 800,
  lineSpacing: 1.12,
};

function RemotionRoot() {
  return (
    <Composition
      id="VerticalShort"
      component={ShortsComposition as never}
      durationInFrames={1200}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={defaultProps}
      schema={shortsSchema}
      calculateMetadata={({ props }: { props: ShortsProps }) => ({
        durationInFrames: Math.round(props.durationSeconds * 30),
        fps: 30,
        width: 1080,
        height: 1920,
      })}
    />
  );
}

registerRoot(RemotionRoot);
