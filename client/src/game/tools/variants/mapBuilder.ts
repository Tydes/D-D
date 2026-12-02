import { l2g } from "../../../core/conversions";
import { toGP } from "../../../core/geometry";
import type { LocalPoint } from "../../../core/geometry";
import { GridType } from "../../../core/grid";
import { SyncMode } from "../../../core/models/types";
import { i18n } from "../../../i18n";
import { mapBuilderSystem } from "../../mapBuilder";
import {
    clickEdgeFeature,
    corridorCells,
    lineCells,
    rectangleCells,
    straightWallEdges,
} from "../../mapBuilder/brushes";
import type { Cell } from "../../mapBuilder/brushes";
import type { CellChange, EdgeChange } from "../../mapBuilder/grid";
import { registerLinkMenu, toggleLink } from "../../mapBuilder/links";
import { markerAt, placeMarker } from "../../mapBuilder/markers";
import { edgeKey } from "../../mapBuilder/outline";
import { clearPreview, preview, setPreview } from "../../mapBuilder/render";
import { roomAt, roomViews } from "../../mapBuilder/rooms";
import {
    clearSelection,
    copySelection,
    cutSelection,
    deleteSelection,
    duplicateSelection,
    rectKeys,
    setSelection,
    startPaste,
    withMirror,
} from "../../mapBuilder/selection";
import { placeStamp, planStamp } from "../../mapBuilder/stampPlacement";
import { mapBuilderState } from "../../mapBuilder/state";
import type { LightPreset, MapBuilderMode } from "../../mapBuilder/state";
import { styleIdOf } from "../../mapBuilder/textures";
import { CELL } from "../../mapBuilder/walls";
import { ToolName } from "../../models/tools";
import type { ITool, ToolFeatures, ToolPermission } from "../../models/tools";
import { deleteShapes } from "../../shapes/utils";
import { floorState } from "../../systems/floors/state";
import { gameState } from "../../systems/game/state";
import { locationSettingsState } from "../../systems/settings/location/state";
import { SelectFeatures } from "../models/select";
import { Tool } from "../tool";

import { LightMode, lightTool } from "./light";

/** Light presets: radii are in the location's distance unit (feet by default), like the Light tool. */
export const LIGHT_PRESETS: Record<
    LightPreset,
    { brightRadius: number; dimRadius: number; colour: string; angle: number }
> = {
    candle: { brightRadius: 5, dimRadius: 5, colour: "rgba(255, 185, 100, 0.45)", angle: 360 },
    torch: { brightRadius: 20, dimRadius: 20, colour: "rgba(255, 170, 80, 0.45)", angle: 360 },
    lantern: { brightRadius: 30, dimRadius: 30, colour: "rgba(255, 215, 140, 0.45)", angle: 360 },
};

function cellAt(lp: LocalPoint): Cell {
    const gp = l2g(lp);
    return [Math.floor(gp.x / CELL), Math.floor(gp.y / CELL)];
}

/** Position in (fractional) grid units. */
function gridPos(lp: LocalPoint): [number, number] {
    const gp = l2g(lp);
    return [gp.x / CELL, gp.y / CELL];
}

/** The cell edge closest to a point: the top/bottom/left/right side of the cell under the cursor. */
function edgeAt(lp: LocalPoint): string {
    const [fx, fy] = gridPos(lp);
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    const dx = fx - cx;
    const dy = fy - cy;
    const distances: [number, string][] = [
        [dy, edgeKey(cx, cy, "h")], // top
        [1 - dy, edgeKey(cx, cy + 1, "h")], // bottom
        [dx, edgeKey(cx, cy, "v")], // left
        [1 - dx, edgeKey(cx + 1, cy, "v")], // right
    ];
    distances.sort((a, b) => a[0] - b[0]);
    return distances[0]![1];
}

class MapBuilderTool extends Tool implements ITool {
    readonly toolName = ToolName.MapBuilder;
    readonly toolTranslation = i18n.global.t("tool.MapBuilder");

    state = mapBuilderState;

    private strokeStart: Cell | undefined;
    private lastCell: Cell | undefined;
    private strokeCells = new Map<string, CellChange>();
    private strokeEdges = new Map<string, EdgeChange>();
    /** Terrain strokes are shown live on the draft; these are the squares' values before the stroke */
    private terrainBefore = new Map<string, CellChange>();
    private wallStrokeErases = false;
    private wallStart: [number, number] | undefined;
    private lastStampCell: Cell | undefined;
    private wallFirstEdge: string | undefined;
    private shiftHeld = false;

    get permittedTools(): ToolPermission[] {
        return [{ name: ToolName.Select, features: { enabled: [SelectFeatures.Context] } }];
    }

    get isSquareGrid(): boolean {
        return locationSettingsState.raw.gridType.value === GridType.Square;
    }

    /** Modes that work on cell edges rather than cells. */
    get usesEdges(): boolean {
        return this.state.mode === "wall" || this.state.mode === "door" || this.state.mode === "window";
    }

    private get floorName(): string | undefined {
        return floorState.currentFloor.value?.name;
    }

    onSelect(): Promise<void> {
        this.state.toolActive = true;
        mapBuilderSystem.refreshUi();
        this.invalidate();
        return Promise.resolve();
    }

    onDeselect(): void {
        this.state.toolActive = false;
        preview.stamp = undefined;
        this.cancelStroke();
        preview.hoverEdge = undefined;
        this.invalidate();
    }

    /** Rebuild the stamp ghost at the last hovered cell (after moving, rotating or picking another stamp). */
    updateStampGhost(): void {
        if (this.state.mode !== "stamp" || this.lastStampCell === undefined) {
            preview.stamp = undefined;
        } else {
            const plan = planStamp(this.state.stamp, this.state.stampRotation, ...this.lastStampCell);
            preview.stamp =
                plan === undefined
                    ? undefined
                    : {
                          cells: plan.prefab?.cells.map(([x, y]) => [x, y]) ?? [],
                          edges: plan.prefab?.edges.map(([k, v]) => [k, v.kind]) ?? [],
                          props: plan.props.map((p) => ({ src: p.src, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot })),
                      };
        }
        this.invalidate();
    }

    rotateStamp(direction: 1 | -1): void {
        this.state.stampRotation = (this.state.stampRotation + direction + 4) % 4;
        this.updateStampGhost();
    }

    setMode(mode: MapBuilderMode): void {
        this.cancelStroke();
        this.state.mode = mode;
        if (!this.usesEdges) preview.hoverEdge = undefined;
        if (mode !== "stamp") preview.stamp = undefined;
        this.invalidate();
    }

    invalidate(): void {
        const name = this.floorName;
        if (name !== undefined) mapBuilderSystem.invalidate(name);
    }

    private canEdit(): boolean {
        return gameState.raw.isDm && this.isSquareGrid && this.floorName !== undefined;
    }

    /**
     * If the mouse is released over the toolbar (or anywhere off the map), the canvas never gets the
     * mouseup, and the stroke would be lost. A one-off window listener finishes it instead.
     */
    private readonly windowMouseUp = (): void => {
        if (this.active.value) void this.onUp();
    };

    private cancelStroke(): void {
        window.removeEventListener("mouseup", this.windowMouseUp);
        // An unfinished terrain stroke is put back
        if (this.terrainBefore.size > 0 && this.floorName !== undefined) {
            mapBuilderSystem.getGrid(this.floorName).draft.applyTerrain([...this.terrainBefore.values()]);
            this.terrainBefore.clear();
        }
        this.strokeStart = undefined;
        this.lastCell = undefined;
        this.strokeCells.clear();
        this.strokeEdges.clear();
        this.wallStart = undefined;
        this.wallFirstEdge = undefined;
        this.active.value = false;
        clearPreview();
    }

    private updatePreview(): void {
        const [cells, edges] = withMirror([...this.strokeCells.values()], [...this.strokeEdges.values()]);
        setPreview(this.floorName!, cells, edges);
        this.invalidate();
    }

    private setStrokeCells(cells: Cell[], style: number, replace: boolean): void {
        if (replace) this.strokeCells.clear();
        for (const [x, y] of cells) this.strokeCells.set(`${x},${y}`, [x, y, style]);
    }

    // ------------------------------------------------------------ mouse

    onDown(lp: LocalPoint, event: MouseEvent | TouchEvent | undefined): Promise<void> {
        if (!this.canEdit()) return Promise.resolve();
        if (event instanceof MouseEvent && event.button !== 0) return Promise.resolve();
        // Dragging across the map shouldn't select text in the panels around it
        if (event instanceof MouseEvent) event.preventDefault();
        this.shiftHeld = event?.shiftKey ?? false;

        const floor = this.floorName!;

        if (this.state.mode === "style") return Promise.resolve(); // the Style panel is all buttons

        if (this.state.mode === "stairs") {
            // Click a square to add stairs/a ladder to the chosen floor; click existing stairs to remove them
            const [cx, cy] = cellAt(lp);
            if (this.state.linkTarget !== "")
                toggleLink(floor, this.state.linkTarget, `${cx},${cy}`, this.state.linkLadder);
            this.invalidate();
            return Promise.resolve();
        }

        if (this.state.mode === "select") {
            // Drag a box to select squares; click a room to select it; Shift adds to the selection
            const cell = cellAt(lp);
            this.selectStart = cell;
            this.selectEnd = cell;
            this.selectAdd = this.shiftHeld;
            this.active.value = true;
            window.addEventListener("mouseup", this.windowMouseUp, { once: true });
            preview.selectRect = [cell[0], cell[1], cell[0], cell[1]];
            this.invalidate();
            return Promise.resolve();
        }

        if (this.state.mode === "markers") {
            // Click a marker to remove it, anywhere else to place the chosen one
            const hit = markerAt(l2g(lp));
            if (hit !== undefined) {
                deleteShapes([hit.shape], SyncMode.FULL_SYNC);
                this.state.markersVersion++;
            } else {
                const [cx, cy] = cellAt(lp);
                void placeMarker(this.state.markerType, cx, cy).then(() => this.state.markersVersion++);
            }
            return Promise.resolve();
        }

        if (this.state.mode === "rooms") {
            // Click a room to edit its details in the panel
            const [cx, cy] = cellAt(lp);
            const grid = mapBuilderSystem.peekGrid(floor);
            if (grid !== undefined) {
                const room = roomAt(roomViews(grid.draft, grid.settings.rooms), cx, cy);
                this.state.selectedRoom = room?.anchor;
                this.invalidate();
            }
            return Promise.resolve();
        }

        if (this.state.mode === "stamp") {
            const [cx, cy] = cellAt(lp);
            void placeStamp({ ...this.state.stamp }, this.state.stampRotation, cx, cy);
            return Promise.resolve();
        }

        if (this.state.mode === "light") {
            // Click an existing light to remove it, otherwise place the chosen preset in the middle of the square
            const gp = l2g(lp);
            const hit = lightTool.findShapeAt(gp);
            if (hit !== undefined && hit.mode === LightMode.PointLight) {
                deleteShapes([hit.shape], SyncMode.FULL_SYNC);
            } else {
                const [cx, cy] = cellAt(lp);
                lightTool.placeLight(toGP((cx + 0.5) * CELL, (cy + 0.5) * CELL), false, {
                    ...LIGHT_PRESETS[this.state.lightPreset],
                });
            }
            this.invalidate(); // redraw the light markers
            return Promise.resolve();
        }

        if (this.state.mode === "door" || this.state.mode === "window") {
            // Doors and windows are single clicks on an edge
            const key = edgeAt(lp);
            const draft = mapBuilderSystem.getGrid(floor).draft;
            const next = clickEdgeFeature(
                key,
                this.state.mode,
                draft.edges.get(key),
                (x, y) => draft.getCell(x, y) !== 0,
                this.shiftHeld,
                this.state.lockDc,
                this.state.secretDoor,
            );
            if (next !== undefined) mapBuilderSystem.applyDraftChanges(floor, ...withMirror([], [[key, next]]));
            return Promise.resolve();
        }

        const cell = cellAt(lp);
        this.strokeStart = cell;
        this.lastCell = cell;
        this.strokeCells.clear();
        this.strokeEdges.clear();
        this.active.value = true;
        window.addEventListener("mouseup", this.windowMouseUp, { once: true });

        if (this.state.mode === "terrain") {
            this.terrainBefore.clear();
            this.paintTerrain([cell]);
            return Promise.resolve();
        }

        if (this.state.mode === "wall") {
            const key = edgeAt(lp);
            const existing = mapBuilderSystem.peekGrid(floor)?.draft.edges.get(key);
            // Starting a stroke on an existing wall removes walls, otherwise it adds them
            this.wallStrokeErases = existing?.kind === "wall";
            this.wallStart = gridPos(lp);
            this.wallFirstEdge = key;
            this.strokeEdges.set(key, [key, this.wallStrokeErases ? null : { kind: "wall" }]);
        } else {
            this.applyMove(cell);
        }
        this.updatePreview();
        return Promise.resolve();
    }

    onMove(lp: LocalPoint, event: MouseEvent | TouchEvent | undefined): Promise<void> {
        if (!this.canEdit()) return Promise.resolve();

        if (this.state.mode === "select") {
            if (this.active.value && this.selectStart !== undefined) {
                const cell = cellAt(lp);
                this.selectEnd = cell;
                preview.selectRect = [this.selectStart[0], this.selectStart[1], cell[0], cell[1]];
                this.invalidate();
            }
            return Promise.resolve();
        }

        if (this.state.mode === "stamp") {
            this.lastStampCell = cellAt(lp);
            this.updateStampGhost();
            return Promise.resolve();
        }

        if (this.usesEdges) {
            if (this.active.value && this.wallStart !== undefined) {
                const end = gridPos(lp);
                const moved = Math.max(Math.abs(end[0] - this.wallStart[0]), Math.abs(end[1] - this.wallStart[1]));
                // Small movements keep the single clicked edge; real drags draw a straight wall
                const keys = moved < 0.5 ? [this.wallFirstEdge!] : straightWallEdges(this.wallStart, end);
                const value = this.wallStrokeErases ? null : ({ kind: "wall" } as const);
                this.strokeEdges.clear();
                for (const k of keys) this.strokeEdges.set(k, [k, value]);
                this.updatePreview();
                return Promise.resolve();
            }
            const key = edgeAt(lp);
            if (!this.active.value && preview.hoverEdge !== key) {
                preview.hoverEdge = key;
                this.invalidate();
            }
            return Promise.resolve();
        }

        if (!this.active.value || this.strokeStart === undefined) return Promise.resolve();
        this.shiftHeld = event?.shiftKey ?? this.shiftHeld;
        const cell = cellAt(lp);
        if (this.lastCell !== undefined && cell[0] === this.lastCell[0] && cell[1] === this.lastCell[1]) {
            return Promise.resolve();
        }
        if (this.state.mode === "terrain") {
            this.paintTerrain(lineCells(this.lastCell ?? cell, cell));
            this.lastCell = cell;
            return Promise.resolve();
        }
        this.applyMove(cell);
        this.updatePreview();
        return Promise.resolve();
    }

    private applyMove(cell: Cell): void {
        const start = this.strokeStart!;
        const mode = this.state.mode;
        if (mode === "paint" || mode === "erase") {
            const style = mode === "paint" ? styleIdOf(this.state.floorStyle) : 0;
            this.setStrokeCells(lineCells(this.lastCell ?? cell, cell), style, false);
        } else if (mode === "rect") {
            // Shift + drag erases a rectangle
            this.setStrokeCells(
                rectangleCells(start, cell),
                this.shiftHeld ? 0 : styleIdOf(this.state.floorStyle),
                true,
            );
        } else if (mode === "corridor") {
            this.setStrokeCells(
                corridorCells(start, cell, this.state.corridorWidth, this.shiftHeld),
                styleIdOf(this.state.floorStyle),
                true,
            );
        }
        this.lastCell = cell;
    }

    onUp(): Promise<void> {
        if (!this.active.value) return Promise.resolve();
        const floor = this.floorName;
        if (this.state.mode === "select") {
            this.finishSelection();
            return Promise.resolve();
        }
        if (this.state.mode === "terrain") {
            this.finishTerrain();
            return Promise.resolve();
        }
        const [cells, edges] = withMirror([...this.strokeCells.values()], [...this.strokeEdges.values()]);
        this.cancelStroke();
        if (floor !== undefined) mapBuilderSystem.applyDraftChanges(floor, cells, edges);
        return Promise.resolve();
    }

    // ------------------------------------------------------------ terrain mode

    /** Paint (or rub out, with Shift or the "None" swatch) the brush around each square, shown straight away. */
    private paintTerrain(centres: Cell[]): void {
        const floor = this.floorName;
        if (floor === undefined) return;
        const draft = mapBuilderSystem.getGrid(floor).draft;
        const id = this.shiftHeld ? 0 : this.state.terrain;
        const size = this.state.terrainBrush;
        const lo = -Math.floor((size - 1) / 2);
        const brush: CellChange[] = [];
        for (const [cx, cy] of centres) {
            for (let dy = lo; dy < lo + size; dy++) {
                for (let dx = lo; dx < lo + size; dx++) brush.push([cx + dx, cy + dy, id]);
            }
        }
        const [mirrored] = withMirror(brush, []);
        const live: CellChange[] = [];
        for (const [x, y, value] of mirrored) {
            const key = `${x},${y}`;
            if (!this.terrainBefore.has(key)) this.terrainBefore.set(key, [x, y, draft.getTerrain(x, y)]);
            if (draft.getTerrain(x, y) !== value) live.push([x, y, value]);
        }
        if (live.length === 0) return;
        draft.applyTerrain(live);
        this.invalidate();
    }

    /** Put the squares back as they were, then make the stroke one real change (saved, sent and undoable). */
    private finishTerrain(): void {
        const floor = this.floorName;
        const before = [...this.terrainBefore.values()];
        this.terrainBefore.clear();
        this.cancelStroke();
        if (floor === undefined || before.length === 0) return;
        const draft = mapBuilderSystem.getGrid(floor).draft;
        const after: CellChange[] = before.map(([x, y]) => [x, y, draft.getTerrain(x, y)]);
        draft.applyTerrain(before);
        mapBuilderSystem.applyDraftChanges(floor, [], [], { undo: true }, after);
        this.invalidate();
    }

    // ------------------------------------------------------------ select mode

    private selectStart: [number, number] | undefined;
    private selectEnd: [number, number] | undefined;
    private selectAdd = false;

    private finishSelection(): void {
        const start = this.selectStart;
        const end = this.selectEnd;
        this.selectStart = undefined;
        this.selectEnd = undefined;
        this.active.value = false;
        window.removeEventListener("mouseup", this.windowMouseUp);
        preview.selectRect = undefined;
        if (start === undefined || end === undefined) return;
        if (start[0] === end[0] && start[1] === end[1]) {
            // A click picks the whole room under the mouse (or clears the selection on empty ground)
            const grid = mapBuilderSystem.peekGrid(this.floorName!);
            const room = grid === undefined ? undefined : roomAt(roomViews(grid.draft, grid.settings.rooms), ...start);
            if (room !== undefined)
                setSelection(
                    room.cells.map(([x, y]) => `${x},${y}`),
                    this.selectAdd,
                );
            else if (!this.selectAdd) clearSelection();
        } else {
            setSelection(rectKeys(start[0], start[1], end[0], end[1]), this.selectAdd);
        }
        this.invalidate();
    }

    // ------------------------------------------------------------ keyboard

    private handleSelectionKeys(event: KeyboardEvent): boolean {
        const ctrl = event.ctrlKey || event.metaKey;
        const key = event.key.toLowerCase();
        if (ctrl && key === "v" && this.state.hasClipboard) {
            event.preventDefault();
            startPaste();
            this.invalidate();
            return true;
        }
        if (this.state.mode !== "select" || this.state.selectionSize === 0) return false;
        if (ctrl && key === "c") copySelection();
        else if (ctrl && key === "x") cutSelection();
        else if (ctrl && key === "d") void duplicateSelection().then(() => this.invalidate());
        else if (!ctrl && (key === "delete" || key === "backspace")) deleteSelection();
        else if (!ctrl && key === "escape") clearSelection();
        else return false;
        event.preventDefault();
        this.invalidate();
        return true;
    }

    async onKeyDown(event: KeyboardEvent, features: ToolFeatures): Promise<void> {
        const target = event.target;
        const typing = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
        const modifier = event.ctrlKey || event.metaKey || event.altKey;
        // Copy / cut / paste / duplicate / delete for the Map Builder selection
        if (!typing && !event.defaultPrevented && this.handleSelectionKeys(event)) return;
        if (!typing && !modifier && !event.defaultPrevented) {
            const modes: Record<string, MapBuilderMode> = {
                p: "paint",
                r: "rect",
                e: "erase",
                w: "wall",
                c: "corridor",
                d: "door",
                g: "window",
                l: "light",
                s: "style",
                t: "stamp",
                n: "rooms",
                m: "markers",
                v: "select",
                u: "stairs",
                b: "terrain",
            };
            if (this.state.mode === "stamp" && event.key.toLowerCase() === "r") {
                event.preventDefault();
                this.rotateStamp(event.shiftKey ? -1 : 1);
                return;
            }
            const mode = modes[event.key.toLowerCase()];
            if (mode !== undefined) {
                event.preventDefault();
                this.setMode(mode);
                return;
            }
            if (event.key === "Escape" && this.active.value) {
                event.preventDefault();
                this.cancelStroke();
                this.invalidate();
                return;
            }
        }
        await super.onKeyDown(event, features);
    }
}

export const mapBuilderTool = new MapBuilderTool();
// "Go up/down the stairs" in the token right-click menu
registerLinkMenu();
