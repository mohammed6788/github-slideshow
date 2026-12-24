/** Splits Arabic into animatable letters that still render joined (zero-width joiners between connected letters). */
const ZWJ = "\u200D";
const RIGHT_JOINING = /[\u0622-\u0625\u0627\u0629\u062F-\u0632\u0648\u0671-\u0673\u0675-\u0677\u0688-\u0699\u06C0\u06C3-\u06CB\u06CD\u06CF\u06D2\u06D3\u06D5]/;
const LETTER = /[\u0620-\u064A\u066E-\u06D3\u06D5\u06FA-\u06FC\u06FF]/;
const LTR_RUN = /^[0-9\u0660-\u0669\u06F0-\u06F9A-Za-z\u066B\u066C.,:%]+$/;
const isMark = (c: string) => /\p{Mn}/u.test(c);
const strip = (u: string) => [...u].filter((c) => !isMark(c) && c !== ZWJ).join("");
const first = (u: string) => strip(u)[0] ?? "";
const last = (u: string) => strip(u).slice(-1);
const joinsPrev = (u: string) => LETTER.test(first(u)) && first(u) !== "\u0621";
const joinsNext = (u: string) => LETTER.test(last(u)) && last(u) !== "\u0621" && !RIGHT_JOINING.test(last(u));

export const splitArabicLetters = (text: string): string[] => {
  const g: string[] = [];
  for (const ch of text) {
    if (isMark(ch) && g.length > 0) g[g.length - 1] += ch;
    else g.push(ch);
  }
  const units: string[] = [];
  for (let i = 0; i < g.length; i++) {
    if (LTR_RUN.test(g[i])) {
      let run = g[i];
      while (g[i + 1] && LTR_RUN.test(g[i + 1])) run += g[++i];
      units.push(run);
    } else if (first(g[i]) === "\u0644" && /[\u0622\u0623\u0625\u0627]/.test(first(g[i + 1] ?? ""))) {
      units.push(g[i] + g[++i]);
    } else units.push(g[i]);
  }
  return units.map((u, i) => {
    const before = i > 0 && joinsNext(units[i - 1]) && joinsPrev(u) ? ZWJ : "";
    const after = i < units.length - 1 && joinsNext(u) && joinsPrev(units[i + 1]) ? ZWJ : "";
    return before + u + after;
  });
};
