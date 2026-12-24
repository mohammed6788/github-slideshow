import { zColor } from "@remotion/zod-types";
import React from "react";
import { AbsoluteFill, Sequence, useVideoConfig } from "remotion";
import { z } from "zod";
import { BrandProvider, useBrand } from "../brand/BrandContext";
import { FONT } from "../brand/fonts";
import { defaultColors, SAFE, TYPE, WEIGHT } from "../brand/tokens";
import { SCENES, type SceneDef, sceneLength } from "../scenes";
import { SoundTrack } from "../sound/SoundTrack";

export const librarySchema = z.object({
  secondsPerScene: z.number().min(1.8).max(5).step(0.1),
  showLabels: z.boolean(),
  effectsVolume: z.number().min(0).max(1).step(0.05),
  colors: z.object({ navy: zColor(), silver: zColor(), sky: zColor() }),
  texts: z.object({
    headlineTop: z.string(), headlineBottom: z.string(), product: z.string(), labels: z.array(z.string()).length(3),
    words: z.array(z.string()).min(2).max(5), detail: z.string(), quality: z.string(), cta: z.string(),
  }),
});
export type LibraryProps = z.infer<typeof librarySchema>;

export const libraryDefaults: LibraryProps = {
  secondsPerScene: 2.2,
  showLabels: true,
  effectsVolume: 0.7,
  colors: defaultColors,
  texts: {
    headlineTop: "مش كل قماش",
    headlineBottom: "يشبه الثاني",
    product: "خيوط البشت\nالأصلي",
    labels: ["الأول", "الثاني", "الثالث"],
    words: ["الملمس", "اللون", "النسيج"],
    detail: "تفاصيل النسيج",
    quality: "اختيارك يبدأ\nمن جودة القماش",
    cta: "",
  },
};

const Label: React.FC<{ n: number; title: string }> = ({ n, title }) => {
  const c = useBrand();
  return (
    <div dir="rtl" lang="ar" style={{ position: "absolute", top: SAFE.top - 90, right: SAFE.side, padding: "8px 26px 14px", backgroundColor: c.navy, color: c.silver, fontFamily: FONT, fontWeight: WEIGHT.semi, fontSize: TYPE.label - 6 }}>
      <span style={{ color: c.sky }}>{n}</span> {title}
    </div>
  );
};

export const starts = (seconds: number, fps: number) => {
  let at = 0;
  return SCENES.map((s) => { const from = at; at += sceneLength(s, seconds, fps); return { from, length: at - from }; });
};

export const SingleScene: React.FC<LibraryProps & { index: number }> = ({ index, ...p }) => {
  const { fps } = useVideoConfig();
  const def: SceneDef = SCENES[index];
  const length = sceneLength(def, p.secondsPerScene, fps);
  return (
    <BrandProvider colors={p.colors}>
      <AbsoluteFill style={{ backgroundColor: p.colors.navy }}>
        <def.Component texts={p.texts} length={length} />
        <SoundTrack cues={def.cues(length)} master={p.effectsVolume} />
      </AbsoluteFill>
    </BrandProvider>
  );
};

export const MotionLibrary: React.FC<LibraryProps> = (p) => {
  const { fps } = useVideoConfig();
  const at = starts(p.secondsPerScene, fps);
  return (
    <BrandProvider colors={p.colors}>
      <AbsoluteFill style={{ backgroundColor: p.colors.navy }}>
        {SCENES.map((s, i) => (
          <Sequence key={s.id} name={s.id} from={at[i].from} durationInFrames={at[i].length}>
            <s.Component texts={p.texts} length={at[i].length} />
            {p.showLabels ? <Label n={i + 1} title={s.title} /> : null}
          </Sequence>
        ))}
        <SoundTrack master={p.effectsVolume} cues={SCENES.flatMap((s, i) => s.cues(at[i].length).map((c) => ({ ...c, at: c.at + at[i].from })))} />
      </AbsoluteFill>
    </BrandProvider>
  );
};
