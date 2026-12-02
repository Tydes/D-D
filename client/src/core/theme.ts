// Colour themes for the app chrome (toolbars, panels, dialogs).
//
// Each theme is a small set of colours that are written to CSS custom
// properties on <html>. Components use the variables (var(--pa-panel), …)
// instead of hard-coded colours, so switching theme is instant and needs no
// reload. The choice is personal, so it's saved in this browser only.

import { ref } from "vue";

export interface Theme {
    id: string;
    name: string;
    description: string;
    dark: boolean;
    colours: {
        /** Page / map surround */
        bg: string;
        /** Panels, toolbars and dialogs */
        panel: string;
        /** Main action colour (buttons, selected tool) */
        primary: string;
        /** Text/icons drawn on top of the primary colour */
        onPrimary: string;
        /** Highlights: badges, focus, small accents */
        accent: string;
        /** Accent colour safe to use for text on the panel */
        accentText: string;
        border: string;
        text: string;
        muted: string;
    };
}

export const THEMES: Theme[] = [
    {
        id: "slate",
        name: "Slate",
        description: "Dark slate and navy with soft blue accents (default).",
        dark: true,
        colours: {
            bg: "#0e1420",
            panel: "#161e2c",
            primary: "#5b9dff",
            onPrimary: "#0a1630",
            accent: "#8cc8ff",
            accentText: "#8cc8ff",
            border: "#273246",
            text: "#e4eaf4",
            muted: "#8e9bb2",
        },
    },
    {
        id: "classic",
        name: "Classic",
        description: "The original green, on a dark slate.",
        dark: true,
        colours: {
            bg: "#15171c",
            panel: "#1d2027",
            primary: "#4fbf8b",
            onPrimary: "#10251a",
            accent: "#f0d58c",
            accentText: "#f0d58c",
            border: "#2f333c",
            text: "#e6e8ec",
            muted: "#9ba2ae",
        },
    },
    {
        id: "oceanic",
        name: "Oceanic Calm",
        description: "Deep blue, calm and focused.",
        dark: true,
        colours: {
            bg: "#101B2D",
            panel: "#17263D",
            primary: "#38BDF8",
            onPrimary: "#082032",
            accent: "#2DD4BF",
            accentText: "#2DD4BF",
            border: "#30445C",
            text: "#E2E8F0",
            muted: "#94A3B8",
        },
    },
    {
        id: "forest",
        name: "Forest Grove",
        description: "Mossy greens and warm gold.",
        dark: true,
        colours: {
            bg: "#17231B",
            panel: "#202F24",
            primary: "#A3C96B",
            onPrimary: "#1A2610",
            accent: "#D4A65A",
            accentText: "#D4A65A",
            border: "#3B503A",
            text: "#E5EBDD",
            muted: "#A3B39D",
        },
    },
    {
        id: "sunset",
        name: "Sunset Hearth",
        description: "Firelight oranges, cosy and warm.",
        dark: true,
        colours: {
            bg: "#241A17",
            panel: "#35251F",
            primary: "#F4A261",
            onPrimary: "#2B1708",
            accent: "#E9C46A",
            accentText: "#E9C46A",
            border: "#604536",
            text: "#FCEBDD",
            muted: "#C9AA98",
        },
    },
    {
        id: "midnight",
        name: "Midnight Purple",
        description: "Arcane violet for night sessions.",
        dark: true,
        colours: {
            bg: "#171426",
            panel: "#211C35",
            primary: "#A78BFA",
            onPrimary: "#1B1036",
            accent: "#E879F9",
            accentText: "#E879F9",
            border: "#40365B",
            text: "#EDE9FE",
            muted: "#A9A0C4",
        },
    },
    {
        id: "light",
        name: "Clean Light",
        description: "Bright and clear, for daytime play.",
        dark: false,
        colours: {
            bg: "#F1F5F9",
            panel: "#FFFFFF",
            primary: "#0284C7",
            onPrimary: "#FFFFFF",
            accent: "#14B8A6",
            // The bright teal is too faint as text on white
            accentText: "#0F766E",
            border: "#CBD5E1",
            text: "#172033",
            muted: "#64748B",
        },
    },
    {
        id: "teal",
        name: "Nature Teal",
        description: "Fresh teal with a leafy lime accent.",
        dark: true,
        colours: {
            bg: "#102526",
            panel: "#193536",
            primary: "#2DD4BF",
            onPrimary: "#062421",
            accent: "#84CC16",
            accentText: "#84CC16",
            border: "#315455",
            text: "#E0F2F1",
            muted: "#9ABDBC",
        },
    },
];

export const DEFAULT_THEME = "slate";
const STORAGE_KEY = "pa-theme";

export const activeThemeId = ref(DEFAULT_THEME);

export function getTheme(id: string): Theme {
    return THEMES.find((t) => t.id === id) ?? THEMES[0]!;
}

function isLight(hex: string): boolean {
    const n = Number.parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return 0.299 * r + 0.587 * g + 0.114 * b > 150;
}

export function applyTheme(id: string): void {
    const theme = getTheme(id);
    const c = theme.colours;
    const root = document.documentElement;
    const vars: Record<string, string> = {
        "--pa-bg": c.bg,
        "--pa-panel": c.panel,
        // A slightly raised surface for inputs, cards and hover states
        "--pa-panel-2": `color-mix(in srgb, ${c.panel} 88%, ${theme.dark ? "#ffffff" : c.border})`,
        "--pa-primary": c.primary,
        "--pa-primary-hover": `color-mix(in srgb, ${c.primary} 85%, ${theme.dark ? "#ffffff" : "#000000"})`,
        "--pa-on-primary": c.onPrimary,
        "--pa-accent": c.accent,
        "--pa-accent-text": c.accentText,
        "--pa-border": c.border,
        "--pa-text": c.text,
        "--pa-muted": c.muted,
        "--pa-selected": `color-mix(in srgb, ${c.primary} 22%, ${c.panel})`,
        // The old tool icons are dark artwork; lighten them on dark panels
        "--pa-icon-filter": theme.dark ? "invert(0.9) hue-rotate(180deg)" : "none",
        "--pa-icon-filter-on-primary": isLight(c.onPrimary) ? "invert(1) brightness(2)" : "none",
        // Applied on themed panels only, so native inputs match without
        // changing the map's surroundings.
        "--pa-color-scheme": theme.dark ? "dark" : "light",
        "--pa-warning-bg": `color-mix(in srgb, ${c.accent} 22%, ${c.panel})`,
    };
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(name, value);
    root.dataset.theme = theme.id;
    activeThemeId.value = theme.id;
}

export function setTheme(id: string): void {
    applyTheme(id);
    try {
        localStorage.setItem(STORAGE_KEY, getTheme(id).id);
    } catch {
        // Storage can be unavailable (private mode); the theme still applies for this visit
    }
}

export function loadTheme(): void {
    let id = DEFAULT_THEME;
    try {
        id = localStorage.getItem(STORAGE_KEY) ?? DEFAULT_THEME;
    } catch {
        // ignore
    }
    applyTheme(id);
}
