import type { ApiShape } from "../../apiTypes";
import { socket } from "../api/socket";

import type { CellChange, EdgeChange, FloorSettings, ServerCells, ServerEdges } from "./grid";

// ---- payloads (kept in sync with server/src/api/socket/map_builder.py)

export interface MapBuilderSetData {
    floor: string;
    cellSize: number;
    publishedCells: ServerCells;
    publishedEdges: ServerEdges;
    publishedTerrain?: ServerCells;
    editing: boolean;
    settings?: FloorSettings;
    /** Only sent to players: the squares this player has explored */
    explored?: ServerCells;
    // only sent to the DM
    cells?: ServerCells;
    edges?: ServerEdges;
    terrain?: ServerCells;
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
    publishedTerrain?: ServerCells;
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

export function sendTerrain(data: MapBuilderCellsData): void {
    if (data.changes.length === 0) return;
    socket.emit("MapBuilder.Terrain.Set", data);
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

export function sendExplored(floor: string, cells: [number, number][]): void {
    if (cells.length === 0) return;
    socket.emit("MapBuilder.Explored.Add", { floor, cells });
}

export function sendExploredReset(floor: string): void {
    socket.emit("MapBuilder.Explored.Reset", { floor });
}

export function sendSettings(floor: string, settings: FloorSettings): void {
    socket.emit("MapBuilder.Settings.Set", { floor, settings });
}
