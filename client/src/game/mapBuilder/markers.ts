/**
 * DM markers: encounter, trap, treasure, monster and NPC badges.
 *
 * Markers are ordinary image shapes on the DM layer, which players never receive. The images are
 * built-in stamps (server/static/img/stamps/marker-*.png, original art) installed as assets the same
 * way as props, so markers are recognised by their file hash.
 */

import { reactive } from "vue";

import type { GlobalPoint } from "../../core/geometry";
import type { IAsset } from "../interfaces/shapes/asset";
import { LayerName } from "../models/floor";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";

import { ensureStampAssets, placeProp } from "./stampPlacement";
import { CELL } from "./walls";

export const MARKER_TYPES = ["encounter", "trap", "treasure", "monster", "npc"] as const;
export type MarkerType = (typeof MARKER_TYPES)[number];

/** Marker file hash → type, filled in once the stamp assets are known. */
export const markerHashes = reactive(new Map<string, MarkerType>());

export async function loadMarkerHashes(): Promise<void> {
    if (markerHashes.size > 0) return;
    const assets = await ensureStampAssets();
    for (const type of MARKER_TYPES) {
        const asset = assets[`marker-${type}`];
        if (asset !== undefined) markerHashes.set(asset.fileHash, type);
    }
}

export async function placeMarker(type: MarkerType, cx: number, cy: number): Promise<void> {
    const assets = await ensureStampAssets();
    await loadMarkerHashes();
    const asset = assets[`marker-${type}`];
    if (asset === undefined) return;
    await placeProp(asset.assetId, asset.fileHash, cx, cy, 1, 1, 0, false, LayerName.Dm);
}

export interface PlacedMarker {
    shape: IAsset;
    type: MarkerType;
    cell: [number, number];
}

/** All markers on the current floor's DM layer. */
export function currentMarkers(): PlacedMarker[] {
    const floor = floorState.currentFloor.value;
    if (floor === undefined || markerHashes.size === 0) return [];
    const layer = floorSystem.getLayer(floor, LayerName.Dm);
    if (layer === undefined) return [];
    const out: PlacedMarker[] = [];
    for (const shape of layer.getShapes({ onlyInView: false })) {
        if (shape.type !== "assetrect") continue;
        const asset = shape as IAsset;
        const type = markerHashes.get(asset.assetHash.value);
        if (type === undefined) continue;
        const c = shape.center;
        out.push({ shape: asset, type, cell: [Math.floor(c.x / CELL), Math.floor(c.y / CELL)] });
    }
    return out;
}

export function markerAt(point: GlobalPoint): PlacedMarker | undefined {
    return currentMarkers().find((m) => m.shape.contains(point));
}
