import type { GlobalPoint } from "../../core/geometry";
import type { LocalId } from "../../core/id";
import type { LayerName } from "../models/floor";
import type { CompactForm } from "../shapes/transformations";

export type Operation =
    | FloorMoveOperation
    | GroupOperation
    | LayerMoveOperation
    | MapBuilderOperation
    | MovementOperation
    | ResizeOperation
    | RotationOperation
    | ShapeAddOperation
    | ShapeRemoveOperation;

/** Several changes that undo/redo as one step (e.g. a stamp: its squares plus each piece of furniture). */
export interface GroupOperation {
    type: "group";
    operations: Operation[];
}

// MOVEMENT
export interface ShapeMovementOperation {
    uuid: LocalId;
    from: [number, number];
    to: [number, number];
}

export interface MovementOperation {
    type: "movement";
    shapes: ShapeMovementOperation[];
}

// RESIZE
interface ResizeOperation {
    type: "resize";
    // shapes: (RectResizeOperation | CircleResizeOperation | PolygonResizeOperation)[];
    uuid: LocalId;
    fromPoint: [number, number];
    toPoint: [number, number];
    resizePoint: number;
    retainAspectRatio: boolean;
}

// ROTATION

export interface ShapeRotationOperation {
    uuid: LocalId;
    from: number;
    to: number;
}

interface RotationOperation {
    type: "rotation";
    shapes: ShapeRotationOperation[];
    center: GlobalPoint;
}

// FLOOR CHANGE

interface FloorMoveOperation {
    type: "floormovement";
    from: number;
    to: number;
    shapes: LocalId[];
}

// LAYER CHANGE

interface LayerMoveOperation {
    type: "layermovement";
    from: LayerName;
    to: LayerName;
    shapes: LocalId[];
}

// SHAPE REMOVE

interface ShapeRemoveOperation {
    type: "shaperemove";
    shapes: CompactForm[];
    floor: string;
    layerName: LayerName;
}

// SHAPE ADD

interface ShapeAddOperation {
    type: "shapeadd";
    shapes: CompactForm[];
    floor: string;
    layerName: LayerName;
}

// MAP BUILDER
export interface MapBuilderOperation {
    type: "mapbuilder";
    floor: string;
    /** [x, y, style before, style after] (0 = empty) */
    cells: [number, number, number, number][];
    /** [edge key, value before, value after] (null = no override) */
    edges: [
        string,
        { kind: "wall" | "door" | "window"; locked?: boolean } | null,
        { kind: "wall" | "door" | "window"; locked?: boolean } | null,
    ][];
    /** Painted ground: [x, y, terrain before, terrain after] (0 = none). Missing in older steps. */
    terrain?: [number, number, number, number][];
}
