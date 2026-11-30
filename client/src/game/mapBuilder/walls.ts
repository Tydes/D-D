/**
 * Turns published Map Builder data into real wall shapes, so the existing vision and movement
 * systems (and every other client) treat them exactly like hand-drawn walls.
 *
 * Generated walls are ordinary open Polygons on the map layer:
 *   - VisionBlock.Complete + blocksMovement
 *   - isLocked, and options.skipDraw (the Map Builder renderer draws them instead)
 *   - options.mapBuilder = { kind: "wall", key } so they can be found and diffed on the next bake
 *
 * Everything is added/removed in one batch and vision is recalculated once, on this client and
 * (through MapBuilder.Walls.Sync) on every other client.
 */

import type { ApiShape } from "../../apiTypes";
import { toGP } from "../../core/geometry";
import type { GlobalId } from "../../core/id";
import { InvalidationMode, SyncMode } from "../../core/models/types";
import { getGlobalId, getShapeFromGlobal } from "../id";
import type { IShape } from "../interfaces/shape";
import { LayerName } from "../models/floor";
import type { FloorId } from "../models/floor";
import {
    createServerDataFromCompact,
    fromSystemForm,
    instantiateCompactForm,
    loadFromServer,
} from "../shapes/transformations";
import { deleteShapes } from "../shapes/utils";
import { Polygon } from "../shapes/variants/polygon";
import { floorSystem } from "../systems/floors";
import { VisionBlock } from "../systems/properties/types";
import { visionState, VisibilityMode } from "../vision/state";

import { sendWallsSync } from "./api";
import type { MapBuilderWallsSyncData } from "./api";
import type { GridLayerData } from "./grid";
import { traceOutline } from "./outline";
import { mapBuilderState } from "./state";

/** World units per cell. PlanarAlly's grid is always 50 world units per cell; zoom does the scaling. */
export const CELL = 50;
const WALL_LINE_WIDTH = 6;

export interface MapBuilderShapeTag {
    kind: "wall";
    key: string;
}

export function getMapBuilderTag(shape: IShape): MapBuilderShapeTag | undefined {
    const tag = shape.options.mapBuilder;
    if (tag === undefined || typeof tag !== "object" || typeof tag.key !== "string") return undefined;
    return tag;
}

function useBatchedVision(): boolean {
    // In the iterative mode shapes are inserted one by one anyway, so batching isn't possible (or needed)
    return visionState.state.mode === VisibilityMode.TRIANGLE;
}

function recalculate(floorId: FloorId): void {
    const start = performance.now();
    if (useBatchedVision()) {
        visionState.recalculateVision(floorId);
        visionState.recalculateMovement(floorId);
    }
    floorSystem.invalidateVisibleFloors();
    mapBuilderState.timings.vision = performance.now() - start;
}

function createWallShape(points: [number, number][], key: string): Polygon {
    const world = points.map(([x, y]) => toGP(x * CELL, y * CELL));
    const shape = new Polygon(
        world[0]!,
        world.slice(1),
        { openPolygon: true, lineWidth: [WALL_LINE_WIDTH], isSnappable: false },
        {
            strokeColour: ["#2b2420"],
            blocksVision: VisionBlock.Complete,
            blocksMovement: true,
            isLocked: true,
            name: "Map Builder wall",
        },
    );
    shape.options.skipDraw = true;
    shape.options.mapBuilder = { kind: "wall", key };
    return shape;
}

/**
 * DM side of a bake: regenerate the wall shapes of one floor from its published data,
 * only touching walls that actually changed.
 */
export async function syncWallsForFloor(floorName: string, data: GridLayerData): Promise<void> {
    const floor = floorSystem.getFloor({ name: floorName }, false);
    if (floor === undefined) return;
    const layer = floorSystem.getLayer(floor, LayerName.Map);
    if (layer === undefined) return;

    let start = performance.now();
    const outline = traceOutline(data.cellPoints(), data.edgeKinds());
    mapBuilderState.timings.trace = performance.now() - start;

    start = performance.now();
    // Index the existing generated walls by key
    const existing = new Map<string, IShape[]>();
    for (const shape of layer.getShapes({ onlyInView: false })) {
        const tag = getMapBuilderTag(shape);
        if (tag === undefined) continue;
        const list = existing.get(tag.key);
        if (list === undefined) existing.set(tag.key, [shape]);
        else list.push(shape);
    }

    const desired = new Map<string, [number, number][]>();
    for (const wall of outline.walls) {
        // Closed loops are stored as open polylines that return to their first point:
        // a closed polygon with Complete vision blocking would hide the whole room.
        const points = wall.closed ? [...wall.points, wall.points[0]!] : wall.points;
        desired.set(wall.key, points);
    }

    const toRemove: IShape[] = [];
    for (const [key, shapes] of existing) {
        if (!desired.has(key)) toRemove.push(...shapes);
        else toRemove.push(...shapes.slice(1)); // duplicates
    }
    const toAdd: [string, [number, number][]][] = [];
    for (const [key, points] of desired) {
        if (!existing.has(key)) toAdd.push([key, points]);
    }
    mapBuilderState.timings.diff = performance.now() - start;

    if (toRemove.length === 0 && toAdd.length === 0) return;

    start = performance.now();
    const removedIds: GlobalId[] = [];
    for (const shape of toRemove) {
        const gid = getGlobalId(shape.id);
        if (gid !== undefined) removedIds.push(gid);
    }
    if (toRemove.length > 0) deleteShapes(toRemove, SyncMode.NO_SYNC, !useBatchedVision());

    const invalidation = useBatchedVision() ? InvalidationMode.NO : InvalidationMode.NORMAL;
    const added: ApiShape[] = [];
    for (const [key, points] of toAdd) {
        const shape = createWallShape(points, key);
        layer.addShape(shape, SyncMode.NO_SYNC, invalidation);
        added.push(createServerDataFromCompact(fromSystemForm(shape.id)));
    }

    const payload: MapBuilderWallsSyncData = { floor: floorName, add: added, remove: removedIds };
    sendWallsSync(payload);
    mapBuilderState.timings.sync = performance.now() - start;

    recalculate(floor.id);
    layer.invalidate(false);
    return Promise.resolve();
}

/** Everyone else: apply a batch of generated wall changes sent by the DM. */
export async function handleWallsSync(data: MapBuilderWallsSyncData): Promise<void> {
    const floor = floorSystem.getFloor({ name: data.floor }, false);
    if (floor === undefined) return;
    const layer = floorSystem.getLayer(floor, LayerName.Map);
    if (layer === undefined) return;

    const batched = useBatchedVision();

    const toRemove = data.remove.map((uuid) => getShapeFromGlobal(uuid as GlobalId)).filter((s) => s !== undefined);
    if (toRemove.length > 0) deleteShapes(toRemove, SyncMode.NO_SYNC, !batched);

    const invalidation = batched ? InvalidationMode.NO : InvalidationMode.NORMAL;
    for (const serverShape of data.add) {
        // oxlint-disable-next-line no-await-in-loop
        const compact = await loadFromServer(serverShape, floor.id, LayerName.Map);
        instantiateCompactForm(compact, "load", (shape) => layer.addShape(shape, SyncMode.NO_SYNC, invalidation));
    }

    recalculate(floor.id);
    layer.invalidate(false);
}
