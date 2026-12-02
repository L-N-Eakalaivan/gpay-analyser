/**
 * Design tokens mirrored from the desktop app (`desktop/src/index.css`).
 *
 * The desktop uses the shadcn/ui convention: neutral "zinc" surfaces, hairline
 * borders, flat fills and a monochrome `primary` (near-white in dark mode,
 * near-black in light). Keeping the same channel values here means both apps
 * look like one product; the HSL channels are converted to hex because React
 * Native styles want concrete colours.
 */

/** `hsl(h s% l%)` -> `#rrggbb`. Channels are given exactly as shadcn writes them. */
function hsl(h: number, s: number, l: number): string {
  const sat = s / 100;
  const light = l / 100;
  const chroma = (1 - Math.abs(2 * light - 1)) * sat;
  const sector = (((h % 360) + 360) % 360) / 60;
  const second = chroma * (1 - Math.abs((sector % 2) - 1));
  const [r1, g1, b1] =
    sector < 1
      ? [chroma, second, 0]
      : sector < 2
        ? [second, chroma, 0]
        : sector < 3
          ? [0, chroma, second]
          : sector < 4
            ? [0, second, chroma]
            : sector < 5
              ? [second, 0, chroma]
              : [chroma, 0, second];
  const m = light - chroma / 2;
  const toHex = (value: number) =>
    Math.round(Math.min(255, Math.max(0, (value + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`;
}

/** `hsl(... / alpha)` -> `rgba(...)`. */
function hsla(h: number, s: number, l: number, alpha: number): string {
  const base = hsl(h, s, l);
  const r = parseInt(base.slice(1, 3), 16);
  const g = parseInt(base.slice(3, 5), 16);
  const b = parseInt(base.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export interface Palette {
  mode: 'dark' | 'light';
  /** `--background` */
  bg: string;
  /** `--card` */
  surface: string;
  /** `--surface-2` */
  surfaceAlt: string;
  /** `--surface-3` */
  surfaceAlt2: string;
  /** `--border` */
  border: string;
  /** `--border-strong` */
  borderStrong: string;
  /** `--foreground` */
  text: string;
  /** `--foreground` at 76%, used for dense secondary rows */
  textDim: string;
  /** `--muted-foreground` */
  muted: string;
  /** `--primary` — monochrome, never a hue */
  accent: string;
  /** `--primary-foreground` — readable on `accent` */
  accentFg: string;
  /** `--primary` at 12% */
  accentSoft: string;
  /** `--success` */
  positive: string;
  /** `--destructive` */
  negative: string;
  /** `--warning` */
  warning: string;
  chartGrid: string;
  /** modal backdrop */
  overlay: string;
  /** `--chart-1` … `--chart-5`, light to dark within the theme */
  chart: string[];
}

export const darkPalette: Palette = {
  mode: 'dark',
  bg: hsl(240, 10, 3.9),
  surface: hsl(240, 10, 5.5),
  surfaceAlt: hsl(240, 5, 9.5),
  surfaceAlt2: hsl(240, 4, 16),
  border: hsl(240, 3.7, 15.9),
  borderStrong: hsl(240, 4, 24),
  text: hsl(0, 0, 98),
  textDim: hsla(0, 0, 98, 0.76),
  muted: hsl(240, 5, 64.9),
  accent: hsl(0, 0, 98),
  accentFg: hsl(240, 5.9, 10),
  accentSoft: hsla(0, 0, 98, 0.12),
  positive: hsl(142, 60, 55),
  negative: hsl(0, 84, 60),
  warning: hsl(38, 90, 62),
  chartGrid: hsla(240, 3.7, 15.9, 0.9),
  overlay: hsla(240, 10, 3.9, 0.72),
  chart: [hsl(0, 0, 94), hsl(0, 0, 76), hsl(0, 0, 58), hsl(0, 0, 42), hsl(0, 0, 28)],
};

export const lightPalette: Palette = {
  mode: 'light',
  bg: hsl(0, 0, 100),
  surface: hsl(0, 0, 100),
  surfaceAlt: hsl(240, 4.8, 97.6),
  surfaceAlt2: hsl(240, 4.8, 94),
  border: hsl(240, 5.9, 90),
  borderStrong: hsl(240, 5.9, 83),
  text: hsl(240, 10, 3.9),
  textDim: hsla(240, 10, 3.9, 0.76),
  muted: hsl(240, 3.8, 46.1),
  accent: hsl(240, 5.9, 10),
  accentFg: hsl(0, 0, 98),
  accentSoft: hsla(240, 5.9, 10, 0.08),
  positive: hsl(142, 65, 28),
  negative: hsl(0, 72, 45),
  warning: hsl(32, 90, 38),
  chartGrid: hsla(240, 5.9, 90, 0.9),
  overlay: hsla(240, 10, 3.9, 0.45),
  chart: [hsl(240, 6, 12), hsl(240, 5, 30), hsl(240, 4, 48), hsl(240, 4, 66), hsl(240, 5, 82)],
};

/** Neutral stand-ins for user-pickable swatches: the palette stays monochrome. */
export const swatches = [hsl(0, 0, 98), hsl(240, 4, 74), hsl(240, 4, 56), hsl(240, 4, 40), hsl(240, 5, 24)];

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 22,
  xxl: 30,
};

/** Desktop radii: `--radius-sm` 8, `--radius-md` 10, `--radius-lg` 12. */
export const radius = {
  sm: 8,
  md: 10,
  lg: 12,
  pill: 999,
};
