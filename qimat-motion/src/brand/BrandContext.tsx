import React, { createContext, useContext } from "react";
import { type BrandColors, defaultColors } from "./tokens";

const Ctx = createContext<BrandColors>(defaultColors);

export const BrandProvider: React.FC<{ colors: BrandColors; children: React.ReactNode }> = ({ colors, children }) => (
  <Ctx.Provider value={colors}>{children}</Ctx.Provider>
);
export const useBrand = () => useContext(Ctx);
