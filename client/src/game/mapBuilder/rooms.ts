/**
 * Rooms: painted areas enclosed by walls, doors and windows.
 *
 * Detection is a flood fill over painted squares. Two neighbouring squares are in the same room unless
 * the edge between them holds a wall, door or window. Each room is identified by its anchor: its first
 * square in reading order (top row first, then left to right). Room details (name, notes, ...) are
 * stored per floor in the Map Builder settings, keyed by anchor. When a room changes shape, the
 * details follow it as long as the old anchor is still one of its squares.
 */

import type { GridLayerData, RoomInfo } from "./grid";
import { parseCell } from "./grid";

export interface DetectedRoom {
    anchor: string;
    cells: [number, number][];
    /** Square to put the label on: the room's square closest to its centre */
    labelCell: [number, number];
}

function blocked(layer: GridLayerData, key: string): boolean {
    const kind = layer.edges.get(key)?.kind;
    return kind === "wall" || kind === "door" || kind === "window";
}

const cache = new WeakMap<GridLayerData, { version: number; rooms: DetectedRoom[] }>();

export function detectRooms(layer: GridLayerData): DetectedRoom[] {
    const cached = cache.get(layer);
    if (cached?.version === layer.version) return cached.rooms;

    const seen = new Set<string>();
    const rooms: DetectedRoom[] = [];
    // Reading order, so anchors and automatic numbers are stable and predictable
    const keys = [...layer.cells.keys()].map((k) => parseCell(k)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);

    for (const [sx, sy] of keys) {
        const startKey = `${sx},${sy}`;
        if (seen.has(startKey)) continue;
        seen.add(startKey);
        const cells: [number, number][] = [];
        const stack: [number, number][] = [[sx, sy]];
        while (stack.length > 0) {
            const [x, y] = stack.pop()!;
            cells.push([x, y]);
            // [neighbour x, neighbour y, edge key between the two squares]
            const neighbours: [number, number, string][] = [
                [x + 1, y, `${x + 1},${y},v`],
                [x - 1, y, `${x},${y},v`],
                [x, y + 1, `${x},${y + 1},h`],
                [x, y - 1, `${x},${y},h`],
            ];
            for (const [nx, ny, edge] of neighbours) {
                const nk = `${nx},${ny}`;
                if (seen.has(nk) || !layer.cells.has(nk) || blocked(layer, edge)) continue;
                seen.add(nk);
                stack.push([nx, ny]);
            }
        }
        rooms.push({ anchor: startKey, cells, labelCell: labelCellOf(cells) });
    }
    cache.set(layer, { version: layer.version, rooms });
    return rooms;
}

function labelCellOf(cells: [number, number][]): [number, number] {
    let cx = 0;
    let cy = 0;
    for (const [x, y] of cells) {
        cx += x + 0.5;
        cy += y + 0.5;
    }
    cx /= cells.length;
    cy /= cells.length;
    let best = cells[0]!;
    let bestD = Infinity;
    for (const c of cells) {
        const d = (c[0] + 0.5 - cx) ** 2 + (c[1] + 0.5 - cy) ** 2;
        if (d < bestD) {
            bestD = d;
            best = c;
        }
    }
    return best;
}

export interface RoomView extends DetectedRoom {
    info: RoomInfo;
    /** The number shown: the stored one, or its place in reading order */
    number: number;
}

export function emptyRoomInfo(anchor: string): RoomInfo {
    return { anchor, number: null, name: "", description: "", notes: "", encounter: "", show: false };
}

/** Pair detected rooms with their stored details. */
export function roomViews(layer: GridLayerData, stored: readonly RoomInfo[] | undefined): RoomView[] {
    const rooms = detectRooms(layer);
    const byAnchor = new Map((stored ?? []).map((r) => [r.anchor, r]));
    const used = new Set<string>();
    return rooms.map((room, index) => {
        // Exact anchor first, otherwise any stored room whose anchor is now inside this one
        let info = byAnchor.get(room.anchor);
        if (info === undefined || used.has(info.anchor)) {
            info = undefined;
            const cellSet = new Set(room.cells.map(([x, y]) => `${x},${y}`));
            for (const r of stored ?? []) {
                if (!used.has(r.anchor) && cellSet.has(r.anchor)) {
                    info = r;
                    break;
                }
            }
        }
        if (info !== undefined) used.add(info.anchor);
        const merged: RoomInfo = { ...(info ?? emptyRoomInfo(room.anchor)), anchor: room.anchor };
        return { ...room, info: merged, number: merged.number ?? index + 1 };
    });
}

/** The room containing a square, if any. */
export function roomAt(views: readonly RoomView[], x: number, y: number): RoomView | undefined {
    return views.find((v) => v.cells.some(([cx, cy]) => cx === x && cy === y));
}
