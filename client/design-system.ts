import type { PluginSurfaceProps } from "@getpaseo/plugin/client";

export type Colors = PluginSurfaceProps["theme"]["colors"];

/** Logical points. See docs/design-system.md before changing these values. */
export const tokens = {
  type: { small: [12, 16], read: [12, 18], body: [14, 20], lg: [16, 22], xl: [18, 26], title: [20, 28], display: [22, 30] },
  space: { xs: 4, sm: 8, md: 12, lg: 16, section: 24 },
  radius: { control: 6, field: 8, card: 8, lane: 5, detail: 12, menu: 12 },
  card: {
    pointer: { horizontal: 12, top: 10, bottom: 12, gap: 10 },
    compact: { horizontal: 14, top: 12, bottom: 14, gap: 12 },
  },
  lane: { min: 260, width: 300, max: 340, gap: 8, cardGap: 12, inset: 12 },
  detail: { width: 380, min: 260, max: 800, gap: 12, lanesMin: 612, inline: 1020, floatBelow: 996, floating: 784, sheetBelow: 760,
    tablet: { width: 340, min: 210, max: 480, inset: 48, typeScale: .9 } },
  sheet: { half: 0.58, fullGap: 8, handleWidth: 32, handleHeight: 3, dragDistance: 64, flick: 0.5 },
  control: { pointer: 28, small: 26, touch: 44, icon: 16, iconSmall: 13, iconTouch: 18, field: 44, maxFormWidth: 740 },
  operations: { width: 440, maxHeight: 480, inset: 8 },
  confirmation: { width: 480, inset: 16, maxHeightRatio: .85 },
  motion: { enter: 200, leave: 120, sheet: 240, reorder: 240, crossLane: 300, hover: 120, longPress: 450, hint: 400, offset: 24 },
} as const;

function rgb(color: string): number[] | null {
  const hex = color.replace(/^#/, "");
  if (/^[\da-f]{3,4}$/i.test(hex)) return hex.slice(0, 3).split("").map((part) => parseInt(part + part, 16));
  if (/^[\da-f]{6}([\da-f]{2})?$/i.test(hex)) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const match = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  return match ? match.slice(1).map(Number) : null;
}

export function mix(from: string, to: string, amount: number): string {
  const a = rgb(from), b = rgb(to);
  if (!a || !b) return from;
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * amount)).join(", ")})`;
}

export function isDark(color: string): boolean {
  const value = rgb(color);
  return value ? (value[0] * .2126 + value[1] * .7152 + value[2] * .0722) / 255 < .5 : false;
}

export function palette(c: Colors) {
  const dark = isDark(c.surface0);
  const card = dark ? c.surface2 : c.surface0;
  return {
    dark, page: c.surface0, lane: dark ? c.surface1 : mix(c.surface1, c.surface2, .5), card,
    border: c.border, text: c.foreground, muted: c.foregroundMuted,
    hover: mix(card, c.foreground, .05), press: mix(card, c.foreground, .08),
    selected: mix(card, c.accent, dark ? .10 : .07), selectedBorder: mix(c.border, c.accent, .45),
    highlight: mix(card, c.accent, dark ? .12 : .08),
    failed: mix(card, c.statusDanger, dark ? .08 : .05), failedBorder: mix(c.border, c.statusDanger, dark ? .40 : .35),
    pill: mix(card, c.foreground, dark ? .06 : .035),
    stage: { backlog: c.foregroundMuted, pending: dark ? "#9aaabd" : "#667a93", in_progress: dark ? "#5caaf6" : "#268ae0", done: c.statusSuccess, canceled: c.foregroundMuted },
    shadow: { color: "#000", opacity: dark ? .18 : .06, raisedOpacity: dark ? .38 : .14 },
  };
}
