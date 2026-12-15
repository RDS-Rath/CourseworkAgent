import { useSyncExternalStore } from "react";
import { DEFAULT_ACCENT } from "./state";
import type { Appearance, FontSize } from "./types";

type Rgb = readonly [number, number, number];

export const ACCENT_PRESETS: readonly { name: string; value: string }[] = [
  { name: "Purple", value: DEFAULT_ACCENT },
  { name: "Blue", value: "#2563c9" },
  { name: "Teal", value: "#0f7a72" },
  { name: "Green", value: "#2e7d32" },
  { name: "Amber", value: "#b45309" },
  { name: "Red", value: "#c0392b" },
  { name: "Rose", value: "#c2255c" },
  { name: "Slate", value: "#4a5568" },
];

export const FONT_SIZES: readonly { value: FontSize; label: string; scale: number }[] = [
  { value: "small", label: "Small", scale: 0.9 },
  { value: "default", label: "Default", scale: 1 },
  { value: "large", label: "Large", scale: 1.15 },
  { value: "xlarge", label: "Extra large", scale: 1.3 },
];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const LIGHT_SURFACE: Rgb = [255, 255, 255];
const DARK_SURFACE: Rgb = [31, 30, 38];
const TEXT_CONTRAST = 4.6;
const STRONG_CONTRAST = 6;
const EDGE_CONTRAST = 2;
const STEPS = 25;

export function normaliseHex(value: string): string | null {
  const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value.trim());
  if (!match) return null;
  const digits = match[1].toLowerCase();
  return `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
}

function parse(hex: string): Rgb {
  const value = parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [
    from[0] + (to[0] - from[0]) * amount,
    from[1] + (to[1] - from[1]) * amount,
    from[2] + (to[2] - from[2]) * amount,
  ];
}

function linear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(rgb: Rgb): number {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}

function contrast(a: Rgb, b: Rgb): number {
  const first = luminance(a);
  const second = luminance(b);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

function reach(color: Rgb, background: Rgb, toward: Rgb, target: number): Rgb {
  for (let step = 0; step < STEPS; step += 1) {
    const candidate = mix(color, toward, step / STEPS);
    if (contrast(candidate, background) >= target) return candidate;
  }
  return toward;
}

function onColor(fill: Rgb): Rgb {
  return contrast(WHITE, fill) >= 4.5 ? WHITE : BLACK;
}

export function readableOn(hex: string): string {
  return toHex(onColor(parse(normaliseHex(hex) ?? DEFAULT_ACCENT)));
}

export function accentVars(accentHex: string, dark: boolean): Record<string, string> {
  const accent = parse(normaliseHex(accentHex) ?? DEFAULT_ACCENT);
  const surface = dark ? DARK_SURFACE : LIGHT_SURFACE;
  const far = dark ? WHITE : BLACK;
  const base = reach(accent, surface, far, TEXT_CONTRAST);
  const selected = mix(surface, base, dark ? 0.24 : 0.16);
  const ink = reach(base, selected, far, TEXT_CONTRAST);
  const onAccent = onColor(accent);
  const shade = onAccent === WHITE ? BLACK : WHITE;
  const ring = base.map((channel) => Math.round(channel)).join(", ");

  return {
    "--accent": toHex(accent),
    "--accent-hover": toHex(mix(accent, shade, 0.12)),
    "--accent-active": toHex(mix(accent, shade, 0.24)),
    "--on-accent": toHex(onAccent),
    "--accent-edge": contrast(accent, surface) >= EDGE_CONTRAST ? "transparent" : toHex(ink),
    "--purple": toHex(ink),
    "--accent-strong": toHex(reach(ink, selected, far, STRONG_CONTRAST)),
    "--purple-tint": toHex(mix(surface, base, dark ? 0.16 : 0.09)),
    "--purple-ring": `rgba(${ring}, 0.3)`,
    "--note-border": toHex(mix(surface, base, dark ? 0.3 : 0.2)),
    "--rail-bg": toHex(mix(surface, base, dark ? 0.05 : 0.045)),
    "--rail-hover": toHex(mix(surface, base, dark ? 0.12 : 0.1)),
    "--rail-selected": toHex(selected),
    "--rail-guide": toHex(mix(surface, base, dark ? 0.26 : 0.22)),
  };
}

export function applyAppearance(appearance: Appearance, systemDark: boolean): void {
  const dark = appearance.theme === "dark" || (appearance.theme === "system" && systemDark);
  const scale = FONT_SIZES.find((size) => size.value === appearance.fontSize)?.scale ?? 1;
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  for (const [name, value] of Object.entries(accentVars(appearance.accent, dark))) {
    root.style.setProperty(name, value);
  }
  root.style.setProperty("--read-scale", String(scale));
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeSystemDark(onChange: () => void): () => void {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function systemDarkSnapshot(): boolean {
  return window.matchMedia(DARK_QUERY).matches;
}

export function useSystemDark(): boolean {
  return useSyncExternalStore(subscribeSystemDark, systemDarkSnapshot);
}
