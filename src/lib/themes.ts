/**
 * Portal themes. Every user picks their own look; the choice is stored per
 * browser (localStorage) and applied as <html data-theme="…">.
 * All colours live in src/styles.css as CSS-variable overrides per theme.
 */

export type ThemeId =
  | "hsm"
  | "midnight"
  | "liquid-glass"
  | "soft-ui"
  | "neo-brutal"
  | "clay"
  | "plasma"
  | "swiss"
  | "bauhaus"
  | "terminal"
  | "hardware"
  | "retro-os"
  | "sketch"
  | "riso";

export interface PortalTheme {
  id: ThemeId;
  name: string;
  description: string;
  dark: boolean;
  /** [background, surface, primary, accent] used for the picker preview. */
  swatches: [string, string, string, string];
  /** Extra Google Fonts families this theme needs (loaded on demand). */
  fonts?: string;
}

export const DEFAULT_THEME: ThemeId = "hsm";
export const THEME_STORAGE_KEY = "ns-theme";

export const THEMES: PortalTheme[] = [
  {
    id: "hsm",
    name: "HSM Ivory",
    description: "Frosted glass on ivory, navy and gold",
    dark: false,
    swatches: ["#f8f8f6", "#ffffff", "#0e2f5a", "#c79a2d"],
  },
  {
    id: "midnight",
    name: "Midnight Navy",
    description: "Deep navy night mode with gold",
    dark: true,
    swatches: ["#0b1a30", "#132a4a", "#d8ae49", "#7fa6d9"],
  },
  {
    id: "liquid-glass",
    name: "Liquid Glass",
    description: "Thick tinted glass over dark silk, white pills",
    dark: true,
    swatches: ["#1a0f3d", "#3a2a66", "#ffffff", "#ff4fa3"],
    fonts: "family=Outfit:wght@400;500;600;700",
  },
  {
    id: "soft-ui",
    name: "Soft UI",
    description: "One matte material, pressed and extruded, orange",
    dark: false,
    swatches: ["#e6e9f0", "#e6e9f0", "#ff6a3d", "#4b9bff"],
    fonts: "family=Nunito:wght@400;600;700;800",
  },
  {
    id: "neo-brutal",
    name: "Neo-Brutalism",
    description: "4px black borders, hard shadows, acid colours",
    dark: false,
    swatches: ["#f1ecdf", "#ffe600", "#111111", "#ff5fa8"],
    fonts:
      "family=Archivo+Black&family=Space+Grotesk:wght@400;500;700&family=Space+Mono:wght@400;700",
  },
  {
    id: "clay",
    name: "Claymorphism",
    description: "Puffy candy pastels, friendly and round",
    dark: false,
    swatches: ["#efe6ff", "#dfd0ff", "#ff8fb8", "#ffeaae"],
    fonts: "family=Fredoka:wght@400;500;600;700",
  },
  {
    id: "plasma",
    name: "Plasma Glow",
    description: "Near-black console with aurora glows",
    dark: true,
    swatches: ["#050408", "#13121b", "#8f6bff", "#2fe6ff"],
    fonts: "family=Geist:wght@400;500;600&family=Geist+Mono:wght@400;500",
  },
  {
    id: "hardware",
    name: "Skeuomorphic Hardware",
    description: "Cream enamel panels on brushed metal",
    dark: false,
    swatches: ["#121214", "#efe9db", "#ff5a1f", "#45f58a"],
    fonts: "family=Barlow+Condensed:wght@400;500;600;700&family=Share+Tech+Mono",
  },
  {
    id: "retro-os",
    name: "Retro OS · 1-bit",
    description: "Black and white 1980s desktop, pixel type",
    dark: false,
    swatches: ["#7f7f7f", "#ffffff", "#000000", "#ffffff"],
    fonts: "family=VT323&family=Pixelify+Sans:wght@400;600&family=Silkscreen",
  },
  {
    id: "sketch",
    name: "Hand-drawn Sketch",
    description: "Dot-grid notebook, ink outlines, sticky notes",
    dark: false,
    swatches: ["#f4eedc", "#fffdf4", "#2a2833", "#ffe25a"],
    fonts: "family=Patrick+Hand&family=Architects+Daughter&family=Caveat:wght@600;700",
  },
  {
    id: "bauhaus",
    name: "Bauhaus Geometric",
    description: "Flat red, yellow, blue and black on cream",
    dark: false,
    swatches: ["#e3d6b8", "#1d4c9f", "#dd3a1f", "#f4b61a"],
    fonts: "family=Jost:wght@400;500;600;700",
  },
  {
    id: "terminal",
    name: "CRT Terminal",
    description: "Phosphor green on black, scanlines",
    dark: true,
    swatches: ["#041108", "#06170b", "#3dff7a", "#ffb52e"],
    fonts: "family=VT323",
  },
  {
    id: "swiss",
    name: "Swiss Editorial",
    description: "Printed magazine: serif, hairlines, signal red",
    dark: false,
    swatches: ["#f2eee4", "#f2eee4", "#15130f", "#e3251b"],
    fonts:
      "family=Instrument+Serif:ital@0;1&family=Inter+Tight:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500",
  },
  {
    id: "riso",
    name: "Risograph Print",
    description: "Fluoro pink, federal blue, sunflower overprint",
    dark: false,
    swatches: ["#e7dcc3", "#f3ead6", "#1e30a4", "#ff4fa8"],
    fonts: "family=Anton&family=DM+Sans:wght@400;500;700&family=DM+Mono:wght@400;500",
  },
];

const FALLBACK_THEME: PortalTheme = THEMES[0] as PortalTheme;

export function getTheme(id: ThemeId): PortalTheme {
  return THEMES.find((t) => t.id === id) ?? FALLBACK_THEME;
}

export function isThemeId(v: unknown): v is ThemeId {
  return typeof v === "string" && THEMES.some((t) => t.id === v);
}

export function getStoredTheme(): ThemeId {
  try {
    const v = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemeId(v) ? v : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

function ensureFonts(theme: PortalTheme) {
  if (!theme.fonts) return;
  const id = `ns-font-${theme.id}`;
  if (document.getElementById(id)) return;
  const link = document.createElement("link");
  link.id = id;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?${theme.fonts}&display=swap`;
  document.head.appendChild(link);
}

export function applyTheme(id: ThemeId) {
  const theme = THEMES.find((t) => t.id === id) ?? FALLBACK_THEME;
  const root = document.documentElement;
  if (theme.id === DEFAULT_THEME) delete root.dataset["theme"];
  else root.dataset["theme"] = theme.id;
  root.classList.toggle("dark", theme.dark);
  root.style.colorScheme = theme.dark ? "dark" : "light";
  ensureFonts(theme);
}

export function setTheme(id: ThemeId) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, id);
  } catch {
    /* storage blocked: theme still applies for this visit */
  }
  applyTheme(id);
  window.dispatchEvent(new CustomEvent("ns-theme-change", { detail: id }));
}

/**
 * Inline <head> script: applies the stored theme before first paint so there is
 * no flash of the default theme. Keep in sync with THEMES (ids + dark + fonts).
 */
export const THEME_BOOT_SCRIPT = `(function(){try{var t=${JSON.stringify(
  Object.fromEntries(THEMES.map((t) => [t.id, [t.dark ? 1 : 0, t.fonts ?? ""]])),
)};var k=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(!k||!t[k]||k===${JSON.stringify(
  DEFAULT_THEME,
)})return;var r=document.documentElement;r.dataset.theme=k;if(t[k][0]){r.classList.add("dark");r.style.colorScheme="dark";}if(t[k][1]){var l=document.createElement("link");l.id="ns-font-"+k;l.rel="stylesheet";l.href="https://fonts.googleapis.com/css2?"+t[k][1]+"&display=swap";document.head.appendChild(l);}}catch(e){}})();`;
