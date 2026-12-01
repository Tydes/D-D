/**
 * Random dungeon generator.
 *
 * 1. Scatter rectangular rooms in the area, keeping a gap between them (room for corridors and walls).
 * 2. Connect them: a minimum spanning tree over the room centres, plus a few extra links for loops.
 * 3. Dig L-shaped corridors between connected rooms. Where a corridor meets a room there's a door;
 *    wherever a corridor runs alongside a room without entering it, a wall keeps them apart.
 * 4. Optionally add secret rooms: small dead-end rooms reached through a secret door.
 *
 * Output is a list of draft changes (one undo step). Deterministic for a given seed.
 */

import type { CellChange, EdgeChange, EdgeValue, MapSize } from "./grid";
import type { FloorStyle } from "./textures";
import { styleIdOf } from "./textures";

export type DungeonSize = "small" | "medium" | "large";

export interface DungeonOptions {
    size: DungeonSize;
    roomStyle: FloorStyle;
    corridorStyle: FloorStyle;
    secretRooms: boolean;
    seed: number;
}

/** Area used when the map has no size of its own (squares). */
export const DUNGEON_AREA: Record<DungeonSize, number> = { small: 30, medium: 50, large: 80 };

const SETTINGS: Record<DungeonSize, { rooms: [number, number]; roomSize: [number, number]; secrets: number }> = {
    small: { rooms: [5, 7], roomSize: [3, 6], secrets: 1 },
    medium: { rooms: [9, 12], roomSize: [3, 7], secrets: 2 },
    large: { rooms: [15, 20], roomSize: [3, 9], secrets: 3 },
};

interface Room {
    x: number;
    y: number;
    w: number;
    h: number;
}

function rng(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function centre(r: Room): [number, number] {
    return [r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2)];
}

function overlaps(a: Room, b: Room, gap: number): boolean {
    return a.x - gap < b.x + b.w && b.x - gap < a.x + a.w && a.y - gap < b.y + b.h && b.y - gap < a.y + a.h;
}

/** Edge key between two neighbouring squares. */
export function edgeBetween(ax: number, ay: number, bx: number, by: number): string {
    if (ay === by) return `${Math.max(ax, bx)},${ay},v`;
    return `${ax},${Math.max(ay, by)},h`;
}

export interface GeneratedDungeon {
    cells: CellChange[];
    edges: EdgeChange[];
    rooms: number;
    secretRooms: number;
}

export function generateDungeon(area: MapSize, options: DungeonOptions): GeneratedDungeon {
    const random = rng(options.seed);
    const int = (min: number, max: number): number => min + Math.floor(random() * (max - min + 1));
    const cfg = SETTINGS[options.size];

    // 1. Rooms
    const wanted = int(...cfg.rooms);
    const rooms: Room[] = [];
    for (let attempt = 0; attempt < wanted * 40 && rooms.length < wanted; attempt++) {
        const w = int(...cfg.roomSize);
        const h = int(...cfg.roomSize);
        if (w + 2 > area.w || h + 2 > area.h) continue;
        const room = { x: int(area.x + 1, area.x + area.w - w - 1), y: int(area.y + 1, area.y + area.h - h - 1), w, h };
        if (rooms.some((r) => overlaps(r, room, 2))) continue;
        rooms.push(room);
    }

    // Which room (index) each square belongs to; -1 = corridor
    const owner = new Map<string, number>();
    rooms.forEach((r, i) => {
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) owner.set(`${x},${y}`, i);
    });

    // 2. Connections: Prim's minimum spanning tree, then some extra links
    const links: [number, number][] = [];
    if (rooms.length > 1) {
        const dist = (a: number, b: number): number => {
            const [ax, ay] = centre(rooms[a]!);
            const [bx, by] = centre(rooms[b]!);
            return Math.abs(ax - bx) + Math.abs(ay - by);
        };
        const inTree = new Set([0]);
        while (inTree.size < rooms.length) {
            let best: [number, number] | undefined;
            let bestD = Infinity;
            for (const a of inTree) {
                for (let b = 0; b < rooms.length; b++) {
                    if (inTree.has(b)) continue;
                    const d = dist(a, b);
                    if (d < bestD) {
                        bestD = d;
                        best = [a, b];
                    }
                }
            }
            links.push(best!);
            inTree.add(best![1]);
        }
        const extra = Math.max(1, Math.round(rooms.length * 0.15));
        for (let i = 0; i < extra; i++) {
            const a = int(0, rooms.length - 1);
            const b = int(0, rooms.length - 1);
            if (a !== b && !links.some(([p, q]) => (p === a && q === b) || (p === b && q === a))) links.push([a, b]);
        }
    }

    const doors = new Map<string, EdgeValue>();
    const corridor = new Set<string>();

    // 3. Corridors: walk an L-shaped path; squares outside rooms become corridor; room boundaries get doors
    const dig = (from: [number, number], to: [number, number], horizontalFirst: boolean, secretAt?: number): void => {
        const path: [number, number][] = [];
        let [x, y] = from;
        path.push([x, y]);
        const stepX = (): void => {
            while (x !== to[0]) {
                x += Math.sign(to[0] - x);
                path.push([x, y]);
            }
        };
        const stepY = (): void => {
            while (y !== to[1]) {
                y += Math.sign(to[1] - y);
                path.push([x, y]);
            }
        };
        if (horizontalFirst) {
            stepX();
            stepY();
        } else {
            stepY();
            stepX();
        }
        for (let i = 1; i < path.length; i++) {
            const [px, py] = path[i - 1]!;
            const [cx, cy] = path[i]!;
            const pk = `${px},${py}`;
            const ck = `${cx},${cy}`;
            if (!owner.has(ck)) corridor.add(ck);
            const po = owner.get(pk) ?? -1;
            const co = owner.get(ck) ?? -1;
            if (po !== co) {
                // Crossing into or out of a room
                const key = edgeBetween(px, py, cx, cy);
                const secret = secretAt !== undefined && (po === secretAt || co === secretAt);
                const existing = doors.get(key);
                if (existing === undefined || secret)
                    doors.set(key, secret ? { kind: "door", secret: true } : { kind: "door" });
            }
        }
    };
    for (const [a, b] of links) dig(centre(rooms[a]!), centre(rooms[b]!), random() < 0.5);

    // 4. Secret rooms: small rooms that hang off the nearest room through a secret door
    let secretCount = 0;
    if (options.secretRooms && rooms.length > 0) {
        for (let s = 0; s < cfg.secrets; s++) {
            for (let attempt = 0; attempt < 60; attempt++) {
                const w = int(2, 3);
                const h = int(2, 3);
                if (w + 2 > area.w || h + 2 > area.h) break;
                const room = {
                    x: int(area.x + 1, area.x + area.w - w - 1),
                    y: int(area.y + 1, area.y + area.h - h - 1),
                    w,
                    h,
                };
                if (rooms.some((r) => overlaps(r, room, 2))) continue;
                let touchesCorridor = false;
                for (let y = room.y - 1; y <= room.y + room.h && !touchesCorridor; y++) {
                    for (let x = room.x - 1; x <= room.x + room.w; x++) {
                        if (corridor.has(`${x},${y}`)) {
                            touchesCorridor = true;
                            break;
                        }
                    }
                }
                if (touchesCorridor) continue;
                const index = rooms.length;
                rooms.push(room);
                for (let y = room.y; y < room.y + room.h; y++) {
                    for (let x = room.x; x < room.x + room.w; x++) owner.set(`${x},${y}`, index);
                }
                // Nearest ordinary room
                const [sx, sy] = centre(room);
                let nearest = 0;
                let nearestD = Infinity;
                for (let i = 0; i < index - secretCount; i++) {
                    const [cx, cy] = centre(rooms[i]!);
                    const d = Math.abs(cx - sx) + Math.abs(cy - sy);
                    if (d < nearestD) {
                        nearestD = d;
                        nearest = i;
                    }
                }
                dig(centre(rooms[nearest]!), [sx, sy], random() < 0.5, index);
                secretCount++;
                break;
            }
        }
    }

    // Walls between corridors and rooms (where there's no door), so corridors don't merge into rooms
    const edges = new Map<string, EdgeValue>(doors);
    for (const key of corridor) {
        const [x, y] = key.split(",").map(Number) as [number, number];
        for (const [nx, ny] of [
            [x + 1, y],
            [x - 1, y],
            [x, y + 1],
            [x, y - 1],
        ] as [number, number][]) {
            if (!owner.has(`${nx},${ny}`)) continue;
            const edge = edgeBetween(x, y, nx, ny);
            if (!edges.has(edge)) edges.set(edge, { kind: "wall" });
        }
    }

    const roomStyle = styleIdOf(options.roomStyle);
    const corridorStyle = styleIdOf(options.corridorStyle);
    const cells: CellChange[] = [];
    for (const key of owner.keys()) {
        const [x, y] = key.split(",").map(Number) as [number, number];
        cells.push([x, y, roomStyle]);
    }
    for (const key of corridor) {
        const [x, y] = key.split(",").map(Number) as [number, number];
        cells.push([x, y, corridorStyle]);
    }
    return { cells, edges: [...edges], rooms: rooms.length - secretCount, secretRooms: secretCount };
}
