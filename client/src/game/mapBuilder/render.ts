/**
 * Draws Map Builder floors and walls on the map layer.
 *
 * Instead of caching bitmaps (which would cost a lot of memory on big maps), we cache the derived
 * geometry: floor cells merged into horizontal runs, and the traced wall polylines. Drawing those
 * is a few hundred canvas calls even for a 100 x 100 map, and only happens when the map layer redraws.
 */

import type { FloorId } from "../models/floor";
import { LayerName } from "../models/floor";
import { floorSystem } from "../systems/floors";
import { gameState } from "../systems/game/state";
import { positionState } from "../systems/position/state";
import { locationSettingsState } from "../systems/settings/location/state";

import { parseCell } from "./grid";
import { DEFAULT_SUN } from "./grid";
import type { GridLayerData, SunSettings } from "./grid";
import type { CellChange, EdgeChange } from "./grid";
import { traceOutline } from "./outline";
import type { EdgeSegment, WallPolyline } from "./outline";
import { grids, mapBuilderState } from "./state";
import { CELL, getDoorStates } from "./walls";

// Phase 1 uses one plain style; Phase 4 adds selectable floor and wall styles.
const FLOOR_COLOUR = "#d8cfbd";
const WALL_COLOUR = "#2b2420";
const WALL_WIDTH = 0.14; // in cells
const ADD_PREVIEW = "rgba(70, 160, 90, 0.45)";
const ERASE_PREVIEW = "rgba(200, 60, 60, 0.45)";
const EDGE_HOVER = "rgba(70, 130, 220, 0.9)";
const DOOR_FILL = "#8a5a2b";
const DOOR_OPEN_FILL = "rgba(138, 90, 43, 0.55)";
const WINDOW_FILL = "#bfe3f2";
const LOCK_COLOUR = "#d4a017";
const SHADOW_COLOUR = "rgba(20, 25, 40, 0.28)";

interface Geometry {
    version: number;
    runs: [number, number, number][]; // x, y, length
    walls: WallPolyline[];
    doors: EdgeSegment[];
    windows: EdgeSegment[];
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
    return { version: data.version, runs, walls: outline.walls, doors: outline.doors, windows: outline.windows };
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

/** Draw a rectangle centred on an edge, `along` cells long and `across` cells thick. */
function edgeRect(ctx: CanvasRenderingContext2D, seg: EdgeSegment, along: number, across: number): void {
    const [[x1, y1], [x2, y2]] = seg.points;
    const cx = ((x1 + x2) / 2) * CELL;
    const cy = ((y1 + y2) / 2) * CELL;
    const horizontal = y1 === y2;
    const w = (horizontal ? along : across) * CELL;
    const h = (horizontal ? across : along) * CELL;
    ctx.rect(cx - w / 2, cy - h / 2, w, h);
}

function drawDoor(
    ctx: CanvasRenderingContext2D,
    seg: EdgeSegment,
    open: boolean,
    showLock: boolean,
    dc: number | undefined,
): void {
    const [[x1, y1], [x2, y2]] = seg.points;
    ctx.lineWidth = 0.04 * CELL;
    ctx.strokeStyle = WALL_COLOUR;
    if (!open) {
        ctx.fillStyle = DOOR_FILL;
        ctx.beginPath();
        edgeRect(ctx, seg, 1, 0.24);
        ctx.fill();
        ctx.stroke();
    } else {
        // Open: the leaf swung 90 degrees from its hinge (the first end of the edge), with its swing arc
        const hx = x1 * CELL;
        const hy = y1 * CELL;
        const horizontal = y1 === y2;
        const leafX = horizontal ? hx : hx + CELL;
        const leafY = horizontal ? hy + CELL : hy;
        ctx.fillStyle = DOOR_OPEN_FILL;
        ctx.beginPath();
        const t = 0.12 * CELL;
        if (horizontal) ctx.rect(hx - t / 2, hy, t, CELL);
        else ctx.rect(hx, hy - t / 2, CELL, t);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([0.08 * CELL, 0.08 * CELL]);
        ctx.beginPath();
        ctx.moveTo(leafX, leafY);
        ctx.arc(hx, hy, CELL, horizontal ? Math.PI / 2 : 0, horizontal ? 0 : Math.PI / 2, horizontal);
        ctx.stroke();
        ctx.setLineDash([]);
    }
    if (showLock) {
        const cx = ((x1 + x2) / 2) * CELL;
        const cy = ((y1 + y2) / 2) * CELL;
        ctx.fillStyle = LOCK_COLOUR;
        ctx.beginPath();
        ctx.arc(cx, cy, 0.1 * CELL, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        if (dc !== undefined) {
            // The Pick lock difficulty, for the DM only
            ctx.font = `bold ${0.28 * CELL}px sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.lineWidth = 0.08 * CELL;
            ctx.strokeStyle = "white";
            const horizontal = y1 === y2;
            const tx = horizontal ? cx : cx + 0.32 * CELL;
            const ty = horizontal ? cy - 0.32 * CELL : cy;
            ctx.strokeText(`DC ${dc}`, tx, ty);
            ctx.fillStyle = WALL_COLOUR;
            ctx.fillText(`DC ${dc}`, tx, ty);
        }
    }
}

/** While placing lights, show where every light is (they're invisible otherwise) so they can be clicked to remove. */
function drawLightMarkers(ctx: CanvasRenderingContext2D, floorId: FloorId): void {
    const floor = floorSystem.getFloor({ id: floorId }, false);
    if (floor === undefined) return;
    const layer = floorSystem.getLayer(floor, LayerName.Tokens);
    if (layer === undefined) return;
    for (const shape of layer.getShapes({ onlyInView: false })) {
        if (shape.options.lightShape !== true) continue;
        const c = shape.center;
        ctx.fillStyle = LOCK_COLOUR;
        ctx.strokeStyle = WALL_COLOUR;
        ctx.lineWidth = 0.05 * CELL;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 0.22 * CELL, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            ctx.moveTo(c.x + Math.cos(a) * 0.3 * CELL, c.y + Math.sin(a) * 0.3 * CELL);
            ctx.lineTo(c.x + Math.cos(a) * 0.42 * CELL, c.y + Math.sin(a) * 0.42 * CELL);
        }
        ctx.stroke();
    }
}

function drawWindow(ctx: CanvasRenderingContext2D, seg: EdgeSegment): void {
    const [[x1, y1], [x2, y2]] = seg.points;
    ctx.fillStyle = WINDOW_FILL;
    ctx.strokeStyle = WALL_COLOUR;
    ctx.lineWidth = 0.04 * CELL;
    ctx.beginPath();
    edgeRect(ctx, seg, 1, 0.16);
    ctx.fill();
    ctx.stroke();
    // The glazing line
    ctx.beginPath();
    ctx.moveTo(x1 * CELL, y1 * CELL);
    ctx.lineTo(x2 * CELL, y2 * CELL);
    ctx.stroke();
}

/**
 * Sun shadows (visual only): every wall segment is swept along the shadow direction. Each quad is wound
 * the same way so one non-zero fill gives the union without darker overlaps. Drawn before the floors,
 * so shadows only land outside (buildings have roofs).
 */
function drawSunShadows(ctx: CanvasRenderingContext2D, geometry: Geometry, sun: SunSettings): void {
    const rad = (sun.angle * Math.PI) / 180;
    const dx = Math.cos(rad) * sun.length * CELL;
    const dy = Math.sin(rad) * sun.length * CELL;
    ctx.fillStyle = SHADOW_COLOUR;
    ctx.beginPath();
    const quad = (ax: number, ay: number, bx: number, by: number): void => {
        const pts: [number, number][] = [
            [ax, ay],
            [bx, by],
            [bx + dx, by + dy],
            [ax + dx, ay + dy],
        ];
        // Signed area: keep every quad clockwise
        let area = 0;
        for (let i = 0; i < 4; i++) {
            const [x1, y1] = pts[i]!;
            const [x2, y2] = pts[(i + 1) % 4]!;
            area += x1 * y2 - x2 * y1;
        }
        if (area < 0) pts.reverse();
        ctx.moveTo(pts[0]![0], pts[0]![1]);
        for (let i = 1; i < 4; i++) ctx.lineTo(pts[i]![0], pts[i]![1]);
        ctx.closePath();
    };
    const segments = (pts: [number, number][], closed: boolean): void => {
        const n = pts.length;
        for (let i = 0; i < n - (closed ? 0 : 1); i++) {
            const a = pts[i]!;
            const b = pts[(i + 1) % n]!;
            quad(a[0] * CELL, a[1] * CELL, b[0] * CELL, b[1] * CELL);
        }
    };
    for (const wall of geometry.walls) segments(wall.points, wall.closed);
    for (const seg of [...geometry.doors, ...geometry.windows]) segments(seg.points, false);
    ctx.fill("nonzero");
}

/** Called from MapLayer.draw for every floor. */
export function drawMapBuilder(ctx: CanvasRenderingContext2D, floorId: FloorId): void {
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

    // Sun shadows, only in daylight
    const sun = grid.settings.sun ?? DEFAULT_SUN;
    if (sun.enabled && locationSettingsState.raw.ambientLight.value) drawSunShadows(ctx, geometry, sun);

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

    // Doors and windows sit in the gaps the tracer leaves in the walls
    const doorStates =
        geometry.doors.length > 0 ? getDoorStates(floorId) : new Map<string, { open: boolean; locked: boolean }>();
    for (const door of geometry.doors) {
        const state = doorStates.get(door.key);
        const locked = state?.locked ?? data.edges.get(door.key)?.locked ?? false;
        const dc = locked ? (data.edges.get(door.key)?.dc ?? 15) : undefined;
        drawDoor(ctx, door, state?.open ?? false, locked && gameState.raw.isDm, dc);
    }
    for (const win of geometry.windows) drawWindow(ctx, win);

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
    if (gameState.raw.isDm && mapBuilderState.toolActive && mapBuilderState.mode === "light") {
        drawLightMarkers(ctx, floorId);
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
