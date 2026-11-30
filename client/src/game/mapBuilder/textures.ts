/**
 * Procedural textures for the Map Builder: floors, backgrounds and walls.
 *
 * All original, drawn with canvas code at runtime (no image files, no third-party art).
 * Every texture uses a fixed random seed, so every player sees exactly the same pattern.
 * Tiles wrap seamlessly, and patterns are built in world units so they line up with the grid
 * and scale with zoom.
 */

import { CELL } from "./walls";

export type FloorStyle = "plain" | "stone" | "wood" | "cave" | "brick";
export type BackgroundStyle = "none" | "parchment" | "stone" | "grass" | "water";
export type WallStyle = "plain" | "stone" | "wood" | "cave" | "brick" | "image";
export type WallWidth = "thin" | "medium" | "thick";

/** Cell style byte (stored per cell) <-> floor style. 1 = plain keeps Phase 1 maps looking the same. */
export const FLOOR_STYLES: FloorStyle[] = ["plain", "stone", "wood", "cave", "brick"];
export const BACKGROUND_STYLES: BackgroundStyle[] = ["none", "parchment", "stone", "grass", "water"];
export const WALL_STYLES: WallStyle[] = ["plain", "stone", "wood", "cave", "brick", "image"];
export const WALL_WIDTHS: Record<WallWidth, number> = { thin: 0.14, medium: 0.26, thick: 0.4 }; // in cells

export function styleIdOf(style: FloorStyle): number {
    return FLOOR_STYLES.indexOf(style) + 1;
}

export function floorStyleOf(id: number): FloorStyle {
    return FLOOR_STYLES[id - 1] ?? "plain";
}

export const PLAIN_FLOOR = "#d8cfbd";
export const PLAIN_WALL = "#2b2420";

// ---------------------------------------------------------------- helpers

/** Small deterministic random number generator (mulberry32). */
function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function clamp(v: number): number {
    return Math.max(0, Math.min(255, Math.round(v)));
}

function shade(hex: string, amount: number): string {
    const n = Number.parseInt(hex.slice(1), 16);
    const r = clamp(((n >> 16) & 255) + amount);
    const g = clamp(((n >> 8) & 255) + amount);
    const b = clamp((n & 255) + amount);
    return `rgb(${r}, ${g}, ${b})`;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    return [canvas, canvas.getContext("2d")!];
}

/** Draw something so it wraps around the tile edges (for seamless tiling). */
function wrapped(w: number, h: number, draw: (ox: number, oy: number) => void): void {
    for (const ox of [-w, 0, w]) for (const oy of [-h, 0, h]) draw(ox, oy);
}

function speckle(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    r: () => number,
    count: number,
    alpha: number,
): void {
    for (let i = 0; i < count; i++) {
        ctx.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha * r()})` : `rgba(255,255,255,${alpha * r()})`;
        ctx.fillRect(r() * w, r() * h, 1 + r() * 2.5, 1 + r() * 2.5);
    }
}

function blobs(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    r: () => number,
    count: number,
    minR: number,
    maxR: number,
    colour: (r: () => number) => string,
): void {
    for (let i = 0; i < count; i++) {
        const x = r() * w;
        const y = r() * h;
        const radius = minR + r() * (maxR - minR);
        const c = colour(r);
        wrapped(w, h, (ox, oy) => {
            const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, radius);
            g.addColorStop(0, c);
            g.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = g;
            ctx.fillRect(x + ox - radius, y + oy - radius, radius * 2, radius * 2);
        });
    }
}

// ---------------------------------------------------------------- floor tiles (512 px = 2 cells)

const TILE = 512;
const TILE_CELLS = 2;

function drawFloorTile(style: FloorStyle): HTMLCanvasElement {
    const [canvas, ctx] = makeCanvas(TILE, TILE);
    const r = rng(1000 + FLOOR_STYLES.indexOf(style));
    const cell = TILE / TILE_CELLS;

    if (style === "stone") {
        // Flagstones: rows of slabs with random widths, grey mortar
        ctx.fillStyle = "#5f5c56";
        ctx.fillRect(0, 0, TILE, TILE);
        const rowH = cell / 2;
        for (let y = 0; y < TILE; y += rowH) {
            let x = -r() * cell;
            while (x < TILE) {
                const w = cell * (0.45 + r() * 0.6);
                const base = shade("#9b978e", (r() - 0.5) * 26);
                wrapped(TILE, TILE, (ox, oy) => {
                    ctx.fillStyle = base;
                    ctx.fillRect(x + ox + 3, y + oy + 3, w - 6, rowH - 6);
                });
                x += w;
            }
        }
        speckle(ctx, TILE, TILE, r, 2600, 0.25);
    } else if (style === "wood") {
        // Planks running left to right, staggered joints, grain lines
        const plankH = cell / 4;
        for (let y = 0; y < TILE; y += plankH) {
            let x = -r() * cell * 2;
            while (x < TILE) {
                const w = cell * (1.2 + r() * 1.3);
                const base = shade("#8b5e34", (r() - 0.5) * 30);
                wrapped(TILE, TILE, (ox, oy) => {
                    ctx.fillStyle = base;
                    ctx.fillRect(x + ox, y + oy, w, plankH);
                    ctx.strokeStyle = "rgba(40, 22, 8, 0.25)";
                    ctx.lineWidth = 1.2;
                    for (let g = 0; g < 4; g++) {
                        const gy = y + oy + plankH * (0.2 + 0.2 * g);
                        ctx.beginPath();
                        ctx.moveTo(x + ox, gy);
                        ctx.bezierCurveTo(x + ox + w / 3, gy + 2, x + ox + (2 * w) / 3, gy - 2, x + ox + w, gy);
                        ctx.stroke();
                    }
                    ctx.fillStyle = "rgba(30, 15, 5, 0.75)";
                    ctx.fillRect(x + ox, y + oy, 2, plankH); // joint
                });
                x += w;
            }
            ctx.fillStyle = "rgba(30, 15, 5, 0.7)";
            ctx.fillRect(0, y, TILE, 2); // gap between planks
        }
    } else if (style === "cave") {
        ctx.fillStyle = "#6e665b";
        ctx.fillRect(0, 0, TILE, TILE);
        blobs(ctx, TILE, TILE, r, 70, 20, 90, (rr) =>
            rr() < 0.5 ? `rgba(40, 34, 28, ${0.15 + rr() * 0.2})` : `rgba(160, 150, 130, ${0.1 + rr() * 0.15})`,
        );
        speckle(ctx, TILE, TILE, r, 3500, 0.3);
    } else if (style === "brick") {
        ctx.fillStyle = "#b9ad9b";
        ctx.fillRect(0, 0, TILE, TILE);
        const bw = cell / 2;
        const bh = cell / 4;
        for (let row = 0; row * bh < TILE; row++) {
            const offset = row % 2 === 0 ? 0 : bw / 2;
            for (let x = -bw; x < TILE + bw; x += bw) {
                ctx.fillStyle = shade("#9c4a33", (r() - 0.5) * 34);
                ctx.fillRect(x + offset + 2, row * bh + 2, bw - 4, bh - 4);
            }
        }
        speckle(ctx, TILE, TILE, r, 2000, 0.2);
    } else {
        ctx.fillStyle = PLAIN_FLOOR;
        ctx.fillRect(0, 0, TILE, TILE);
    }
    return canvas;
}

// ---------------------------------------------------------------- backgrounds (512 px = 4 cells)

const BG_TILE_CELLS = 4;

function drawBackgroundTile(style: BackgroundStyle): HTMLCanvasElement {
    const [canvas, ctx] = makeCanvas(TILE, TILE);
    const r = rng(2000 + BACKGROUND_STYLES.indexOf(style));

    if (style === "parchment") {
        ctx.fillStyle = "#eadbb6";
        ctx.fillRect(0, 0, TILE, TILE);
        blobs(ctx, TILE, TILE, r, 40, 40, 160, (rr) => `rgba(150, 110, 60, ${0.04 + rr() * 0.06})`);
        speckle(ctx, TILE, TILE, r, 1800, 0.12);
    } else if (style === "stone") {
        ctx.fillStyle = "#8b8983";
        ctx.fillRect(0, 0, TILE, TILE);
        blobs(ctx, TILE, TILE, r, 60, 20, 80, (rr) =>
            rr() < 0.5 ? `rgba(60, 58, 54, ${0.1 + rr() * 0.15})` : `rgba(190, 188, 180, ${0.08 + rr() * 0.1})`,
        );
        speckle(ctx, TILE, TILE, r, 4000, 0.3);
    } else if (style === "grass") {
        ctx.fillStyle = "#5d8c3c";
        ctx.fillRect(0, 0, TILE, TILE);
        blobs(ctx, TILE, TILE, r, 40, 30, 110, (rr) =>
            rr() < 0.5 ? `rgba(60, 100, 30, ${0.2 + rr() * 0.2})` : `rgba(130, 170, 80, ${0.15 + rr() * 0.15})`,
        );
        ctx.lineCap = "round";
        for (let i = 0; i < 2200; i++) {
            const x = r() * TILE;
            const y = r() * TILE;
            const len = 5 + r() * 9;
            const lean = (r() - 0.5) * 6;
            const colour = shade("#4f7d30", (r() - 0.4) * 60);
            ctx.lineWidth = 1 + r() * 1.2;
            wrapped(TILE, TILE, (ox, oy) => {
                ctx.strokeStyle = colour;
                ctx.beginPath();
                ctx.moveTo(x + ox, y + oy);
                ctx.lineTo(x + ox + lean, y + oy - len);
                ctx.stroke();
            });
        }
    } else if (style === "water") {
        ctx.fillStyle = "#3a78ad";
        ctx.fillRect(0, 0, TILE, TILE);
        blobs(ctx, TILE, TILE, r, 30, 50, 160, (rr) =>
            rr() < 0.5 ? `rgba(20, 60, 110, ${0.15 + rr() * 0.2})` : `rgba(110, 170, 220, ${0.1 + rr() * 0.15})`,
        );
        ctx.strokeStyle = "rgba(220, 240, 255, 0.35)";
        ctx.lineCap = "round";
        for (let i = 0; i < 90; i++) {
            const x = r() * TILE;
            const y = r() * TILE;
            const w = 14 + r() * 26;
            ctx.lineWidth = 1.5 + r() * 1.5;
            wrapped(TILE, TILE, (ox, oy) => {
                ctx.beginPath();
                ctx.moveTo(x + ox, y + oy);
                ctx.quadraticCurveTo(x + ox + w / 2, y + oy - 6, x + ox + w, y + oy);
                ctx.stroke();
            });
        }
    }
    return canvas;
}

// ---------------------------------------------------------------- wall strips (512 x 128 = 4 x 1 wall thickness)

const STRIP_W = 512;
const STRIP_H = 128;

function drawWallStrip(style: WallStyle): HTMLCanvasElement {
    const [canvas, ctx] = makeCanvas(STRIP_W, STRIP_H);
    const r = rng(3000 + WALL_STYLES.indexOf(style));
    const wrapX = (draw: (ox: number) => void): void => {
        for (const ox of [-STRIP_W, 0, STRIP_W]) draw(ox);
    };

    if (style === "stone") {
        ctx.fillStyle = "#3d3a36";
        ctx.fillRect(0, 0, STRIP_W, STRIP_H);
        for (let row = 0; row < 2; row++) {
            let x = row === 0 ? 0 : -64;
            while (x < STRIP_W) {
                const w = 90 + r() * 70;
                const c = shade("#8a867d", (r() - 0.5) * 30);
                wrapX((ox) => {
                    ctx.fillStyle = c;
                    ctx.fillRect(x + ox + 3, row * 64 + 3, w - 6, 58);
                });
                x += w;
            }
        }
        speckle(ctx, STRIP_W, STRIP_H, r, 1500, 0.3);
    } else if (style === "brick") {
        ctx.fillStyle = "#a99c88";
        ctx.fillRect(0, 0, STRIP_W, STRIP_H);
        for (let row = 0; row < 4; row++) {
            const offset = row % 2 === 0 ? 0 : 32;
            for (let x = -64; x < STRIP_W + 64; x += 64) {
                ctx.fillStyle = shade("#8f412c", (r() - 0.5) * 30);
                ctx.fillRect(x + offset + 2, row * 32 + 2, 60, 28);
            }
        }
    } else if (style === "wood") {
        for (let row = 0; row < 4; row++) {
            ctx.fillStyle = shade("#6e4a2a", (r() - 0.5) * 30);
            ctx.fillRect(0, row * 32, STRIP_W, 32);
            ctx.strokeStyle = "rgba(30, 15, 5, 0.35)";
            ctx.lineWidth = 1.5;
            for (let g = 0; g < 3; g++) {
                const gy = row * 32 + 8 + g * 8;
                ctx.beginPath();
                ctx.moveTo(0, gy);
                for (let x = 0; x <= STRIP_W; x += 64) ctx.lineTo(x, gy + (r() - 0.5) * 3);
                ctx.stroke();
            }
            ctx.fillStyle = "rgba(25, 12, 4, 0.8)";
            ctx.fillRect(0, row * 32, STRIP_W, 2);
        }
        ctx.fillStyle = "#3a2615";
        ctx.fillRect(0, 0, STRIP_W, 5);
        ctx.fillRect(0, STRIP_H - 5, STRIP_W, 5);
    } else if (style === "cave") {
        ctx.fillStyle = "#3b352f";
        ctx.fillRect(0, 0, STRIP_W, STRIP_H);
        for (let i = 0; i < 60; i++) {
            const x = r() * STRIP_W;
            const y = r() * STRIP_H;
            const rad = 10 + r() * 30;
            const c = r() < 0.5 ? `rgba(20, 16, 12, ${0.3 + r() * 0.3})` : `rgba(110, 100, 88, ${0.2 + r() * 0.3})`;
            wrapX((ox) => {
                const g = ctx.createRadialGradient(x + ox, y, 0, x + ox, y, rad);
                g.addColorStop(0, c);
                g.addColorStop(1, "rgba(0,0,0,0)");
                ctx.fillStyle = g;
                ctx.fillRect(x + ox - rad, y - rad, rad * 2, rad * 2);
            });
        }
        speckle(ctx, STRIP_W, STRIP_H, r, 1200, 0.35);
    } else {
        ctx.fillStyle = PLAIN_WALL;
        ctx.fillRect(0, 0, STRIP_W, STRIP_H);
    }
    return canvas;
}

// ---------------------------------------------------------------- caches and patterns

const floorTiles = new Map<FloorStyle, HTMLCanvasElement>();
const backgroundTiles = new Map<BackgroundStyle, HTMLCanvasElement>();
const wallStrips = new Map<WallStyle, HTMLCanvasElement>();

function floorTile(style: FloorStyle): HTMLCanvasElement {
    let tile = floorTiles.get(style);
    if (tile === undefined) {
        tile = drawFloorTile(style);
        floorTiles.set(style, tile);
    }
    return tile;
}

function backgroundTile(style: BackgroundStyle): HTMLCanvasElement {
    let tile = backgroundTiles.get(style);
    if (tile === undefined) {
        tile = drawBackgroundTile(style);
        backgroundTiles.set(style, tile);
    }
    return tile;
}

function wallStrip(style: WallStyle): HTMLCanvasElement {
    let strip = wallStrips.get(style);
    if (strip === undefined) {
        strip = drawWallStrip(style);
        wallStrips.set(style, strip);
    }
    return strip;
}

/** A floor pattern in world units (use while the context is transformed to world space). */
export function floorPattern(ctx: CanvasRenderingContext2D, style: FloorStyle): CanvasPattern | string {
    if (style === "plain") return PLAIN_FLOOR;
    const pattern = ctx.createPattern(floorTile(style), "repeat");
    if (pattern === null) return PLAIN_FLOOR;
    const s = (TILE_CELLS * CELL) / TILE;
    pattern.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
    return pattern;
}

export function backgroundPattern(ctx: CanvasRenderingContext2D, style: BackgroundStyle): CanvasPattern | null {
    if (style === "none") return null;
    const pattern = ctx.createPattern(backgroundTile(style), "repeat");
    if (pattern === null) return null;
    const s = (BG_TILE_CELLS * CELL) / TILE;
    pattern.setTransform(new DOMMatrix([s, 0, 0, s, 0, 0]));
    return pattern;
}

/**
 * A wall pattern for a wall segment drawn as a rectangle from (0, -width/2) along +x
 * (the caller rotates the context to the segment). The strip runs along the wall.
 */
export function wallPattern(
    ctx: CanvasRenderingContext2D,
    style: WallStyle,
    widthWorld: number,
    image?: HTMLImageElement,
): CanvasPattern | string {
    const source = style === "image" ? image : wallStrip(style);
    if (style === "plain" || source === undefined || (source instanceof HTMLImageElement && !source.complete)) {
        return PLAIN_WALL;
    }
    const pattern = ctx.createPattern(source, "repeat");
    if (pattern === null) return PLAIN_WALL;
    const h = source instanceof HTMLImageElement ? source.naturalHeight : STRIP_H;
    if (h <= 0) return PLAIN_WALL;
    const s = widthWorld / h;
    pattern.setTransform(new DOMMatrix([s, 0, 0, s, 0, -widthWorld / 2]));
    return pattern;
}

/** Small preview images for the toolbar. */
const swatchCache = new Map<string, string>();

export function swatch(kind: "floor" | "background" | "wall", style: string): string {
    const key = `${kind}:${style}`;
    const cached = swatchCache.get(key);
    if (cached !== undefined) return cached;
    const [canvas, ctx] = makeCanvas(48, 48);
    if (kind === "floor") {
        ctx.drawImage(floorTile(style as FloorStyle), 0, 0, TILE / 2, TILE / 2, 0, 0, 48, 48);
    } else if (kind === "background") {
        if (style === "none") {
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(0, 0, 48, 48);
            ctx.strokeStyle = "#c33";
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.moveTo(6, 42);
            ctx.lineTo(42, 6);
            ctx.stroke();
        } else {
            ctx.drawImage(backgroundTile(style as BackgroundStyle), 0, 0, TILE / 2, TILE / 2, 0, 0, 48, 48);
        }
    } else {
        ctx.fillStyle = "#e8e2d6";
        ctx.fillRect(0, 0, 48, 48);
        if (style !== "image") ctx.drawImage(wallStrip(style as WallStyle), 0, 0, STRIP_W / 2, STRIP_H, 0, 14, 96, 20);
    }
    const url = canvas.toDataURL();
    swatchCache.set(key, url);
    return url;
}
