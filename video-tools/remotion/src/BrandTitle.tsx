import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig, Easing} from 'remotion';
export const BrandTitle: React.FC<{title: string; tagline: string}> = ({title, tagline}) => {
  const f = useCurrentFrame(); const {fps} = useVideoConfig();
  const s = spring({frame: f, fps, config: {damping: 14}});
  const line = interpolate(f, [10, 30], [0, 1], {extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
  const tag = interpolate(f, [25, 40], [0, 1], {extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{background: 'radial-gradient(ellipse at 50% 40%, #073070, #00183A 70%)', justifyContent: 'center', alignItems: 'center', direction: 'rtl'}}>
      <div style={{fontFamily: 'sans-serif', fontWeight: 800, fontSize: 150, color: '#E6EBF1', transform: `scale(${0.8 + 0.2 * s})`, opacity: s}}>{title}</div>
      <div style={{height: 4, width: 600 * line, background: 'linear-gradient(90deg,transparent,#5EC8F2,transparent)', margin: '30px 0'}} />
      <div style={{fontFamily: 'sans-serif', fontWeight: 700, fontSize: 64, color: '#5EC8F2', opacity: tag}}>{tagline}</div>
    </AbsoluteFill>
  );
};
