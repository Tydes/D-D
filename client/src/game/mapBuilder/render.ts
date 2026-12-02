/**
 * Draws Map Builder floors and walls on the map layer.
 *
 * Instead of caching bitmaps (which would cost a lot of memory on big maps), we cache the derived
 * geometry: floor cells merged into horizontal runs, and the traced wall polylines. Drawing those
 * is a few hundred canvas calls even for a 100 x 100 map, and only happens when the map layer redraws.
 */

import { getImageSrcFromHash } from "../../assets/utils";
import type { FloorId } from "../models/floor";
import { LayerName } from "../models/floor";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { gameState } from "../systems/game/state";
import { positionState } from "../systems/position/state";
import { locationSettingsState } from "../systems/settings/location/state";

import { parseCell } from "./grid";
import { DEFAULT_SUN, DEFAULT_WALLS } from "./grid";
import type { FloorGridState, GridLayerData, RoomInfo, SunSettings, WallSettings } from "./grid";
import type { CellChange, EdgeChange } from "./grid";
import { traceOutline } from "./outline";
import type { EdgeSegment, WallPolyline } from "./outline";
import { roomViews } from "./rooms";
import { grids, mapBuilderState, mirrorAxis, selection } from "./state";
import { drawTerrain } from "./terrain";
import { WALL_WIDTHS, backgroundPattern, floorPattern, floorStyleOf, wallPattern } from "./textures";
import { CELL, getDoorStates } from "./walls";

// Phase 1 uses one plain style; Phase 4 adds selectable floor and wall styles.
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
    runs: [number, number, number][]; // x, y, length (all styles; used for previews and shadows)
    runsByStyle: Map<number, [number, number, number][]>;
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

export interface StampGhost {
    cells: [number, number][];
    edges: [string, "wall" | "door" | "window"][];
    props: { src: string; x: number; y: number; w: number; h: number; rot: number }[];
}

const ghostImages = new Map<string, HTMLImageElement>();

function ghostImage(src: string, floorName: string): HTMLImageElement {
    let img = ghostImages.get(src);
    if (img === undefined) {
        img = new Image();
        img.addEventListener("load", () => {
            const floor = floorSystem.getFloor({ name: floorName }, false);
            if (floor !== undefined) floorSystem.getLayer(floor, LayerName.Map)?.invalidate(true);
        });
        img.src = src;
        ghostImages.set(src, img);
    }
    return img;
}

export const preview = {
    /** Stamp mode: what a click would place, drawn as a ghost */
    stamp: undefined as StampGhost | undefined,
    floor: undefined as string | undefined,
    cells: [] as CellChange[],
    edges: [] as EdgeChange[],
    hoverEdge: undefined as string | undefined,
    /** Select mode: the box being dragged, in squares [x1, y1, x2, y2] */
    selectRect: undefined as [number, number, number, number] | undefined,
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
    // Group cells by row and style, then merge horizontal neighbours with the same style into runs
    const rows = new Map<string, number[]>();
    for (const [key, style] of data.cells) {
        const [x, y] = parseCell(key);
        const rowKey = `${style}|${y}`;
        const row = rows.get(rowKey);
        if (row === undefined) rows.set(rowKey, [x]);
        else row.push(x);
    }
    const runs: [number, number, number][] = [];
    const runsByStyle = new Map<number, [number, number, number][]>();
    for (const [rowKey, xs] of rows) {
        const [styleText, yText] = rowKey.split("|");
        const style = Number(styleText);
        const y = Number(yText);
        let list = runsByStyle.get(style);
        if (list === undefined) {
            list = [];
            runsByStyle.set(style, list);
        }
        xs.sort((a, b) => a - b);
        let start = xs[0]!;
        let prev = start;
        const push = (): void => {
            const run: [number, number, number] = [start, y, prev - start + 1];
            runs.push(run);
            list.push(run);
        };
        for (let i = 1; i < xs.length; i++) {
            const x = xs[i]!;
            if (x === prev + 1) {
                prev = x;
                continue;
            }
            push();
            start = x;
            prev = x;
        }
        push();
    }
    const outline = traceOutline(data.cellPoints(), data.edgeKinds());
    return {
        version: data.version,
        runs,
        runsByStyle,
        walls: outline.walls,
        doors: outline.doors,
        windows: outline.windows,
    };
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

// ---------------------------------------------------------------- styles

const wallImages = new Map<string, HTMLImageElement>();

/** Uploaded wall art, loaded once per asset; redraws the floor when it arrives. */
function getWallImage(hash: string, floorName: string): HTMLImageElement {
    let img = wallImages.get(hash);
    if (img === undefined) {
        img = new Image();
        img.src = getImageSrcFromHash(hash);
        img.addEventListener("load", () => {
            const floor = floorSystem.getFloor({ name: floorName }, false);
            if (floor !== undefined) floorSystem.invalidate(floor);
        });
        wallImages.set(hash, img);
    }
    return img;
}

/** Walls: plain thin walls are one stroked path; styled walls are textured rectangles along each segment. */
function drawWalls(
    ctx: CanvasRenderingContext2D,
    walls: WallPolyline[],
    settings: WallSettings,
    floorName: string,
): void {
    const width = WALL_WIDTHS[settings.width] * CELL;
    if (settings.style === "plain") {
        ctx.strokeStyle = WALL_COLOUR;
        ctx.lineWidth = width;
        ctx.lineCap = "square";
        ctx.lineJoin = "miter";
        ctx.beginPath();
        for (const wall of walls) drawPolyline(ctx, wall);
        ctx.stroke();
        return;
    }
    const image =
        settings.style === "image" && settings.image !== undefined
            ? getWallImage(settings.image, floorName)
            : undefined;
    const fill = wallPattern(ctx, settings.style, width, image);
    for (const wall of walls) {
        const pts = wall.closed ? [...wall.points, wall.points[0]!] : wall.points;
        for (let i = 0; i < pts.length - 1; i++) {
            const [ax, ay] = pts[i]!;
            const [bx, by] = pts[i + 1]!;
            const len = Math.hypot(bx - ax, by - ay) * CELL;
            ctx.save();
            ctx.translate(ax * CELL, ay * CELL);
            ctx.rotate(Math.atan2(by - ay, bx - ax));
            // Extend by half a wall at both ends so corners are filled
            ctx.fillStyle = fill;
            ctx.fillRect(-width / 2, -width / 2, len + width, width);
            ctx.strokeStyle = "rgba(20, 15, 10, 0.6)";
            ctx.lineWidth = Math.max(1, width * 0.06);
            ctx.strokeRect(-width / 2, -width / 2, len + width, width);
            ctx.restore();
        }
    }
}

/**
 * Procedural background behind everything on the map layer (called before the map's own shapes).
 * "none" leaves the floor's normal background (colour or uploaded image) as it is.
 */
const OUTSIDE_MAP = "#1b1d21";
const SELECTION_FILL = "rgba(56, 152, 236, 0.22)";
const SELECTION_EDGE = "rgba(56, 152, 236, 0.9)";
const MIRROR_LINE = "rgba(232, 121, 249, 0.85)";

const SECRET_DOOR = "rgba(232, 121, 249, 0.95)";
const GUIDE_LINE = "rgba(56, 152, 236, 0.55)";
const LINK_BADGE = "rgba(28, 30, 36, 0.9)";

let guideCache: { key: string; walls: WallPolyline[] } | undefined;

/**
 * Drawn on every floor, painted or not: stairs/ladders (for everyone), and while the DM has the
 * Map Builder open, the outline of the floor below as a dashed guide for building the next storey.
 */
function drawFloorExtras(ctx: CanvasRenderingContext2D, floorName: string): void {
    const { zoom, panX, panY } = positionState.readonly;
    const links = grids.get(floorName)?.settings.links ?? [];
    const guide = gameState.raw.isDm && mapBuilderState.toolActive ? guideWalls(floorName) : [];
    if (links.length === 0 && guide.length === 0) return;
    ctx.save();
    ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);
    if (guide.length > 0) {
        ctx.strokeStyle = GUIDE_LINE;
        ctx.lineWidth = 2 / zoom;
        ctx.setLineDash([8 / zoom, 6 / zoom]);
        for (const w of guide) {
            ctx.beginPath();
            w.points.forEach(([x, y], i) =>
                i === 0 ? ctx.moveTo(x * CELL, y * CELL) : ctx.lineTo(x * CELL, y * CELL),
            );
            if (w.closed) ctx.closePath();
            ctx.stroke();
        }
        ctx.setLineDash([]);
    }
    for (const link of links) {
        const [x, y] = parseCell(link.cell);
        const cx = (x + 0.5) * CELL;
        const cy = (y + 0.5) * CELL;
        const r = CELL * 0.36;
        // A dark disc with a light ring and a soft shadow, so it reads on light and dark floors alike
        ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
        ctx.shadowBlur = CELL * 0.12;
        ctx.fillStyle = LINK_BADGE;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.shadowColor = "transparent";
        ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
        ctx.lineWidth = CELL * 0.035;
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = CELL * 0.07;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        if (link.kind === "ladder") {
            ctx.moveTo(cx - r * 0.35, cy - r * 0.6);
            ctx.lineTo(cx - r * 0.35, cy + r * 0.6);
            ctx.moveTo(cx + r * 0.35, cy - r * 0.6);
            ctx.lineTo(cx + r * 0.35, cy + r * 0.6);
            for (const f of [-0.3, 0, 0.3]) {
                ctx.moveTo(cx - r * 0.35, cy + r * f);
                ctx.lineTo(cx + r * 0.35, cy + r * f);
            }
        } else {
            const d = link.kind === "up" ? -1 : 1;
            ctx.moveTo(cx, cy - d * r * 0.55);
            ctx.lineTo(cx, cy + d * r * 0.55);
            ctx.moveTo(cx - r * 0.4, cy + d * r * 0.15);
            ctx.lineTo(cx, cy + d * r * 0.55);
            ctx.lineTo(cx + r * 0.4, cy + d * r * 0.15);
        }
        ctx.stroke();
        // Where it goes
        const fontSize = Math.max(10, Math.min(18, 12 / zoom));
        ctx.font = `600 ${fontSize}px "Open Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        const label = link.to;
        const w = ctx.measureText(label).width + fontSize * 0.8;
        ctx.fillStyle = LINK_BADGE;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, cy + r + 2, w, fontSize * 1.4, fontSize * 0.7);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, cx, cy + r + 2 + fontSize * 0.2);
    }
    ctx.restore();
}

/** Walls of the floor directly below (its draft), traced once per change. */
function guideWalls(floorName: string): WallPolyline[] {
    const floors = floorState.raw.floors;
    const index = floors.findIndex((f) => f.name === floorName);
    if (index <= 0) return [];
    const below = floors[index - 1]!.name;
    const grid = grids.get(below);
    if (grid === undefined || grid.draft.cells.size === 0) return [];
    const key = `${below}:${grid.draft.version}`;
    if (guideCache?.key !== key) {
        guideCache = { key, walls: traceOutline(grid.draft.cellPoints(), grid.draft.edgeKinds()).walls };
    }
    return guideCache.walls;
}

function drawSecretDoors(ctx: CanvasRenderingContext2D, data: GridLayerData, zoom: number): void {
    for (const [key, value] of data.edges) {
        if (value.secret !== true) continue;
        const [x1, y1, x2, y2] = edgeSegment(key);
        ctx.strokeStyle = SECRET_DOOR;
        ctx.lineWidth = Math.max(3 / zoom, CELL * 0.08);
        ctx.setLineDash([6 / zoom, 4 / zoom]);
        ctx.beginPath();
        ctx.moveTo(x1 * CELL, y1 * CELL);
        ctx.lineTo(x2 * CELL, y2 * CELL);
        ctx.stroke();
        ctx.setLineDash([]);
        const mx = ((x1 + x2) / 2) * CELL;
        const my = ((y1 + y2) / 2) * CELL;
        const r = Math.max(7 / zoom, CELL * 0.16);
        ctx.fillStyle = SECRET_DOOR;
        ctx.beginPath();
        ctx.arc(mx, my, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `700 ${r * 1.3}px "Open Sans", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("S", mx, my + r * 0.05);
    }
}

function drawSelectionAndMirror(ctx: CanvasRenderingContext2D, zoom: number): void {
    if (mapBuilderState.mode === "select") {
        ctx.fillStyle = SELECTION_FILL;
        for (const key of selection) {
            const [x, y] = parseCell(key);
            ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
        }
        const r = preview.selectRect;
        if (r !== undefined) {
            const x = Math.min(r[0], r[2]) * CELL;
            const y = Math.min(r[1], r[3]) * CELL;
            ctx.strokeStyle = SELECTION_EDGE;
            ctx.lineWidth = 2 / zoom;
            ctx.setLineDash([8 / zoom, 6 / zoom]);
            ctx.strokeRect(x, y, (Math.abs(r[2] - r[0]) + 1) * CELL, (Math.abs(r[3] - r[1]) + 1) * CELL);
            ctx.setLineDash([]);
        }
    }
    const mirror = mapBuilderState.mirror;
    if (mirror !== "off") {
        ctx.strokeStyle = MIRROR_LINE;
        ctx.lineWidth = 2 / zoom;
        ctx.setLineDash([10 / zoom, 6 / zoom]);
        const far = 100000;
        ctx.beginPath();
        if (mirror === "x" || mirror === "both") {
            const x = (mirrorAxis.x2 / 2) * CELL;
            ctx.moveTo(x, -far);
            ctx.lineTo(x, far);
        }
        if (mirror === "y" || mirror === "both") {
            const y = (mirrorAxis.y2 / 2) * CELL;
            ctx.moveTo(-far, y);
            ctx.lineTo(far, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
    }
}
const ROOM_SELECTED = "rgba(79, 191, 139, 0.25)";
const ROOM_BADGE = "rgba(20, 22, 26, 0.85)";
const ROOM_BADGE_HIDDEN = "rgba(20, 22, 26, 0.45)";

/**
 * Room numbers and names. The DM sees every room while the Map Builder is open (and labels marked
 * "show to players" at all times); players only receive, and see, the rooms marked to show.
 */
function drawRoomLabels(
    ctx: CanvasRenderingContext2D,
    data: GridLayerData,
    stored: readonly RoomInfo[] | undefined,
    zoom: number,
): void {
    const dmBuilding = gameState.raw.isDm && mapBuilderState.toolActive;
    if (!dmBuilding && (stored === undefined || !stored.some((r) => r.show))) return;
    const views = roomViews(data, stored);
    if (dmBuilding && mapBuilderState.mode === "rooms" && mapBuilderState.selectedRoom !== undefined) {
        const selected = views.find((v) => v.anchor === mapBuilderState.selectedRoom);
        if (selected !== undefined) {
            ctx.fillStyle = ROOM_SELECTED;
            for (const [x, y] of selected.cells) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
        }
    }
    // Keep labels readable at any zoom
    const fontSize = Math.max(11, Math.min(22, 14 / zoom));
    ctx.font = `600 ${fontSize}px "Open Sans", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const view of views) {
        if (!view.info.show && !dmBuilding) continue;
        const text = view.info.name.trim() === "" ? `${view.number}` : `${view.number} · ${view.info.name.trim()}`;
        const cx = (view.labelCell[0] + 0.5) * CELL;
        const cy = (view.labelCell[1] + 0.5) * CELL;
        const w = ctx.measureText(text).width + fontSize;
        const h = fontSize * 1.6;
        ctx.fillStyle = view.info.show ? ROOM_BADGE : ROOM_BADGE_HIDDEN;
        ctx.beginPath();
        ctx.roundRect(cx - w / 2, cy - h / 2, w, h, h / 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(text, cx, cy);
    }
}
const MAP_EDGE = "rgba(0, 0, 0, 0.6)";

export function drawMapBuilderBackground(
    ctx: CanvasRenderingContext2D,
    floorId: FloorId,
    width: number,
    height: number,
): void {
    const floor = floorSystem.getFloor({ id: floorId });
    if (floor === undefined) return;
    const settings = grids.get(floor.name)?.settings;
    const style = settings?.background ?? "none";
    const size = settings?.size ?? undefined;
    if (style === "none" && size === undefined) return;
    const { zoom, panX, panY } = positionState.readonly;
    ctx.save();
    ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);
    // Visible world area
    let x0 = -panX;
    let y0 = -panY;
    let x1 = x0 + width / zoom;
    let y1 = y0 + height / zoom;
    if (size !== undefined) {
        // Outside the map: one flat colour (cheap to draw), so the edges are obvious
        ctx.fillStyle = OUTSIDE_MAP;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        x0 = Math.max(x0, size.x * CELL);
        y0 = Math.max(y0, size.y * CELL);
        x1 = Math.min(x1, (size.x + size.w) * CELL);
        y1 = Math.min(y1, (size.y + size.h) * CELL);
    }
    if (x1 > x0 && y1 > y0) {
        const pattern = style === "none" ? null : backgroundPattern(ctx, style);
        if (pattern !== null) {
            ctx.fillStyle = pattern;
            ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        } else if (size !== undefined) {
            // No background chosen: clear the map area back to the floor's own background
            ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
        }
    }
    if (size !== undefined) {
        ctx.strokeStyle = MAP_EDGE;
        ctx.lineWidth = 2 / zoom;
        ctx.strokeRect(size.x * CELL, size.y * CELL, size.w * CELL, size.h * CELL);
    }
    ctx.restore();
}

function drawStampGhost(ctx: CanvasRenderingContext2D, ghost: StampGhost, floorName: string): void {
    ctx.save();
    ctx.fillStyle = ADD_PREVIEW;
    for (const [x, y] of ghost.cells) ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    ctx.lineWidth = WALL_WIDTH * CELL;
    for (const [key, kind] of ghost.edges) {
        const [x1, y1, x2, y2] = edgeSegment(key);
        ctx.strokeStyle = kind === "door" ? DOOR_FILL : kind === "window" ? WINDOW_FILL : WALL_COLOUR;
        ctx.beginPath();
        ctx.moveTo(x1 * CELL, y1 * CELL);
        ctx.lineTo(x2 * CELL, y2 * CELL);
        ctx.stroke();
    }
    ctx.globalAlpha = 0.75;
    for (const p of ghost.props) {
        const img = ghostImage(p.src, floorName);
        const [rw, rh] = p.rot % 2 === 0 ? [p.w, p.h] : [p.h, p.w];
        const cx = (p.x + rw / 2) * CELL;
        const cy = (p.y + rh / 2) * CELL;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((p.rot % 4) * (Math.PI / 2));
        if (img.complete && img.naturalWidth > 0)
            ctx.drawImage(img, (-p.w * CELL) / 2, (-p.h * CELL) / 2, p.w * CELL, p.h * CELL);
        ctx.strokeStyle = EDGE_HOVER;
        ctx.lineWidth = 2;
        ctx.strokeRect((-p.w * CELL) / 2, (-p.h * CELL) / 2, p.w * CELL, p.h * CELL);
        ctx.restore();
    }
    ctx.restore();
}

function drawFloorsPass(ctx: CanvasRenderingContext2D, grid: FloorGridState, geometry: Geometry): void {
    // Sun shadows, only in daylight
    const sun = grid.settings.sun ?? DEFAULT_SUN;
    if (sun.enabled && locationSettingsState.raw.ambientLight.value) drawSunShadows(ctx, geometry, sun);

    // Floors, one fill per style
    for (const [style, runs] of geometry.runsByStyle) {
        ctx.fillStyle = floorPattern(ctx, floorStyleOf(style));
        ctx.beginPath();
        for (const [x, y, len] of runs) ctx.rect(x * CELL, y * CELL, len * CELL, CELL);
        ctx.fill();
    }
}

/**
 * Called from MapLayer.draw for every floor, twice:
 * - "floors" before the map layer's own shapes: sun shadows and floors, so props and images sit on the floor
 * - "overlay" after them: walls, doors, windows and editing helpers, so walls frame the furniture
 */
export function drawMapBuilder(ctx: CanvasRenderingContext2D, floorId: FloorId, pass: "floors" | "overlay"): void {
    const floor = floorSystem.getFloor({ id: floorId });
    if (floor === undefined) return;
    if (pass === "overlay") drawFloorExtras(ctx, floor.name);
    const grid = grids.get(floor.name);
    const showGhost =
        gameState.raw.isDm &&
        preview.stamp !== undefined &&
        mapBuilderState.toolActive &&
        mapBuilderState.mode === "stamp";

    const isDmEditing = gameState.raw.isDm && (grid?.editing ?? false);
    const hasPreview = gameState.raw.isDm && preview.floor === floor.name;
    let data = grid === undefined ? undefined : isDmEditing || hasPreview ? grid.draft : grid.published;
    if (grid !== undefined && hasPreview) data = getEffectivePreview(grid.draft);
    // Painted ground comes from the draft or the published map itself (stroke previews don't change it)
    const ground = grid === undefined ? undefined : isDmEditing || hasPreview ? grid.draft : grid.published;
    if (pass === "floors" && ground !== undefined && ground.terrain.size > 0) {
        const { zoom, panX, panY } = positionState.readonly;
        ctx.save();
        ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);
        drawTerrain(ctx, ground.terrain, ground.terrainVersion);
        ctx.restore();
    }
    if (grid === undefined || data === undefined || (data.cells.size === 0 && data.edges.size === 0 && !hasPreview)) {
        // Nothing painted yet, but the stamp ghost should still follow the cursor
        if (showGhost && pass === "overlay") {
            const { zoom, panX, panY } = positionState.readonly;
            ctx.save();
            ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);
            drawStampGhost(ctx, preview.stamp!, floor.name);
            ctx.restore();
        }
        return;
    }

    const geometry = getGeometry(data);
    const { zoom, panX, panY } = positionState.readonly;

    ctx.save();
    ctx.transform(zoom, 0, 0, zoom, panX * zoom, panY * zoom);

    if (pass === "floors") {
        drawFloorsPass(ctx, grid, geometry);
        ctx.restore();
        return;
    }

    // Walls
    drawWalls(ctx, geometry.walls, { ...DEFAULT_WALLS, ...grid.settings.walls }, floor.name);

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
    // Secret doors are drawn as walls; the DM also sees where they are
    if (gameState.raw.isDm) drawSecretDoors(ctx, data, zoom);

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
    if (showGhost) drawStampGhost(ctx, preview.stamp!, floor.name);
    drawRoomLabels(ctx, data, grid.settings.rooms, zoom);
    if (gameState.raw.isDm && mapBuilderState.toolActive) drawSelectionAndMirror(ctx, zoom);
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
