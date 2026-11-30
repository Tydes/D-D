/**
 * Draws Map Builder floors and walls on the map layer.
 *
 * Instead of caching bitmaps (which would cost a lot of memory on big maps), we cache the derived
 * geometry: floor cells merged into horizontal runs, and the traced wall polylines. Drawing those
 * is a few hundred canvas calls even for a 100 x 100 map, and only happens when the map layer redraws.
 */

import { floorSystem } from "../systems/floors";
import { gameState } from "../systems/game/state";
import { positionState } from "../systems/position/state";

import { parseCell } from "./grid";
import type { GridLayerData } from "./grid";
import type { CellChange, EdgeChange } from "./grid";
import { traceOutline } from "./outline";
import type { WallPolyline } from "./outline";
import { grids } from "./state";
import { CELL } from "./walls";

// Phase 1 uses one plain style; Phase 4 adds selectable floor and wall styles.
const FLOOR_COLOUR = "#d8cfbd";
const WALL_COLOUR = "#2b2420";
const WALL_WIDTH = 0.14; // in cells
const ADD_PREVIEW = "rgba(70, 160, 90, 0.45)";
const ERASE_PREVIEW = "rgba(200, 60, 60, 0.45)";
const EDGE_HOVER = "rgba(70, 130, 220, 0.9)";

interface Geometry {
    version: number;
    runs: [number, number, number][]; // x, y, length
    walls: WallPolyline[];
}

const geometryCache = new WeakMap<GridLayerData, Geometry>();

export function clearGeometryCache(): void {
    // WeakMap entries disappear with their data; nothing to do besides dropping the preview copy.
    preview.effective = undefined;
}

// ---------------------------------------------------------------- live stroke preview (DM only)

export const preview = {
    floor: undefined as string | undefined,
    cells: [] as CellChange[],
    edges: [] as EdgeChange[],
    hoverEdge: undefined as string | undefined,
    /** draft + this stroke, rebuilt when the stroke changes */
    effective: undefined as GridLayerData | undefined,
    effectiveFor: undefined as GridLayerData | undefined,
    revision: 0,
    effectiveRevision: -1,
};

export function setPreview(floor: string, cells: CellChange[], edges: EdgeChange[]): void {
    preview.floor = floor;
    preview.cells = cells;
    preview.edges = edges;
    preview.revision++;
}

export function clearPreview(): void {
    preview.floor = undefined;
    preview.cells = [];
    preview.edges = [];
    preview.effective = undefined;
    preview.effectiveFor = undefined;
    preview.revision++;
}

function getEffectivePreview(base: GridLayerData): GridLayerData {
    if (
        preview.effective === undefined ||
        preview.effectiveFor !== base ||
        preview.effectiveRevision !== preview.revision
    ) {
        const data = base.clone();
        data.applyCells(preview.cells);
        data.applyEdges(preview.edges);
        preview.effective = data;
        preview.effectiveFor = base;
        preview.effectiveRevision = preview.revision;
    }
    return preview.effective;
}

// ---------------------------------------------------------------- geometry

function buildGeometry(data: GridLayerData): Geometry {
    const rows = new Map<number, number[]>();
    for (const key of data.cells.keys()) {
        const [x, y] = parseCell(key);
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
            const x = xs[i]!;
            if (x === prev + 1) {
                prev = x;
                continue;
            }
            runs.push([start, y, prev - start + 1]);
            start = x;
            prev = x;
        }
        runs.push([start, y, prev - start + 1]);
    }
    const outline = traceOutline(data.cellPoints(), data.edgeKinds());
    return { version: data.version, runs, walls: outline.walls };
}

function getGeometry(data: GridLayerData): Geometry {
    const cached = geometryCache.get(data);
    if (cached !== undefined && cached.version === data.version) return cached;
    const geometry = buildGeometry(data);
    geometryCache.set(data, geometry);
    return geometry;
}

// ---------------------------------------------------------------- drawing

function drawPolyline(ctx: CanvasRenderingContext2D, wall: WallPolyline): void {
    const pts = wall.points;
    if (pts.length < 2) return;
    ctx.moveTo(pts[0]![0] * CELL, pts[0]![1] * CELL);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i]![0] * CELL, pts[i]![1] * CELL);
    if (wall.closed) ctx.closePath();
}

function edgeSegment(key: string): [number, number, number, number] {
    const [xs, ys, o] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    return o === "h" ? [x, y, x + 1, y] : [x, y, x, y + 1];
}

/** Called from MapLayer.draw for every floor. */
export function drawMapBuilder(ctx: CanvasRenderingContext2D, floorId: number): void {
    const floor = floorSystem.getFloor({ id: floorId });
    if (floor === undefined) return;
    const grid = grids.get(floor.name);
    if (grid === undefined) return;

    const isDmEditing = gameState.raw.isDm && grid.editing;
    const hasPreview = gameState.raw.isDm && preview.floor === floor.name;
    let data = isDmEditing || hasPreview ? grid.draft : grid.published;
    if (hasPreview) data = getEffectivePreview(grid.draft);
    if (data.cells.size === 0 && data.edges.size === 0 && !hasPreview) return;

    const geometry = getGeometry(data);
    const { zoom, panX, panY } = positionState.readonly;

    ctx.save();
    ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);

    // Floors
    ctx.fillStyle = FLOOR_COLOUR;
    ctx.beginPath();
    for (const [x, y, len] of geometry.runs) ctx.rect(x * CELL, y * CELL, len * CELL, CELL);
    ctx.fill();

    // Walls
    ctx.strokeStyle = WALL_COLOUR;
    ctx.lineWidth = WALL_WIDTH * CELL;
    ctx.lineCap = "square";
    ctx.lineJoin = "miter";
    ctx.beginPath();
    for (const wall of geometry.walls) drawPolyline(ctx, wall);
    ctx.stroke();

    // Stroke preview: show what this stroke changes
    if (hasPreview) {
        for (const [x, y, style] of preview.cells) {
            ctx.fillStyle = style === 0 ? ERASE_PREVIEW : ADD_PREVIEW;
            ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
        }
        ctx.lineWidth = WALL_WIDTH * CELL;
        for (const [key, value] of preview.edges) {
            const [x1, y1, x2, y2] = edgeSegment(key);
            ctx.strokeStyle = value === null ? ERASE_PREVIEW : ADD_PREVIEW;
            ctx.beginPath();
            ctx.moveTo(x1 * CELL, y1 * CELL);
            ctx.lineTo(x2 * CELL, y2 * CELL);
            ctx.stroke();
        }
    }
    if (gameState.raw.isDm && preview.hoverEdge !== undefined) {
        const [x1, y1, x2, y2] = edgeSegment(preview.hoverEdge);
        ctx.strokeStyle = EDGE_HOVER;
        ctx.lineWidth = (WALL_WIDTH * CELL) / 2;
        ctx.beginPath();
        ctx.moveTo(x1 * CELL, y1 * CELL);
        ctx.lineTo(x2 * CELL, y2 * CELL);
        ctx.stroke();
    }

    ctx.restore();
}
