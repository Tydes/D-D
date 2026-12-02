/**
 * Terrain: ground painted straight onto the map (grass, water, sand, …), square by square, drawn with
 * soft blended edges under the rooms. It's only a look: it never blocks movement or sight.
 *
 * The textures are drawn by code here (original, nothing copied), like the floor styles in textures.ts.
 */

import { CELL } from "./walls";

export interface TerrainType {
    id: number;
    key: string;
}

/** Ids are stored in the map data (one byte per square): never renumber, only add. */
export const TERRAIN_TYPES: TerrainType[] = [
    { id: 1, key: "grass" },
    { id: 2, key: "long_grass" },
    { id: 3, key: "forest_floor" },
    { id: 4, key: "dirt" },
    { id: 5, key: "mud" },
    { id: 6, key: "sand" },
    { id: 7, key: "gravel" },
    { id: 8, key: "snow" },
    { id: 9, key: "ice" },
    { id: 10, key: "shallow_water" },
    { id: 11, key: "deep_water" },
    { id: 12, key: "cobbles" },
    { id: 13, key: "flagstones" },
    { id: 14, key: "rock" },
    { id: 15, key: "lava" },
    { id: 16, key: "swamp" },
];
export const MAX_TERRAIN = 32;

// ---------------------------------------------------------------- texture helpers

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

function shade(hex: string, amount: number): string {
    const n = Number.parseInt(hex.slice(1), 16);
    const c = (v: number): number => Math.max(0, Math.min(255, Math.round(v + amount)));
    return `rgb(${c((n >> 16) & 255)}, ${c((n >> 8) & 255)}, ${c(n & 255)})`;
}

const TILE = 256;
/** One texture tile covers this many squares */
const TILE_CELLS = 2;

function wrapped(draw: (ox: number, oy: number) => void): void {
    for (const ox of [-TILE, 0, TILE]) for (const oy of [-TILE, 0, TILE]) draw(ox, oy);
}

function blobs(
    ctx: CanvasRenderingContext2D,
    r: () => number,
    count: number,
    minR: number,
    maxR: number,
    colour: (r: () => number) => string,
): void {
    for (let i = 0; i < count; i++) {
        const x = r() * TILE;
        const y = r() * TILE;
        const radius = minR + r() * (maxR - minR);
        const c = colour(r);
        wrapped((ox, oy) => {
            const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, radius);
            g.addColorStop(0, c);
            g.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = g;
            ctx.fillRect(x + ox - radius, y + oy - radius, radius * 2, radius * 2);
        });
    }
}

function speckle(ctx: CanvasRenderingContext2D, r: () => number, count: number, alpha: number, size = 2): void {
    for (let i = 0; i < count; i++) {
        ctx.fillStyle = r() < 0.5 ? `rgba(0,0,0,${alpha * r()})` : `rgba(255,255,255,${alpha * r()})`;
        ctx.fillRect(r() * TILE, r() * TILE, 0.8 + r() * size, 0.8 + r() * size);
    }
}

function blades(
    ctx: CanvasRenderingContext2D,
    r: () => number,
    count: number,
    base: string,
    minLen: number,
    maxLen: number,
): void {
    ctx.lineCap = "round";
    for (let i = 0; i < count; i++) {
        const x = r() * TILE;
        const y = r() * TILE;
        const len = minLen + r() * (maxLen - minLen);
        const lean = (r() - 0.5) * len * 0.7;
        const colour = shade(base, (r() - 0.4) * 60);
        const width = 0.7 + r() * 0.9;
        wrapped((ox, oy) => {
            ctx.strokeStyle = colour;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.moveTo(x + ox, y + oy);
            ctx.lineTo(x + ox + lean, y + oy - len);
            ctx.stroke();
        });
    }
}

function stones(
    ctx: CanvasRenderingContext2D,
    r: () => number,
    count: number,
    minR: number,
    maxR: number,
    base: string,
    spread: number,
): void {
    for (let i = 0; i < count; i++) {
        const x = r() * TILE;
        const y = r() * TILE;
        const rx = minR + r() * (maxR - minR);
        const ry = rx * (0.65 + r() * 0.35);
        const rot = r() * Math.PI;
        const colour = shade(base, (r() - 0.5) * spread);
        wrapped((ox, oy) => {
            ctx.fillStyle = "rgba(0,0,0,0.28)";
            ctx.beginPath();
            ctx.ellipse(x + ox + 1, y + oy + 1.5, rx, ry, rot, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = colour;
            ctx.beginPath();
            ctx.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2);
            ctx.fill();
        });
    }
}

function ripples(ctx: CanvasRenderingContext2D, r: () => number, count: number, colour: string): void {
    ctx.strokeStyle = colour;
    ctx.lineCap = "round";
    for (let i = 0; i < count; i++) {
        const x = r() * TILE;
        const y = r() * TILE;
        const w = 8 + r() * 18;
        const lw = 1 + r() * 1.2;
        wrapped((ox, oy) => {
            ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(x + ox, y + oy);
            ctx.quadraticCurveTo(x + ox + w / 2, y + oy - 4, x + ox + w, y + oy);
            ctx.stroke();
        });
    }
}

function drawTile(key: string): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    canvas.width = TILE;
    canvas.height = TILE;
    const ctx = canvas.getContext("2d")!;
    const r = rng(5000 + TERRAIN_TYPES.findIndex((t) => t.key === key) * 97);
    const fill = (c: string): void => {
        ctx.fillStyle = c;
        ctx.fillRect(0, 0, TILE, TILE);
    };

    switch (key) {
        case "grass":
            fill("#5f8f3e");
            blobs(ctx, r, 30, 15, 55, (rr) =>
                rr() < 0.5 ? `rgba(55,95,30,${0.2 + rr() * 0.2})` : `rgba(140,175,85,${0.15 + rr() * 0.15})`,
            );
            blades(ctx, r, 900, "#4f7d30", 3, 6);
            break;
        case "long_grass":
            fill("#6b8f3a");
            blobs(ctx, r, 24, 15, 50, (rr) => `rgba(150,170,70,${0.15 + rr() * 0.2})`);
            blades(ctx, r, 1300, "#5b7f2c", 6, 12);
            break;
        case "forest_floor":
            fill("#4e4a2e");
            blobs(ctx, r, 40, 10, 40, (rr) =>
                rr() < 0.5 ? `rgba(90,110,40,${0.25 + rr() * 0.2})` : `rgba(120,80,40,${0.2 + rr() * 0.2})`,
            );
            // fallen leaves
            for (let i = 0; i < 160; i++) {
                const x = r() * TILE;
                const y = r() * TILE;
                const c = ["#8a5a24", "#a2702c", "#6d7a2a", "#7b4a1e"][Math.floor(r() * 4)]!;
                const rot = r() * Math.PI;
                wrapped((ox, oy) => {
                    ctx.fillStyle = c;
                    ctx.beginPath();
                    ctx.ellipse(x + ox, y + oy, 3.2, 1.6, rot, 0, Math.PI * 2);
                    ctx.fill();
                });
            }
            speckle(ctx, r, 900, 0.25);
            break;
        case "dirt":
            fill("#8a6a45");
            blobs(ctx, r, 40, 12, 45, (rr) =>
                rr() < 0.5 ? `rgba(90,60,30,${0.2 + rr() * 0.2})` : `rgba(170,140,100,${0.15 + rr() * 0.15})`,
            );
            speckle(ctx, r, 1800, 0.3);
            stones(ctx, r, 12, 1.5, 3, "#9c8a72", 30);
            break;
        case "mud":
            fill("#5b4630");
            blobs(ctx, r, 34, 14, 50, (rr) =>
                rr() < 0.6 ? `rgba(40,28,16,${0.25 + rr() * 0.25})` : `rgba(120,100,70,${0.12 + rr() * 0.12})`,
            );
            // wet shine
            ripples(ctx, r, 30, "rgba(200,190,170,0.18)");
            speckle(ctx, r, 900, 0.2);
            break;
        case "sand":
            fill("#d8c08a");
            blobs(ctx, r, 30, 20, 60, (rr) =>
                rr() < 0.5 ? `rgba(190,160,100,${0.2 + rr() * 0.2})` : `rgba(240,225,180,${0.2 + rr() * 0.2})`,
            );
            ripples(ctx, r, 50, "rgba(160,130,80,0.25)");
            speckle(ctx, r, 2200, 0.18, 1.2);
            break;
        case "gravel":
            fill("#8a857c");
            stones(ctx, r, 420, 1.5, 4, "#a29c90", 60);
            speckle(ctx, r, 1200, 0.25);
            break;
        case "snow":
            fill("#eef3f7");
            blobs(ctx, r, 30, 20, 70, (rr) =>
                rr() < 0.5 ? `rgba(190,205,225,${0.2 + rr() * 0.2})` : `rgba(255,255,255,${0.3 + rr() * 0.3})`,
            );
            speckle(ctx, r, 600, 0.12, 1.5);
            break;
        case "ice":
            fill("#bfdbea");
            blobs(ctx, r, 24, 25, 80, (rr) => `rgba(240,250,255,${0.2 + rr() * 0.25})`);
            ctx.strokeStyle = "rgba(255,255,255,0.55)";
            for (let i = 0; i < 26; i++) {
                const x = r() * TILE;
                const y = r() * TILE;
                const segs = 2 + Math.floor(r() * 3);
                const pts: [number, number][] = [[x, y]];
                for (let s = 0; s < segs; s++) {
                    const [px, py] = pts.at(-1)!;
                    pts.push([px + (r() - 0.5) * 40, py + (r() - 0.5) * 40]);
                }
                const lw = 0.8 + r();
                wrapped((ox, oy) => {
                    ctx.lineWidth = lw;
                    ctx.beginPath();
                    pts.forEach(([px, py], j) =>
                        j === 0 ? ctx.moveTo(px + ox, py + oy) : ctx.lineTo(px + ox, py + oy),
                    );
                    ctx.stroke();
                });
            }
            break;
        case "shallow_water":
            fill("#5fa3c4");
            blobs(ctx, r, 30, 20, 70, (rr) =>
                rr() < 0.5 ? `rgba(60,130,170,${0.2 + rr() * 0.2})` : `rgba(160,210,225,${0.15 + rr() * 0.15})`,
            );
            ripples(ctx, r, 70, "rgba(230,245,255,0.4)");
            break;
        case "deep_water":
            fill("#245a8a");
            blobs(ctx, r, 30, 25, 80, (rr) =>
                rr() < 0.5 ? `rgba(15,45,85,${0.25 + rr() * 0.25})` : `rgba(80,140,190,${0.12 + rr() * 0.12})`,
            );
            ripples(ctx, r, 45, "rgba(200,230,255,0.28)");
            break;
        case "cobbles": {
            fill("#4f4b45");
            // rounded setts in loose rows
            const s = TILE / 10;
            for (let row = 0; row < 10; row++) {
                const off = row % 2 === 0 ? 0 : s / 2;
                for (let col = -1; col < 11; col++) {
                    const x = col * s + off + (r() - 0.5) * 3;
                    const y = row * s + s / 2 + (r() - 0.5) * 3;
                    const c = shade("#8e877b", (r() - 0.5) * 40);
                    wrapped((ox, oy) => {
                        ctx.fillStyle = c;
                        ctx.beginPath();
                        ctx.roundRect(x + ox - s * 0.44, y + oy - s * 0.42, s * 0.88, s * 0.84, s * 0.3);
                        ctx.fill();
                    });
                }
            }
            speckle(ctx, r, 1200, 0.25);
            break;
        }
        case "flagstones": {
            fill("#6b675f");
            const s = TILE / 4;
            for (let row = 0; row < 8; row++) {
                let x = -r() * s;
                const h = s / 2;
                while (x < TILE) {
                    const w = s * (0.5 + r() * 0.7);
                    const c = shade("#a8a296", (r() - 0.5) * 30);
                    const xx = x;
                    wrapped((ox, oy) => {
                        ctx.fillStyle = c;
                        ctx.beginPath();
                        ctx.roundRect(xx + ox + 2, row * h + oy + 2, w - 4, h - 4, 3);
                        ctx.fill();
                    });
                    x += w;
                }
            }
            speckle(ctx, r, 1500, 0.22);
            break;
        }
        case "rock":
            fill("#77736c");
            blobs(ctx, r, 40, 15, 60, (rr) =>
                rr() < 0.5 ? `rgba(50,48,44,${0.2 + rr() * 0.2})` : `rgba(170,166,158,${0.15 + rr() * 0.15})`,
            );
            ctx.strokeStyle = "rgba(30,28,25,0.35)";
            for (let i = 0; i < 18; i++) {
                const x = r() * TILE;
                const y = r() * TILE;
                const len = 15 + r() * 35;
                const a = r() * Math.PI;
                wrapped((ox, oy) => {
                    ctx.lineWidth = 1;
                    ctx.beginPath();
                    ctx.moveTo(x + ox, y + oy);
                    ctx.lineTo(x + ox + Math.cos(a) * len, y + oy + Math.sin(a) * len);
                    ctx.stroke();
                });
            }
            speckle(ctx, r, 2000, 0.3);
            break;
        case "lava":
            fill("#3a1a10");
            blobs(ctx, r, 40, 15, 55, (rr) =>
                rr() < 0.6
                    ? `rgba(255,${90 + Math.floor(rr() * 80)},20,${0.45 + rr() * 0.35})`
                    : `rgba(20,8,4,${0.4 + rr() * 0.3})`,
            );
            ripples(ctx, r, 30, "rgba(255,220,120,0.35)");
            break;
        case "swamp":
            fill("#4a5a34");
            blobs(ctx, r, 34, 15, 55, (rr) =>
                rr() < 0.5 ? `rgba(40,70,60,${0.3 + rr() * 0.25})` : `rgba(110,120,50,${0.2 + rr() * 0.2})`,
            );
            ripples(ctx, r, 25, "rgba(200,220,180,0.2)");
            blades(ctx, r, 260, "#5e6e2c", 4, 9);
            break;
        default:
            fill("#888888");
    }
    return canvas;
}

const tiles = new Map<string, HTMLCanvasElement>();

export function terrainTile(id: number): HTMLCanvasElement | undefined {
    const type = TERRAIN_TYPES.find((t) => t.id === id);
    if (type === undefined) return undefined;
    let tile = tiles.get(type.key);
    if (tile === undefined) {
        tile = drawTile(type.key);
        tiles.set(type.key, tile);
    }
    return tile;
}

/** Small preview for the palette. */
const swatches = new Map<number, string>();
export function terrainSwatch(id: number): string {
    let url = swatches.get(id);
    if (url === undefined) {
        const tile = terrainTile(id);
        if (tile === undefined) return "";
        const c = document.createElement("canvas");
        c.width = 64;
        c.height = 64;
        c.getContext("2d")!.drawImage(tile, 0, 0, TILE / 2, TILE / 2, 0, 0, 64, 64);
        url = c.toDataURL();
        swatches.set(id, url);
    }
    return url;
}

// ---------------------------------------------------------------- drawing
//
// The ground is drawn in 16 x 16 square chunks, each cached as an image. When the terrain changes, only the
// chunks whose squares (or bordering squares) changed are redrawn, so painting stays smooth on big maps.
// Soft edges are cheap: each terrain's shape is drawn small, slightly blurred, then scaled up.

const CHUNK = 16;
/** Pixels per square in the cached images */
const PX = 32;
/** Pixels per square for the small soft-edge mask */
const MASK_PX = 4;

interface ChunkCache {
    signature: string;
    canvas: HTMLCanvasElement | undefined;
}

interface FloorCache {
    version: number;
    chunks: Map<string, ChunkCache>;
}

const caches = new WeakMap<Map<string, number>, FloorCache>();

/**
 * Draw painted ground in world coordinates (the context is already transformed to world space).
 * `terrain` maps "x,y" to a terrain id; `version` changes whenever it does.
 */
export function drawTerrain(ctx: CanvasRenderingContext2D, terrain: Map<string, number>, version: number): void {
    if (terrain.size === 0) return;
    let cache = caches.get(terrain);
    if (cache === undefined) {
        cache = { version: -1, chunks: new Map() };
        caches.set(terrain, cache);
    }
    if (cache.version !== version) {
        updateChunks(cache, terrain);
        cache.version = version;
    }
    const size = CHUNK * CELL;
    for (const [key, chunk] of cache.chunks) {
        if (chunk.canvas === undefined) continue;
        const comma = key.indexOf(",");
        const cx = Number(key.slice(0, comma));
        const cy = Number(key.slice(comma + 1));
        ctx.drawImage(chunk.canvas, cx * size, cy * size, size, size);
    }
}

function updateChunks(cache: FloorCache, terrain: Map<string, number>): void {
    // Which squares each chunk needs: its own plus a one-square border (soft edges cross chunk borders)
    const needs = new Map<string, string[]>();
    for (const [key, id] of terrain) {
        const comma = key.indexOf(",");
        const x = Number(key.slice(0, comma));
        const y = Number(key.slice(comma + 1));
        const entry = `${x},${y}:${id}`;
        const cx0 = Math.floor((x - 1) / CHUNK);
        const cx1 = Math.floor((x + 1) / CHUNK);
        const cy0 = Math.floor((y - 1) / CHUNK);
        const cy1 = Math.floor((y + 1) / CHUNK);
        for (let cy = cy0; cy <= cy1; cy++) {
            for (let cx = cx0; cx <= cx1; cx++) {
                const ck = `${cx},${cy}`;
                let list = needs.get(ck);
                if (list === undefined) needs.set(ck, (list = []));
                list.push(entry);
            }
        }
    }
    // Drop chunks that are now empty
    for (const key of cache.chunks.keys()) if (!needs.has(key)) cache.chunks.delete(key);
    for (const [key, entries] of needs) {
        const signature = entries.toSorted().join(";");
        const existing = cache.chunks.get(key);
        if (existing?.signature === signature) continue;
        const comma = key.indexOf(",");
        cache.chunks.set(key, {
            signature,
            canvas: drawChunk(Number(key.slice(0, comma)), Number(key.slice(comma + 1)), entries),
        });
    }
}

function drawChunk(cx: number, cy: number, entries: string[]): HTMLCanvasElement {
    // Squares by terrain, relative to the chunk's top-left square
    const ox = cx * CHUNK;
    const oy = cy * CHUNK;
    const byType = new Map<number, [number, number][]>();
    for (const entry of entries) {
        const colon = entry.indexOf(":");
        const comma = entry.indexOf(",");
        const x = Number(entry.slice(0, comma)) - ox;
        const y = Number(entry.slice(comma + 1, colon)) - oy;
        const id = Number(entry.slice(colon + 1));
        let list = byType.get(id);
        if (list === undefined) byType.set(id, (list = []));
        list.push([x, y]);
    }
    const W = CHUNK * PX;
    const out = document.createElement("canvas");
    out.width = W;
    out.height = W;
    const octx = out.getContext("2d")!;
    // Working canvases: the layer (full size) and the small mask, both with a one-square margin
    const M = 1;
    const LW = (CHUNK + M * 2) * PX;
    const layer = document.createElement("canvas");
    layer.width = LW;
    layer.height = LW;
    const lctx = layer.getContext("2d")!;
    const MW = (CHUNK + M * 2) * MASK_PX;
    const mask = document.createElement("canvas");
    mask.width = MW;
    mask.height = MW;
    const mctx = mask.getContext("2d")!;

    // Lower ids first, so water and paths sit on top of grass and dirt where they meet
    for (const id of [...byType.keys()].toSorted((a, b) => a - b)) {
        const tile = terrainTile(id);
        if (tile === undefined) continue;
        const cells = byType.get(id)!;
        // Small mask, a little grown and blurred: the soft fringe around the squares
        mctx.clearRect(0, 0, MW, MW);
        mctx.filter = `blur(${MASK_PX * 0.3}px)`;
        mctx.fillStyle = "#000";
        const g = MASK_PX * 0.3;
        for (const [x, y] of cells)
            mctx.fillRect((x + M) * MASK_PX - g, (y + M) * MASK_PX - g, MASK_PX + g * 2, MASK_PX + g * 2);
        mctx.filter = "none";
        lctx.globalCompositeOperation = "source-over";
        lctx.clearRect(0, 0, LW, LW);
        lctx.imageSmoothingEnabled = true;
        lctx.imageSmoothingQuality = "high";
        lctx.drawImage(mask, 0, 0, LW, LW);
        // Solid on the squares themselves, so terrains that meet never leave a see-through seam
        lctx.fillStyle = "#000";
        for (const [x, y] of cells) lctx.fillRect((x + M) * PX, (y + M) * PX, PX, PX);
        // Fill with the texture, lined up with world coordinates so neighbouring chunks match
        const pattern = lctx.createPattern(tile, "repeat");
        if (pattern === null) continue;
        const s = (TILE_CELLS * PX) / TILE;
        pattern.setTransform(new DOMMatrix([s, 0, 0, s, (-ox + M) * PX, (-oy + M) * PX]));
        lctx.globalCompositeOperation = "source-in";
        lctx.fillStyle = pattern;
        lctx.fillRect(0, 0, LW, LW);
        octx.drawImage(layer, M * PX, M * PX, W, W, 0, 0, W, W);
    }
    return out;
}
