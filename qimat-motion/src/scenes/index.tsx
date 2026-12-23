import React from "react";
import { AbsoluteFill } from "remotion";
import { useBrand } from "../brand/BrandContext";
import { TYPE } from "../brand/tokens";
import { CameraPush } from "../components/CameraPush";
import { Footage } from "../components/Footage";
import { LightSweep } from "../components/LightSweep";
import { LogoReveal } from "../components/LogoReveal";
import { MaskReveal } from "../components/MaskReveal";
import { MotionBlur } from "../components/MotionBlur";
import { ProductShowcase } from "../components/ProductShowcase";
import { SpeedRamp } from "../components/SpeedRamp";
import { SplitScreen } from "../components/SplitScreen";
import { TrackedCallout } from "../components/TrackedCallout";
import type { CameraKey } from "../lib/camera";
import { MEDIA } from "../lib/media";
import { progress } from "../lib/anim";
import type { Cue } from "../sound/SoundTrack";
import track from "../tracks/fabric-corner.json";
import { Whip } from "../transitions/Whip";
import { KineticText } from "../typography/KineticText";

export type Texts = {
  headlineTop: string; headlineBottom: string; product: string; labels: string[]; words: string[]; detail: string; quality: string; cta: string;
};
type SceneProps = { texts: Texts; length: number };
export type SceneDef = { id: string; title: string; Component: React.FC<SceneProps>; cues: (length: number) => Cue[]; /** Extra time compared with a normal scene. */ stretch?: number };

const fabric = MEDIA.fabric;
const still = (x: number, y = 0.35, zoom = 1): CameraKey[] => [{ frame: 0, zoom, x, y }];

const Block: React.FC<{ top: number; children: React.ReactNode }> = ({ top, children }) => (
  <div style={{ position: "absolute", top, left: 0, right: 0 }}>{children}</div>
);
const Fade: React.FC = () => {
  const { navy } = useBrand();
  return <AbsoluteFill style={{ background: `linear-gradient(transparent 42%, ${navy}e0 78%)` }} />;
};

const trackCamera: CameraKey[] = [{ frame: 0, zoom: 1.04, x: 0.5, y: 0.35 }, { frame: 52, zoom: 1.16, x: 0.3, y: 0.32 }];

export const SCENES: SceneDef[] = [
  {
    id: "KineticTypography",
    title: "النصوص الحركية",
    Component: ({ texts, length }) => {
      const { navy } = useBrand();
      return (
        <AbsoluteFill style={{ backgroundColor: navy }}>
          <Block top={620}><KineticText text={texts.headlineTop} size={TYPE.hero} motion="slam" stagger={5} duration={13} exitAt={length - 12} /></Block>
          <Block top={900}><KineticText text={texts.headlineBottom} size={150} motion="letters" stagger={1.4} delay={24} accent={texts.headlineBottom.split(" ").pop()} exitAt={length - 10} /></Block>
        </AbsoluteFill>
      );
    },
    cues: () => [{ sound: "impact", at: 4 }, { sound: "click", at: 27, volume: 0.5 }, { sound: "click", at: 33, volume: 0.4 }, { sound: "click", at: 39, volume: 0.35 }],
  },
  {
    id: "MaskReveal",
    title: "كشف بالقص",
    Component: ({ texts }) => {
      const { navy } = useBrand();
      return (
        <AbsoluteFill style={{ backgroundColor: navy }}>
          <MaskReveal shape="strips" duration={26} strips={6}>
            <Footage media={fabric} startAt={10.55} playbackRate={0.72} camera={[{ frame: 0, zoom: 1.14, x: 0.42, y: 0.4 }, { frame: 80, zoom: 1.04, x: 0.46, y: 0.4, ease: "out" }]} />
            <Fade />
          </MaskReveal>
          <Block top={1180}><KineticText text={texts.product} size={150} delay={20} /></Block>
        </AbsoluteFill>
      );
    },
    cues: () => [{ sound: "fabric", at: 13 }, { sound: "impact", at: 25, volume: 0.7 }],
  },
  {
    id: "SplitScreen",
    title: "تقسيم الشاشة",
    Component: ({ texts, length }) => (
      <SplitScreen
        focus={{ index: 1, at: Math.round(length * 0.55) }}
        panels={[[3.2, 0.36], [8.2, 0.42], [16.4, 0.55]].map(([startAt, x], i) => ({
          label: texts.labels[i], render: (box) => <Footage media={fabric} startAt={startAt} box={box} camera={still(x)} />,
        }))}
      />
    ),
    cues: (n) => [{ sound: "whoosh", at: 6, volume: 0.8 }, { sound: "click", at: 20, volume: 0.5 }, { sound: "whoosh", at: Math.round(n * 0.55) + 9, volume: 0.6, playbackRate: 1.15 }],
  },
  {
    id: "ProductShowcase",
    title: "استعراض المنتج",
    stretch: 1.35,
    Component: ({ texts }) => (
      <ProductShowcase words={texts.words} render={(box) => <Footage media={fabric} startAt={7.6} box={box} playbackRate={0.7} camera={[{ frame: 0, zoom: 1.02, x: 0.5, y: 0.5 }, { frame: 95, zoom: 1.2, x: 0.45, y: 0.55 }]} />} />
    ),
    cues: () => [{ sound: "whoosh", at: 9, volume: 0.7, playbackRate: 0.9 }, { sound: "fabric", at: 40, volume: 0.6 }],
  },
  {
    id: "CameraPush",
    title: "اقتراب الكاميرا",
    Component: () => (
      <CameraPush media={fabric} startAt={8.2} from={{ zoom: 1, x: 0.5, y: 0.35 }} to={{ zoom: 1.5, x: 0.42, y: 0.62 }} delay={6} duration={44} />
    ),
    cues: () => [{ sound: "riser", at: 40, volume: 0.8 }],
  },
  {
    id: "MotionTracking",
    title: "تتبع الحركة",
    Component: ({ texts }) => (
      <>
        <Footage media={fabric} startAt={7.55} camera={trackCamera} />
        <TrackedCallout track={track} media={fabric} startAt={7.55} camera={trackCamera} label={texts.detail} />
      </>
    ),
    cues: () => [{ sound: "click", at: 10, volume: 0.8 }, { sound: "click", at: 26, volume: 0.6, playbackRate: 1.3 }],
  },
  {
    id: "SpeedRamp",
    title: "تدرّج السرعة",
    Component: () => (
      <SpeedRamp
        media={fabric}
        startAt={3.0}
        speed={[{ frame: 0, speed: 0.45 }, { frame: 16, speed: 0.45 }, { frame: 30, speed: 4 }, { frame: 42, speed: 0.4 }]}
        camera={[{ frame: 0, zoom: 1.1, x: 0.45, y: 0.35 }, { frame: 70, zoom: 1.02, x: 0.5, y: 0.35 }]}
      />
    ),
    cues: () => [{ sound: "whoosh", at: 30, playbackRate: 0.85 }],
  },
  {
    id: "MotionBlur",
    title: "ضبابية الحركة",
    Component: ({ texts, length }) => {
      const cut = Math.round(length * 0.45);
      return (
        <>
          <Whip at={cut - 7} from={<Footage media={fabric} startAt={16.6} camera={still(0.55)} />} to={<Footage media={fabric} startAt={8.0} camera={still(0.5)} />} />
          <Fade />
          <MotionBlur position={(f) => ({ x: (1 - progress(f, cut + 2, 16)) * 1300, y: 0 })}>
            <Block top={1200}><KineticText text={texts.quality} size={110} delay={-60} /></Block>
          </MotionBlur>
        </>
      );
    },
    cues: (n) => [{ sound: "whooshReverse", at: Math.round(n * 0.45) }, { sound: "impact", at: Math.round(n * 0.45) + 8, volume: 0.6 }],
  },
  {
    id: "LightSweep",
    title: "لمعة الضوء",
    Component: () => (
      <>
        <Footage media={fabric} startAt={16.5} camera={[{ frame: 0, zoom: 1.04, x: 0.6, y: 0.4 }, { frame: 80, zoom: 1.16, x: 0.6, y: 0.45 }]} />
        <LightSweep delay={8} duration={46} strength={1} />
      </>
    ),
    cues: () => [{ sound: "fabric", at: 28, volume: 0.6, playbackRate: 0.8 }],
  },
  {
    id: "LogoReveal",
    title: "ظهور الشعار",
    stretch: 1.6,
    Component: ({ texts }) => <LogoReveal cta={texts.cta || undefined} />,
    cues: () => [{ sound: "hit", at: 12 }, { sound: "click", at: 42, volume: 0.4 }],
  },
];

export const sceneLength = (def: SceneDef, seconds: number, fps: number) => Math.round(seconds * (def.stretch ?? 1) * fps);
