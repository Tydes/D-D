import type { ApiShape } from "../../apiTypes";
import { socket } from "../api/socket";

import type { CellChange, EdgeChange, ServerCells, ServerEdges } from "./grid";

// ---- payloads (kept in sync with server/src/api/socket/map_builder.py)

export interface MapBuilderSetData {
    floor: string;
    cellSize: number;
    publishedCells: ServerCells;
    publishedEdges: ServerEdges;
    editing: boolean;
    // only sent to the DM
    cells?: ServerCells;
    edges?: ServerEdges;
}

export interface MapBuilderCellsData {
    floor: string;
    changes: CellChange[];
}

export interface MapBuilderEdgesData {
    floor: string;
    changes: EdgeChange[];
}

export interface MapBuilderEditingData {
    floor: string;
    editing: boolean;
}

export interface MapBuilderPublishedData {
    floor: string;
    publishedCells: ServerCells;
    publishedEdges: ServerEdges;
}

export interface MapBuilderWallsSyncData {
    floor: string;
    layer?: string;
    add: ApiShape[];
    remove: string[];
}

// ---- emits

export function sendCells(data: MapBuilderCellsData): void {
    if (data.changes.length === 0) return;
    socket.emit("MapBuilder.Cells.Set", data);
}

export function sendEdges(data: MapBuilderEdgesData): void {
    if (data.changes.length === 0) return;
    socket.emit("MapBuilder.Edges.Set", data);
}

export function sendEditing(data: MapBuilderEditingData): void {
    socket.emit("MapBuilder.Editing.Set", data);
}

export function sendBake(floor: string): void {
    socket.emit("MapBuilder.Bake", { floor });
}

export function sendWallsSync(data: MapBuilderWallsSyncData): void {
    socket.emit("MapBuilder.Walls.Sync", data);
}
