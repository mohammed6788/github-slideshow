import React from "react";
import { Composition, Folder } from "remotion";
import { fontsReady } from "./brand/fonts";
import { FORMAT } from "./brand/tokens";
import { libraryDefaults, librarySchema, MotionLibrary, SingleScene, starts } from "./compositions/MotionLibrary";
import { SCENES, sceneLength } from "./scenes";

const { fps, width, height } = FORMAT;

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="MotionLibrary"
      component={MotionLibrary}
      schema={librarySchema}
      defaultProps={libraryDefaults}
      fps={fps} width={width} height={height} durationInFrames={1}
      calculateMetadata={async ({ props }) => {
        await fontsReady;
        const last = starts(props.secondsPerScene, fps).at(-1)!;
        return { durationInFrames: last.from + last.length };
      }}
    />
    <Folder name="Components">
      {SCENES.map((s, index) => (
        <Composition
          key={s.id}
          id={s.id}
          component={(p: typeof libraryDefaults) => <SingleScene {...p} index={index} />}
          schema={librarySchema}
          defaultProps={libraryDefaults}
          fps={fps} width={width} height={height} durationInFrames={1}
          calculateMetadata={async ({ props }) => {
            await fontsReady;
            return { durationInFrames: sceneLength(s, props.secondsPerScene, fps) };
          }}
        />
      ))}
    </Folder>
  </>
);
