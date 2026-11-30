/**
 * Explored memory: players remember the rooms they've seen.
 *
 * Both parts run inside the fog (lighting) layer's draw, right after the fog has been painted,
 * where the canvas is opaque fog wherever the player can't currently see and clear where they can:
 *
 * 1. sampleExplored: reads that canvas at the centre of every published Map Builder square on screen.
 *    Clear pixel = the player sees that square now, so it's added to their explored set.
 * 2. drawExploredMemory: draws the remembered floor and walls with "source-atop", which only paints
 *    over existing fog pixels. Squares the player can see now are left alone, and because the memory
 *    is painted *into* the fog, tokens underneath stay hidden: players see the room, not who is in it.
 */

import { g2l } from "../../core/conversions";
import type { FloorId } from "../models/floor";
import { renderingState } from "../rendering/state";
import { floorSystem } from "../systems/floors";
import { gameState } from "../systems/game/state";
import { positionState } from "../systems/position/state";
import { locationSettingsState } from "../systems/settings/location/state";

import { parseCell } from "./grid";
import { traceOutline } from "./outline";
import type { WallPolyline } from "./outline";
import { grids } from "./state";
import { CELL } from "./walls";

import { mapBuilderSystem } from ".";

const SAMPLE_INTERVAL = 300; // ms between canvas reads
const VISIBLE_ALPHA = 100; // fog alpha (0-255) below which a square counts as seen

const MEMORY_FLOOR = "#8e8778";
const MEMORY_WALL = "#2a2522";
const MEMORY_ALPHA = 0.8;

let lastSample = 0;
let trailingTimer: number | undefined;

function isTrackingPlayer(): boolean {
    return !gameState.raw.isDm && !gameState.raw.isFakePlayer && locationSettingsState.raw.fullFow.value;
}

/** Read the fog canvas and record which published squares the player can currently see. */
export function sampleExplored(ctx: CanvasRenderingContext2D, floorId: FloorId): void {
    if (!isTrackingPlayer()) return;
    const floor = floorSystem.getFloor({ id: floorId });
    if (floor === undefined) return;
    const grid = grids.get(floor.name);
    if (grid === undefined || grid.published.cells.size === 0) return;

    const now = performance.now();
    if (now - lastSample < SAMPLE_INTERVAL) {
        // Make sure the final position after a burst of movement gets sampled too
        if (trailingTimer === undefined) {
            trailingTimer = window.setTimeout(
                () => {
                    trailingTimer = undefined;
                    floorSystem.invalidateLight(floorId);
                },
                SAMPLE_INTERVAL - (now - lastSample) + 20,
            );
        }
        return;
    }
    lastSample = now;

    // The canvas is in device pixels; g2l gives CSS pixels
    const ratio = renderingState.pixelRatio.value;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    if (w <= 0 || h <= 0) return;
    let pixels: Uint8ClampedArray;
    try {
        pixels = ctx.getImageData(0, 0, w, h).data;
    } catch {
        return;
    }

    const seen: [number, number][] = [];
    for (const key of grid.published.cells.keys()) {
        if (grid.explored.has(key)) continue;
        const [x, y] = parseCell(key);
        const p = g2l({ x: (x + 0.5) * CELL, y: (y + 0.5) * CELL } as Parameters<typeof g2l>[0]);
        const px = Math.round(p.x * ratio);
        const py = Math.round(p.y * ratio);
        if (px < 0 || py < 0 || px >= w || py >= h) continue;
        const alpha = pixels[(py * w + px) * 4 + 3]!;
        if (alpha < VISIBLE_ALPHA) seen.push([x, y]);
    }
    if (seen.length > 0) mapBuilderSystem.addExplored(floor.name, seen);
}

// ---------------------------------------------------------------- drawing

interface MemoryGeometry {
    key: string;
    runs: [number, number, number][];
    walls: WallPolyline[];
    explored: [number, number][];
}

let memoryCache: MemoryGeometry | undefined;

function getMemoryGeometry(floorName: string): MemoryGeometry | undefined {
    const grid = grids.get(floorName);
    if (grid === undefined || grid.explored.size === 0) return undefined;
    const key = `${floorName}:${grid.published.version}:${grid.exploredVersion}`;
    if (memoryCache?.key === key) return memoryCache;

    const explored: [number, number][] = [];
    const rows = new Map<number, number[]>();
    for (const cellKey of grid.explored) {
        if (!grid.published.cells.has(cellKey)) continue;
        const [x, y] = parseCell(cellKey);
        explored.push([x, y]);
        const row = rows.get(y);
        if (row === undefined) rows.set(y, [x]);
        else row.push(x);
    }
    const runs: [number, number, number][] = [];
    for (const [y, xs] of rows) {
        xs.sort((a, b) => a - b);
        let start = xs[0]!;
        let prev = start;
        for (let i = 1; i < xs.length; i++) {
            if (xs[i] === prev + 1) {
                prev = xs[i]!;
                continue;
            }
            runs.push([start, y, prev - start + 1]);
            start = xs[i]!;
            prev = start;
        }
        runs.push([start, y, prev - start + 1]);
    }
    // Walls come from the whole published map; they're clipped to the explored squares when drawn
    const walls = traceOutline(grid.published.cellPoints(), grid.published.edgeKinds()).walls;
    memoryCache = { key, runs, walls, explored };
    return memoryCache;
}

/** Paint remembered floors and walls into the fog (see the file comment). */
export function drawExploredMemory(ctx: CanvasRenderingContext2D, floorId: FloorId): void {
    if (gameState.raw.isDm || !locationSettingsState.raw.fullFow.value) return;
    const floor = floorSystem.getFloor({ id: floorId });
    if (floor === undefined) return;
    const geometry = getMemoryGeometry(floor.name);
    if (geometry === undefined) return;

    const { zoom, panX, panY } = positionState.readonly;
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = MEMORY_ALPHA;
    ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);

    // Only ever show the explored squares (and the walls right on their edges)
    const pad = 0.12;
    ctx.beginPath();
    for (const [x, y] of geometry.explored) {
        ctx.rect((x - pad) * CELL, (y - pad) * CELL, (1 + 2 * pad) * CELL, (1 + 2 * pad) * CELL);
    }
    ctx.clip();

    ctx.fillStyle = MEMORY_FLOOR;
    ctx.beginPath();
    for (const [x, y, len] of geometry.runs) ctx.rect(x * CELL, y * CELL, len * CELL, CELL);
    ctx.fill();

    ctx.strokeStyle = MEMORY_WALL;
    ctx.lineWidth = 0.14 * CELL;
    ctx.lineCap = "square";
    ctx.beginPath();
    for (const wall of geometry.walls) {
        const pts = wall.points;
        ctx.moveTo(pts[0]![0] * CELL, pts[0]![1] * CELL);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0] * CELL, pts[i]![1] * CELL);
        if (wall.closed) ctx.closePath();
    }
    ctx.stroke();
    ctx.restore();
}
