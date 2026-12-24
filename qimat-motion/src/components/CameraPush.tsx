import React from "react";
import type { EaseName } from "../brand/tokens";
import type { CameraState } from "../lib/camera";
import { Footage, type FootageProps } from "./Footage";

type Props = Omit<FootageProps, "camera"> & {
  from: CameraState;
  to: CameraState;
  /** Frame the move starts and how long it takes. */
  delay?: number;
  duration: number;
  ease?: EaseName;
};

/** One motivated camera move: push in, pull out or pan between two framings. */
export const CameraPush: React.FC<Props> = ({ from, to, delay = 0, duration, ease = "inOut", ...footage }) => (
  <Footage {...footage} camera={[{ ...from, frame: delay }, { ...to, frame: delay + duration, ease }]} />
);
