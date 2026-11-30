/**
 * Turns published Map Builder data into real shapes, so the existing vision, movement and door
 * systems (and every other client) treat them exactly like hand-made ones.
 *
 * Everything is an ordinary open Polygon on the map layer, locked, with options.skipDraw (the Map
 * Builder renderer draws them) and options.mapBuilder = { kind, key } so they can be found and diffed:
 *   - wall:   VisionBlock.Complete + blocksMovement
 *   - door:   like a wall, plus the existing door system (toggle mode "both"); locked doors only
 *             let players *request* opening, unlocked doors open on click
 *   - window: blocks movement but not vision, and is an ambient-light barrier so daylight enters
 *             as a cone (like through an open door) instead of flooding the room
 *
 * Doors and windows are keyed by their cell edge, so a door keeps its open/closed state and
 * permissions across bakes. Everything is added/removed in one batch and vision is recalculated
 * once, on this client and (through MapBuilder.Walls.Sync) on every other client.
 */

import type { ApiShape } from "../../apiTypes";
import { toGP } from "../../core/geometry";
import type { GlobalId, LocalId } from "../../core/id";
import { InvalidationMode, NO_SYNC, SERVER_SYNC, SyncMode } from "../../core/models/types";
import { getGlobalId, getShapeFromGlobal } from "../id";
import type { IShape } from "../interfaces/shape";
import { LayerName } from "../models/floor";
import type { FloorId } from "../models/floor";
import type { ServerShapeOptions } from "../models/shapes";
import {
    createServerDataFromCompact,
    fromSystemForm,
    instantiateCompactForm,
    loadFromServer,
} from "../shapes/transformations";
import { deleteShapes } from "../shapes/utils";
import { Polygon } from "../shapes/variants/polygon";
import { floorSystem } from "../systems/floors";
import { doorSystem } from "../systems/logic/door";
import type { Permissions } from "../systems/logic/models";
import { getProperties } from "../systems/properties/state";
import { VisionBlock } from "../systems/properties/types";
import { visionState, VisibilityMode } from "../vision/state";

import { sendWallsSync } from "./api";
import type { MapBuilderWallsSyncData } from "./api";
import type { GridLayerData } from "./grid";
import { edgeEndpoints, traceOutline } from "./outline";
import { mapBuilderState } from "./state";

/** World units per cell. PlanarAlly's grid is always 50 world units per cell; zoom does the scaling. */
export const CELL = 50;
const WALL_LINE_WIDTH = 6;
/** Door shapes are clicked through their line width, so make them easy to hit (about a quarter of a cell). */
const DOOR_LINE_WIDTH = 12; // must be a whole number: the server stores line widths as integers

export type MapBuilderShapeKind = "wall" | "door" | "window";

export interface MapBuilderShapeTag {
    kind: MapBuilderShapeKind;
    key: string;
}

export function getMapBuilderTag(shape: IShape): MapBuilderShapeTag | undefined {
    const tag = shape.options.mapBuilder;
    if (tag === undefined || typeof tag !== "object" || typeof tag.key !== "string") return undefined;
    return tag;
}

export function doorPermissions(locked: boolean): Permissions {
    return locked
        ? { enabled: [], request: ["default"], disabled: [] }
        : { enabled: ["default"], request: [], disabled: [] };
}

function isLockedPermissions(
    p: Readonly<{ enabled: readonly string[]; request: readonly string[] }> | undefined,
): boolean {
    return p !== undefined && p.request.includes("default") && !p.enabled.includes("default");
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

// ---------------------------------------------------------------- desired shapes

interface DesiredShape {
    kind: MapBuilderShapeKind;
    key: string;
    points: [number, number][];
    locked: boolean;
}

/** Shape keys: walls by geometry, doors/windows by their edge (so state survives rebakes). */
function desiredShapes(data: GridLayerData): Map<string, DesiredShape> {
    const outline = traceOutline(data.cellPoints(), data.edgeKinds());
    const out = new Map<string, DesiredShape>();
    for (const wall of outline.walls) {
        // Closed loops are stored as open polylines that return to their first point:
        // a closed polygon with Complete vision blocking would hide the whole room.
        const points = wall.closed ? [...wall.points, wall.points[0]!] : wall.points;
        out.set(`wall:${wall.key}`, { kind: "wall", key: wall.key, points, locked: false });
    }
    for (const door of outline.doors) {
        const locked = data.edges.get(door.key)?.locked ?? false;
        out.set(`door:${door.key}`, { kind: "door", key: door.key, points: edgeEndpoints(door.key), locked });
    }
    for (const win of outline.windows) {
        out.set(`window:${win.key}`, { kind: "window", key: win.key, points: edgeEndpoints(win.key), locked: false });
    }
    return out;
}

function createShape(desired: DesiredShape): Polygon {
    const world = desired.points.map(([x, y]) => toGP(x * CELL, y * CELL));
    const isWindow = desired.kind === "window";
    const shape = new Polygon(
        world[0]!,
        world.slice(1),
        {
            openPolygon: true,
            lineWidth: [desired.kind === "door" ? DOOR_LINE_WIDTH : WALL_LINE_WIDTH],
            isSnappable: false,
        },
        {
            strokeColour: ["#2b2420"],
            blocksVision: isWindow ? VisionBlock.No : VisionBlock.Complete,
            blocksMovement: true,
            isLocked: true,
            name: `Map Builder ${desired.kind}`,
        },
    );
    shape.options.skipDraw = true;
    shape.options.mapBuilder = { kind: desired.kind, key: desired.key };
    if (isWindow) shape.options.ambientBarrier = true;
    if (desired.kind === "door") {
        // Stored in the shape options so the server and other clients get the door settings
        (shape.options as Partial<ServerShapeOptions>).door = {
            toggleMode: "both",
            permissions: doorPermissions(desired.locked),
        };
    }
    return shape;
}

/** Register a freshly created door with the door system on this client. */
function informDoor(id: LocalId, locked: boolean): void {
    doorSystem.toggle(id, true, NO_SYNC);
    doorSystem.setToggleMode(id, "both", NO_SYNC);
    doorSystem.setPermissions(id, doorPermissions(locked), NO_SYNC);
}

/**
 * DM side of a bake: regenerate the generated shapes of one floor from its published data,
 * only touching shapes that actually changed.
 */
export async function syncWallsForFloor(floorName: string, data: GridLayerData): Promise<void> {
    const floor = floorSystem.getFloor({ name: floorName }, false);
    if (floor === undefined) return;
    const layer = floorSystem.getLayer(floor, LayerName.Map);
    if (layer === undefined) return;

    let start = performance.now();
    const desired = desiredShapes(data);
    mapBuilderState.timings.trace = performance.now() - start;

    start = performance.now();
    const existing = new Map<string, IShape[]>();
    for (const shape of layer.getShapes({ onlyInView: false })) {
        const tag = getMapBuilderTag(shape);
        if (tag === undefined) continue;
        const id = `${tag.kind ?? "wall"}:${tag.key}`;
        const list = existing.get(id);
        if (list === undefined) existing.set(id, [shape]);
        else list.push(shape);
    }

    const toRemove: IShape[] = [];
    for (const [id, shapes] of existing) {
        const want = desired.get(id);
        if (want === undefined) {
            toRemove.push(...shapes);
            continue;
        }
        toRemove.push(...shapes.slice(1)); // duplicates
        // A kept door whose lock flag changed: update its permissions through the normal door sync
        if (want.kind === "door") {
            const door = shapes[0]!;
            if (isLockedPermissions(doorSystem.getPermissions(door.id)) !== want.locked) {
                doorSystem.setPermissions(door.id, doorPermissions(want.locked), SERVER_SYNC);
            }
        }
    }
    const toAdd = [...desired].filter(([id]) => !existing.has(id)).map(([, d]) => d);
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
    for (const d of toAdd) {
        const shape = createShape(d);
        layer.addShape(shape, SyncMode.NO_SYNC, invalidation);
        if (d.kind === "door") informDoor(shape.id, d.locked);
        added.push(createServerDataFromCompact(fromSystemForm(shape.id)));
    }

    sendWallsSync({ floor: floorName, add: added, remove: removedIds });
    mapBuilderState.timings.sync = performance.now() - start;

    recalculate(floor.id);
    layer.invalidate(false);
    return Promise.resolve();
}

/** Everyone else: apply a batch of generated shape changes sent by the DM. */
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

// ---------------------------------------------------------------- door state for the renderer

/** Open/closed state of every generated door on a floor, keyed by edge key. Missing = closed. */
export function getDoorStates(floorId: FloorId): Map<string, { open: boolean; locked: boolean }> {
    const out = new Map<string, { open: boolean; locked: boolean }>();
    const floor = floorSystem.getFloor({ id: floorId }, false);
    if (floor === undefined) return out;
    const layer = floorSystem.getLayer(floor, LayerName.Map);
    if (layer === undefined) return out;
    for (const shape of layer.getShapes({ onlyInView: false })) {
        const tag = getMapBuilderTag(shape);
        if (tag?.kind !== "door") continue;
        const props = getProperties(shape.id);
        out.set(tag.key, {
            open: props !== undefined && !props.blocksMovement,
            locked: isLockedPermissions(doorSystem.getPermissions(shape.id)),
        });
    }
    return out;
}
