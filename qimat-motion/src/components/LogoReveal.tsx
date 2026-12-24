import React from "react";
import { AbsoluteFill, Img, staticFile, useCurrentFrame } from "remotion";
import { useBrand } from "../brand/BrandContext";
import { BRAND, TYPE, WEIGHT } from "../brand/tokens";
import { mix, progress } from "../lib/anim";
import { KineticText } from "../typography/KineticText";
import { LightSweep } from "./LightSweep";

/** Fixed closing rule for every ad: original logo file, then name, then tagline, then an optional call to action. */
export const LogoReveal: React.FC<{ name?: string; tagline?: string; cta?: string; delay?: number }> = ({ name = BRAND.name, tagline = BRAND.tagline, cta, delay = 0 }) => {
  const frame = useCurrentFrame();
  const brand = useBrand();
  const p = progress(frame, delay, 26, "out");
  const cut = -20 + 140 * progress(frame, delay, 24, "inOut");
  const fade = "radial-gradient(closest-side, #000 88%, transparent 100%)";
  return (
    <AbsoluteFill style={{ backgroundColor: brand.navy, alignItems: "center" }}>
      <div style={{ position: "absolute", top: 330, width: 800, height: 800, scale: mix(1.14, 1, p), maskImage: fade }}>
        <div style={{ position: "absolute", inset: 0, clipPath: `polygon(-30% 0, ${cut + 15}% 0, ${cut - 15}% 100%, -30% 100%)` }}>
          <Img src={staticFile(BRAND.logo)} style={{ width: "100%", height: "100%" }} />
        </div>
        <LightSweep delay={delay + 26} duration={34} strength={0.75} width={14} maskSrc={BRAND.logo} />
      </div>
      <div style={{ position: "absolute", top: 1120 }}>
        <KineticText text={name} size={TYPE.title} delay={delay + 16} stagger={5} shadow={false} />
      </div>
      <div style={{ position: "absolute", top: 1306 }}>
        <KineticText text={tagline} size={TYPE.subtitle} weight={WEIGHT.semi} color={brand.sky} delay={delay + 26} shadow={false} />
      </div>
      {cta ? (
        <div style={{ position: "absolute", top: 1440 }}>
          <KineticText text={cta} size={TYPE.label} weight={WEIGHT.regular} delay={delay + 36} shadow={false} />
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
