/**
 * Placing stamps on the map.
 *
 * - Props (built-in or the DM's own images) become ordinary image shapes on the map layer, so they can
 *   be moved, rotated or deleted with the normal tools, and they're saved and synced like any shape.
 *   Built-in prop images are installed as regular assets by the server (MapBuilder.Stamps.Ensure).
 * - Rooms and buildings add floor, walls, doors and windows to the draft (one undo step), like painting;
 *   their furniture is placed as props.
 */

import type { AssetId } from "../../assets/models";
import { getImageSrcFromHash } from "../../assets/utils";
import { toGP } from "../../core/geometry";
import { baseAdjust } from "../../core/http";
import { FULL_SYNC, InvalidationMode, SyncMode } from "../../core/models/types";
import { socket } from "../api/socket";
import { createDataBlock, getOrLoadDataBlock } from "../dataBlock";
import type { DataBlock } from "../dataBlock/db";
import type { DbRepr } from "../dataBlock/models";
import { LayerName } from "../models/floor";
import { asOneUndoStep } from "../operations/undo";
import { Asset } from "../shapes/variants/asset";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { gameState } from "../systems/game/state";
import { propertiesSystem } from "../systems/properties";

import type { CellChange, EdgeChange } from "./grid";
import { getPrefab, getProp, placePrefab, propOrigin, propSize, rotatePrefab } from "./stamps";
import type { CustomStamp, Prefab } from "./stamps";
import { clipboard, mapBuilderState } from "./state";
import type { StampSelection } from "./state";
import { styleIdOf } from "./textures";
import { CELL } from "./walls";

import { mapBuilderSystem } from ".";

// ---------------------------------------------------------------- built-in prop assets

type StampAssets = Record<string, { assetId: number; fileHash: string }>;
let stampAssets: StampAssets | undefined;
let stampAssetsPromise: Promise<StampAssets> | undefined;

/** Ask the server to install the built-in prop images as assets (once per session). */
export function ensureStampAssets(): Promise<StampAssets> {
    if (stampAssets !== undefined) return Promise.resolve(stampAssets);
    stampAssetsPromise ??= new Promise((resolve) => {
        socket.emit("MapBuilder.Stamps.Ensure", {}, (data: StampAssets | null) => {
            stampAssets = data ?? {};
            resolve(stampAssets);
        });
    });
    return stampAssetsPromise;
}

/** The bundled image for a built-in prop (used for previews and the palette). */
export function builtInPropSrc(id: string): string {
    return baseAdjust(`/static/img/stamps/${id}.png`);
}

// ---------------------------------------------------------------- My stamps and templates (kept with the campaign)
//
// Saved on the server with the campaign (a DM-only room DataBlock), so they're there on any computer.
// Older versions kept them in the browser: the first time a campaign has none, those are copied in.

const CUSTOM_KEY = "mapBuilder.customStamps";
const TEMPLATES_KEY = "mapBuilder.templates";

export type MapBuilderLibrary = { templates: Prefab[]; stamps: CustomStamp[] };
const LIBRARY: DbRepr = { source: "mapBuilder", name: "library", category: "room" };

function readBrowserList<T>(key: string): T[] {
    try {
        const raw = localStorage.getItem(key);
        const parsed: unknown = raw === null ? [] : JSON.parse(raw);
        return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
        return [];
    }
}

let library: DataBlock<MapBuilderLibrary, MapBuilderLibrary> | undefined;

/** My stamps and templates for this campaign. */
export async function loadLibrary(): Promise<MapBuilderLibrary> {
    if (!gameState.raw.isDm) return { templates: [], stamps: [] };
    library ??= await getOrLoadDataBlock<MapBuilderLibrary, MapBuilderLibrary>(LIBRARY);
    if (library !== undefined) return library.data;
    // Nothing saved with this campaign yet: bring over what this browser had
    const fromBrowser = {
        templates: readBrowserList<Prefab>(TEMPLATES_KEY),
        stamps: readBrowserList<CustomStamp>(CUSTOM_KEY),
    };
    if (fromBrowser.templates.length > 0 || fromBrowser.stamps.length > 0) saveLibrary(fromBrowser);
    return fromBrowser;
}

function saveLibrary(value: MapBuilderLibrary): void {
    if (library === undefined) {
        library = createDataBlock<MapBuilderLibrary, MapBuilderLibrary>(LIBRARY, value, {
            createOnServer: true,
            access: { read: "dm", write: "dm" },
        });
    } else {
        library.updateData(value);
        library.sync();
    }
}

export function saveTemplates(templates: Prefab[]): void {
    saveLibrary({ templates, stamps: library?.data.stamps ?? [] });
}

export function saveCustomStamps(stamps: CustomStamp[]): void {
    saveLibrary({ templates: library?.data.templates ?? [], stamps });
}

// ---------------------------------------------------------------- what the current selection would place

export interface StampPlan {
    prefab?: Prefab;
    props: {
        assetId?: number;
        fileHash?: string;
        src: string;
        propId?: string;
        x: number;
        y: number;
        w: number;
        h: number;
        rot: number;
        blocks: boolean;
    }[];
}

/** Built-in rooms and buildings, the clipboard, or one of the DM's saved templates. */
function findPrefab(selection: StampSelection): Prefab | undefined {
    if (selection.kind === "clipboard") return clipboard.value;
    if (selection.kind === "template") return mapBuilderState.templates.find((t) => t.id === selection.id);
    return getPrefab(selection.id);
}

/** The cells, edges and props the selected stamp would place, centred on a cell. */
export function planStamp(selection: StampSelection, rotation: number, cx: number, cy: number): StampPlan | undefined {
    if (selection.kind === "prop") {
        const def = getProp(selection.id);
        if (def === undefined) return undefined;
        const [w, h] = propSize(def.w, def.h, rotation);
        const [x, y] = propOrigin(cx, cy, w, h);
        return {
            props: [
                {
                    propId: def.id,
                    src: builtInPropSrc(def.id),
                    x,
                    y,
                    w: def.w,
                    h: def.h,
                    rot: rotation,
                    blocks: def.blocks,
                },
            ],
        };
    }
    if (selection.kind === "custom") {
        const stamp = mapBuilderState.customStamps.find((s) => s.fileHash === selection.id);
        if (stamp === undefined) return undefined;
        const [w, h] = propSize(stamp.w, stamp.h, rotation);
        const [x, y] = propOrigin(cx, cy, w, h);
        return {
            props: [
                {
                    assetId: stamp.assetId,
                    fileHash: stamp.fileHash,
                    src: getImageSrcFromHash(stamp.fileHash),
                    x,
                    y,
                    w: stamp.w,
                    h: stamp.h,
                    rot: rotation,
                    blocks: stamp.blocks,
                },
            ],
        };
    }
    const base = findPrefab(selection);
    if (base === undefined) return undefined;
    const prefab = placePrefab(rotatePrefab(base, rotation), cx, cy);
    return {
        prefab,
        props: prefab.props.map((p) => {
            if (p.asset !== undefined) {
                return {
                    assetId: p.asset.assetId,
                    fileHash: p.asset.fileHash,
                    src: getImageSrcFromHash(p.asset.fileHash),
                    x: p.x,
                    y: p.y,
                    w: p.asset.w,
                    h: p.asset.h,
                    rot: p.rot,
                    blocks: p.asset.blocks,
                };
            }
            const def = getProp(p.prop)!;
            return {
                propId: def.id,
                src: builtInPropSrc(def.id),
                x: p.x,
                y: p.y,
                w: def.w,
                h: def.h,
                rot: p.rot,
                blocks: def.blocks,
            };
        }),
    };
}

// ---------------------------------------------------------------- placing

function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.addEventListener("load", () => resolve(img), { once: true });
        img.addEventListener("error", () => reject(new Error(`Could not load ${src}`)), { once: true });
        img.src = src;
    });
}

/**
 * Place one prop as an image shape. (x, y) is the top-left cell of its footprint *after* rotation;
 * w x h is the unrotated size. The image is rotated around the footprint's centre.
 */
export async function placeProp(
    assetId: number,
    fileHash: string,
    x: number,
    y: number,
    w: number,
    h: number,
    rot: number,
    blocks: boolean,
    layerName: LayerName = LayerName.Map,
): Promise<void> {
    const floor = floorState.currentFloor.value;
    if (floor === undefined) return;
    const layer = floorSystem.getLayer(floor, layerName);
    if (layer === undefined) return;

    const img = await loadImage(getImageSrcFromHash(fileHash));
    const [rw, rh] = propSize(w, h, rot);
    const centerX = (x + rw / 2) * CELL;
    const centerY = (y + rh / 2) * CELL;
    const asset = new Asset(
        img,
        toGP(centerX - (w * CELL) / 2, centerY - (h * CELL) / 2),
        w * CELL,
        h * CELL,
        assetId as AssetId,
        fileHash,
    );
    asset.setLoaded();
    asset.angle = (rot % 4) * (Math.PI / 2);
    asset.setLayer(layer.floor, layer.name);
    layer.addShape(asset, SyncMode.FULL_SYNC, InvalidationMode.WITH_LIGHT);
    if (blocks) propertiesSystem.setBlocksMovement(asset.id, true, FULL_SYNC);
}

/** Place the selected stamp centred on a cell. */
export async function placeStamp(selection: StampSelection, rotation: number, cx: number, cy: number): Promise<void> {
    // The squares, walls and every piece of furniture undo together
    await asOneUndoStep(() => placeStampNow(selection, rotation, cx, cy));
}

async function placeStampNow(selection: StampSelection, rotation: number, cx: number, cy: number): Promise<void> {
    const floorName = floorState.currentFloor.value?.name;
    if (floorName === undefined) return;
    const plan = planStamp(selection, rotation, cx, cy);
    if (plan === undefined) return;

    if (plan.prefab !== undefined) {
        const cells: CellChange[] = plan.prefab.cells.map(([x, y, style]) => [x, y, styleIdOf(style)]);
        const edges: EdgeChange[] = plan.prefab.edges.map(([key, value]) => [key, { ...value }]);
        mapBuilderSystem.applyDraftChanges(floorName, cells, edges);
    }

    if (plan.props.length === 0) return;
    const assets = plan.props.some((p) => p.propId !== undefined) ? await ensureStampAssets() : {};
    for (const p of plan.props) {
        const asset = p.propId !== undefined ? assets[p.propId] : { assetId: p.assetId!, fileHash: p.fileHash! };
        if (asset === undefined) continue;
        // oxlint-disable-next-line no-await-in-loop
        await placeProp(asset.assetId, asset.fileHash, p.x, p.y, p.w, p.h, p.rot, p.blocks);
    }
}

// ---------------------------------------------------------------- palette thumbnails

const THUMB_COLOURS: Record<string, string> = {
    plain: "#d8cfbd",
    stone: "#a9a59c",
    wood: "#a8743f",
    cave: "#7d756a",
    brick: "#a5543b",
};
const thumbCache = new Map<string, string>();

/** A small picture of a room or building for the palette: floor, walls, doors and furniture spots. */
export function prefabThumbnail(id: string, given?: Prefab): string {
    const cacheKey = given === undefined ? id : `${given.kind}:${id}`;
    const cached = thumbCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const prefab = given ?? getPrefab(id);
    if (prefab === undefined) return "";
    const size = 64;
    const scale = Math.floor((size - 6) / Math.max(prefab.w, prefab.h));
    const ox = Math.floor((size - prefab.w * scale) / 2);
    const oy = Math.floor((size - prefab.h * scale) / 2);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    for (const [x, y, style] of prefab.cells) {
        ctx.fillStyle = THUMB_COLOURS[style] ?? THUMB_COLOURS.plain!;
        ctx.fillRect(ox + x * scale, oy + y * scale, scale, scale);
    }
    const cells = new Set(prefab.cells.map(([x, y]) => `${x},${y}`));
    const overrides = new Map(prefab.edges.map(([k, v]) => [k, v.kind]));
    ctx.lineCap = "square";
    const line = (x1: number, y1: number, x2: number, y2: number, colour: string, width: number): void => {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(ox + x1 * scale, oy + y1 * scale);
        ctx.lineTo(ox + x2 * scale, oy + y2 * scale);
        ctx.stroke();
    };
    // Outer walls (floor next to empty), then overrides on top
    for (const [x, y] of prefab.cells) {
        if (!cells.has(`${x},${y - 1}`) && !overrides.has(`${x},${y},h`)) line(x, y, x + 1, y, "#2b2420", 2);
        if (!cells.has(`${x},${y + 1}`) && !overrides.has(`${x},${y + 1},h`))
            line(x, y + 1, x + 1, y + 1, "#2b2420", 2);
        if (!cells.has(`${x - 1},${y}`) && !overrides.has(`${x},${y},v`)) line(x, y, x, y + 1, "#2b2420", 2);
        if (!cells.has(`${x + 1},${y}`) && !overrides.has(`${x + 1},${y},v`))
            line(x + 1, y, x + 1, y + 1, "#2b2420", 2);
    }
    for (const [key, kind] of overrides) {
        const [xs, ys, o] = key.split(",");
        const x = Number(xs);
        const y = Number(ys);
        const colour = kind === "door" ? "#c98a3c" : kind === "window" ? "#7cc4e6" : "#2b2420";
        if (o === "h") line(x, y, x + 1, y, colour, kind === "wall" ? 2 : 3);
        else line(x, y, x, y + 1, colour, kind === "wall" ? 2 : 3);
    }
    for (const p of prefab.props) {
        const def = getProp(p.prop);
        if (def === undefined) continue;
        const [w, h] = propSize(def.w, def.h, p.rot);
        ctx.fillStyle = "rgba(60, 40, 20, 0.55)";
        ctx.fillRect(ox + p.x * scale + 1, oy + p.y * scale + 1, w * scale - 2, h * scale - 2);
    }
    const url = canvas.toDataURL();
    thumbCache.set(cacheKey, url);
    return url;
}
