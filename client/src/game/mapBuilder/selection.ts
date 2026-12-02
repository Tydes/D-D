/**
 * Map Builder selection: grid regions and whole rooms, with copy / cut / paste / duplicate / delete,
 * prop alignment, and symmetry (mirror) drawing.
 *
 * Copying turns the selection into a Prefab (relative squares, edges and props), the same structure
 * built-in rooms use, so pasting reuses the Stamp tool: ghost preview, rotation (R) and click to place.
 */

import { toGP } from "../../core/geometry";
import { SyncMode } from "../../core/models/types";
import { sendShapePositionUpdate } from "../api/emits/shape/core";
import type { IAsset } from "../interfaces/shapes/asset";
import { LayerName } from "../models/floor";
import { endUndoGroup, startUndoGroup } from "../operations/undo";
import { deleteShapes } from "../shapes/utils";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { getProperties } from "../systems/properties/state";

import type { CellChange, EdgeChange, GridLayerData } from "./grid";
import { parseCell } from "./grid";
import { placeStamp } from "./stampPlacement";
import type { EdgeOverride, Prefab, PrefabProp } from "./stamps";
import { clipboard, mapBuilderState, mirrorAxis, selection } from "./state";
import { floorStyleOf } from "./textures";
import { CELL } from "./walls";

import { mapBuilderSystem } from ".";

// ---------------------------------------------------------------- selecting

export function setSelection(cells: Iterable<string>, add: boolean): void {
    if (!add) selection.clear();
    for (const c of cells) selection.add(c);
    mapBuilderState.selectionSize = selection.size;
}

export function clearSelection(): void {
    selection.clear();
    mapBuilderState.selectionSize = 0;
}

export function rectKeys(x1: number, y1: number, x2: number, y2: number): string[] {
    const keys: string[] = [];
    for (let y = Math.min(y1, y2); y <= Math.max(y1, y2); y++) {
        for (let x = Math.min(x1, x2); x <= Math.max(x1, x2); x++) keys.push(`${x},${y}`);
    }
    return keys;
}

function bounds(keys: Iterable<string>): { x: number; y: number; w: number; h: number } | undefined {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const k of keys) {
        const [x, y] = parseCell(k);
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
    }
    if (minX === Infinity) return undefined;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** The two squares an edge separates. */
function edgeSides(key: string): [string, string] {
    const [xs, ys, o] = key.split(",");
    const x = Number(xs);
    const y = Number(ys);
    return o === "h" ? [`${x},${y - 1}`, `${x},${y}`] : [`${x - 1},${y}`, `${x},${y}`];
}

/** Props (image shapes on the map layer) whose centre is in a selected square. */
function selectedProps(): IAsset[] {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return [];
    const layer = floorSystem.getLayer(floor, LayerName.Map);
    if (layer === undefined) return [];
    const out: IAsset[] = [];
    for (const shape of layer.getShapes({ onlyInView: false })) {
        if (shape.type !== "assetrect" || shape.options.mapBuilder !== undefined) continue;
        const c = shape.center;
        if (selection.has(`${Math.floor(c.x / CELL)},${Math.floor(c.y / CELL)}`)) out.push(shape as IAsset);
    }
    return out;
}

// ---------------------------------------------------------------- copy / paste

/** The selection (or any set of squares) as a prefab, relative to its top-left square. */
export function selectionToPrefab(
    draft: GridLayerData,
    keys: ReadonlySet<string>,
    kind: Prefab["kind"],
    id: string,
): Prefab | undefined {
    const box = bounds(keys);
    if (box === undefined) return undefined;
    const cells: Prefab["cells"] = [];
    for (const k of keys) {
        const style = draft.cells.get(k);
        if (style === undefined || style === 0) continue;
        const [x, y] = parseCell(k);
        cells.push([x - box.x, y - box.y, floorStyleOf(style)]);
    }
    const edges: [string, EdgeOverride][] = [];
    for (const [key, value] of draft.edges) {
        const [a, b] = edgeSides(key);
        if (!keys.has(a) && !keys.has(b)) continue;
        const [xs, ys, o] = key.split(",");
        edges.push([`${Number(xs) - box.x},${Number(ys) - box.y},${o}`, { ...value } as EdgeOverride]);
    }
    const props: PrefabProp[] = [];
    if (keys === selection) {
        for (const shape of selectedProps()) {
            const rot = (((Math.round(shape.angle / (Math.PI / 2)) % 4) + 4) % 4) as number;
            const w = Math.max(1, Math.round(shape.w / CELL));
            const h = Math.max(1, Math.round(shape.h / CELL));
            const [rw, rh] = rot % 2 === 0 ? [w, h] : [h, w];
            const c = shape.center;
            const x = Math.round(c.x / CELL - rw / 2) - box.x;
            const y = Math.round(c.y / CELL - rh / 2) - box.y;
            props.push({
                prop: "",
                x,
                y,
                rot,
                asset: {
                    assetId: shape.assetId,
                    fileHash: shape.assetHash.value,
                    w,
                    h,
                    blocks: getProperties(shape.id)?.blocksMovement ?? false,
                },
            });
        }
    }
    if (cells.length === 0 && edges.length === 0 && props.length === 0) return undefined;
    return { id, kind, w: box.w, h: box.h, cells, edges, props };
}

function currentDraft(): { floor: string; draft: GridLayerData } | undefined {
    const floor = floorState.currentFloor.value?.name;
    if (floor === undefined) return undefined;
    return { floor, draft: mapBuilderSystem.getGrid(floor).draft };
}

export function copySelection(): boolean {
    const current = currentDraft();
    if (current === undefined) return false;
    const prefab = selectionToPrefab(current.draft, selection, "clipboard", "clipboard");
    if (prefab === undefined) return false;
    clipboard.value = prefab;
    mapBuilderState.hasClipboard = true;
    return true;
}

/** Switch to the Stamp tool with the clipboard, so the next click pastes it. */
export function startPaste(): void {
    if (clipboard.value === undefined) return;
    mapBuilderState.stamp = { kind: "clipboard", id: "clipboard" };
    mapBuilderState.stampRotation = 0;
    mapBuilderState.mode = "stamp";
}

/** Copy the selection and place the copy just to its right. */
export async function duplicateSelection(): Promise<void> {
    const box = bounds(selection);
    if (box === undefined || !copySelection()) return;
    const cx = box.x + box.w + 1 + Math.floor(box.w / 2);
    const cy = box.y + Math.floor(box.h / 2);
    await placeStamp({ kind: "clipboard", id: "clipboard" }, 0, cx, cy);
    // Select the copy, so it can be duplicated again
    setSelection(rectKeys(box.x + box.w + 1, box.y, box.x + 2 * box.w, box.y + box.h - 1), false);
}

/** Erase the selected squares, their walls/doors/windows and the props on them. */
export function deleteSelection(): void {
    const current = currentDraft();
    if (current === undefined || selection.size === 0) return;
    const { floor, draft } = current;
    const cells: CellChange[] = [];
    for (const k of selection) {
        if (draft.cells.has(k)) {
            const [x, y] = parseCell(k);
            cells.push([x, y, 0]);
        }
    }
    const edges: EdgeChange[] = [];
    for (const key of draft.edges.keys()) {
        const [a, b] = edgeSides(key);
        const inA = selection.has(a);
        const inB = selection.has(b);
        // Keep walls that still separate an unselected room from something
        if ((inA && inB) || (inA && !draft.cells.has(b)) || (inB && !draft.cells.has(a))) edges.push([key, null]);
    }
    // Squares and furniture undo together
    startUndoGroup();
    mapBuilderSystem.applyDraftChanges(floor, cells, edges);
    const props = selectedProps();
    if (props.length > 0) deleteShapes(props, SyncMode.FULL_SYNC);
    endUndoGroup();
}

export function cutSelection(): void {
    if (copySelection()) deleteSelection();
}

// ---------------------------------------------------------------- alignment

export type Alignment = "grid" | "left" | "right" | "top" | "bottom" | "centre-x" | "centre-y";

/** Line up the props in the selection. */
export function alignProps(how: Alignment): number {
    const props = selectedProps();
    if (props.length === 0) return 0;
    const boxes = props.map((s) => {
        const b = s.getAABB();
        return { s, x: b.topLeft.x, y: b.topLeft.y, w: b.w, h: b.h };
    });
    const left = Math.min(...boxes.map((b) => b.x));
    const top = Math.min(...boxes.map((b) => b.y));
    const right = Math.max(...boxes.map((b) => b.x + b.w));
    const bottom = Math.max(...boxes.map((b) => b.y + b.h));
    for (const b of boxes) {
        let dx = 0;
        let dy = 0;
        if (how === "grid") {
            dx = Math.round(b.x / CELL) * CELL - b.x;
            dy = Math.round(b.y / CELL) * CELL - b.y;
        } else if (how === "left") dx = left - b.x;
        else if (how === "right") dx = right - (b.x + b.w);
        else if (how === "top") dy = top - b.y;
        else if (how === "bottom") dy = bottom - (b.y + b.h);
        else if (how === "centre-x") dx = (left + right) / 2 - (b.x + b.w / 2);
        else dy = (top + bottom) / 2 - (b.y + b.h / 2);
        if (dx === 0 && dy === 0) continue;
        const c = b.s.center;
        b.s.center = toGP(c.x + dx, c.y + dy);
    }
    sendShapePositionUpdate(props, false);
    const floor = floorState.currentFloor.value;
    if (floor !== undefined) floorSystem.getLayer(floor, LayerName.Map)?.invalidate(false);
    return props.length;
}

// ---------------------------------------------------------------- symmetry

/** Set the mirror axes: the map's middle if it has a size, otherwise the middle of the screen. */
export function setMirrorAxes(viewCentreX: number, viewCentreY: number): void {
    const floor = floorState.currentFloor.value?.name;
    const size = floor === undefined ? undefined : mapBuilderSystem.peekGrid(floor)?.settings.size;
    if (size !== null && size !== undefined) {
        mirrorAxis.x2 = 2 * size.x + size.w;
        mirrorAxis.y2 = 2 * size.y + size.h;
    } else {
        mirrorAxis.x2 = Math.round((2 * viewCentreX) / CELL);
        mirrorAxis.y2 = Math.round((2 * viewCentreY) / CELL);
    }
}

function mirrorCell(x: number, y: number, mx: boolean, my: boolean): [number, number] {
    return [mx ? mirrorAxis.x2 - 1 - x : x, my ? mirrorAxis.y2 - 1 - y : y];
}

function mirrorEdge(key: string, mx: boolean, my: boolean): string {
    const [xs, ys, o] = key.split(",");
    let x = Number(xs);
    let y = Number(ys);
    if (o === "v") {
        if (mx) x = mirrorAxis.x2 - x;
        if (my) y = mirrorAxis.y2 - 1 - y;
    } else {
        if (mx) x = mirrorAxis.x2 - 1 - x;
        if (my) y = mirrorAxis.y2 - y;
    }
    return `${x},${y},${o}`;
}

/** Add the mirrored copies of a set of changes, according to the current mirror setting. */
export function withMirror(cells: CellChange[], edges: EdgeChange[]): [CellChange[], EdgeChange[]] {
    const mode = mapBuilderState.mirror;
    if (mode === "off") return [cells, edges];
    const flips: [boolean, boolean][] =
        mode === "x"
            ? [[true, false]]
            : mode === "y"
              ? [[false, true]]
              : [
                    [true, false],
                    [false, true],
                    [true, true],
                ];
    const outCells = new Map<string, CellChange>(cells.map((c) => [`${c[0]},${c[1]}`, c]));
    const outEdges = new Map<string, EdgeChange>(edges.map((e) => [e[0], e]));
    for (const [mx, my] of flips) {
        for (const [x, y, style] of cells) {
            const [nx, ny] = mirrorCell(x, y, mx, my);
            const k = `${nx},${ny}`;
            if (!outCells.has(k)) outCells.set(k, [nx, ny, style]);
        }
        for (const [key, value] of edges) {
            const k = mirrorEdge(key, mx, my);
            if (!outEdges.has(k)) outEdges.set(k, [k, value]);
        }
    }
    return [[...outCells.values()], [...outEdges.values()]];
}
