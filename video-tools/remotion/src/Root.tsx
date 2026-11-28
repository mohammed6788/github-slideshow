import React from 'react';
import {Composition} from 'remotion';
import {BrandTitle} from './BrandTitle';
export const Root: React.FC = () => (
  <Composition id="BrandTitle" component={BrandTitle} durationInFrames={60} fps={30} width={1080} height={1920}
    defaultProps={{title: 'قمة الشياكة', tagline: 'قمة الشياكة… مصدر الأناقة'}} />
);
