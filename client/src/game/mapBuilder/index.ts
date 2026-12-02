/**
 * Map Builder system: owns the per-floor grid state and every way it can change
 * (local strokes, undo/redo, server events, bake, discard).
 */

import { LayerName } from "../models/floor";
import type { MapBuilderOperation } from "../operations/model";
import { addOperation } from "../operations/undo";
import { floorSystem } from "../systems/floors";
import { floorState } from "../systems/floors/state";
import { gameState } from "../systems/game/state";

import {
    sendBake,
    sendCells,
    sendEdges,
    sendEditing,
    sendExplored,
    sendExploredReset,
    sendSettings,
    sendTerrain,
} from "./api";
import type { MapBuilderPublishedData, MapBuilderSetData } from "./api";
import { FloorGridState, GridLayerData, edgeEquals, parseCell, insideMap } from "./grid";
import type { CellChange, EdgeChange, EdgeValue, FloorSettings } from "./grid";
import { clearGeometryCache } from "./render";
import { grids, mapBuilderState } from "./state";
import { syncWallsForFloor } from "./walls";

function currentFloorName(): string | undefined {
    return floorState.currentFloor.value?.name;
}

class MapBuilderSystem {
    // ---------------------------------------------------------------- access

    getGrid(floorName: string): FloorGridState {
        let grid = grids.get(floorName);
        if (grid === undefined) {
            grid = new FloorGridState();
            grids.set(floorName, grid);
        }
        return grid;
    }

    peekGrid(floorName: string): FloorGridState | undefined {
        return grids.get(floorName);
    }

    /** Which copy should be drawn for this client: the DM sees the draft while editing, everyone else the published map. */
    getVisibleData(floorName: string): GridLayerData | undefined {
        const grid = grids.get(floorName);
        if (grid === undefined) return undefined;
        if (gameState.raw.isDm && grid.editing) return grid.draft;
        return grid.published;
    }

    reset(): void {
        grids.clear();
        clearGeometryCache();
        this.refreshUi();
    }

    // ---------------------------------------------------------------- redraw / UI

    invalidate(floorName: string): void {
        const floor = floorSystem.getFloor({ name: floorName }, false);
        if (floor === undefined) return;
        floorSystem.getLayer(floor, LayerName.Map)?.invalidate(true);
    }

    refreshUi(): void {
        const name = currentFloorName();
        const grid = name === undefined ? undefined : grids.get(name);
        mapBuilderState.editing = grid?.editing ?? false;
        mapBuilderState.hasUnpublishedChanges = grid?.hasUnpublishedChanges ?? false;
        mapBuilderState.cellCount = grid?.draft.cells.size ?? 0;
        // Lets panels that depend on the draft's shape (the room list) recompute
        mapBuilderState.draftVersion = grid?.draft.version ?? 0;
    }

    // ---------------------------------------------------------------- local edits

    /**
     * Apply a batch of draft changes made by the DM (one brush stroke, one edge click, ...).
     * Only real changes are kept; they're sent to the server and recorded as one undo step.
     */
    applyDraftChanges(
        floorName: string,
        cellChanges: readonly CellChange[],
        edgeChanges: readonly EdgeChange[],
        options: { undo: boolean } = { undo: true },
        terrainChanges: readonly CellChange[] = [],
    ): void {
        const grid = this.getGrid(floorName);
        const draft = grid.draft;

        const realCells: CellChange[] = [];
        const history: MapBuilderOperation = {
            type: "mapbuilder",
            floor: floorName,
            cells: [],
            edges: [],
            terrain: [],
        };
        const size = grid.settings.size;
        for (const [x, y, style] of cellChanges) {
            // Painting stops at the edge of the chosen map size (erasing works everywhere)
            if (style !== 0 && !insideMap(size, x, y)) continue;
            const before = draft.getCell(x, y);
            if (before === style) continue;
            realCells.push([x, y, style]);
            history.cells.push([x, y, before, style]);
        }

        const realEdges: EdgeChange[] = [];
        for (const [key, value] of edgeChanges) {
            const before = draft.edges.get(key) ?? null;
            if (edgeEquals(before, value)) continue;
            realEdges.push([key, value]);
            history.edges.push([key, before === null ? null : { ...before }, value === null ? null : { ...value }]);
        }

        // Painted ground follows the same map size rule as floors
        const realTerrain: CellChange[] = [];
        for (const [x, y, id] of terrainChanges) {
            if (id !== 0 && !insideMap(size, x, y)) continue;
            const before = draft.getTerrain(x, y);
            if (before === id) continue;
            realTerrain.push([x, y, id]);
            history.terrain!.push([x, y, before, id]);
        }

        if (realCells.length === 0 && realEdges.length === 0 && realTerrain.length === 0) return;

        draft.applyCells(realCells);
        draft.applyEdges(realEdges);
        draft.applyTerrain(realTerrain);
        grid.editing = true;

        sendCells({ floor: floorName, changes: realCells });
        sendEdges({ floor: floorName, changes: realEdges });
        sendTerrain({ floor: floorName, changes: realTerrain });
        if (options.undo) addOperation(history);

        this.invalidate(floorName);
        this.refreshUi();
    }

    /** Called by the undo system. */
    applyHistory(op: MapBuilderOperation, direction: "undo" | "redo"): void {
        const cells: CellChange[] = op.cells.map(([x, y, before, after]) => [
            x,
            y,
            direction === "undo" ? before : after,
        ]);
        const edges: EdgeChange[] = op.edges.map(([key, before, after]) => [
            key,
            direction === "undo" ? before : after,
        ]);
        const terrain: CellChange[] = (op.terrain ?? []).map(([x, y, before, after]) => [
            x,
            y,
            direction === "undo" ? before : after,
        ]);
        this.applyDraftChanges(op.floor, cells, edges, { undo: false }, terrain);
    }

    setEditing(floorName: string, editing: boolean): void {
        const grid = this.getGrid(floorName);
        if (grid.editing === editing) return;
        grid.editing = editing;
        sendEditing({ floor: floorName, editing });
        this.invalidate(floorName);
        this.refreshUi();
    }

    /** Throw away the draft and go back to the published map. */
    discardDraft(floorName: string): void {
        const grid = this.getGrid(floorName);
        const diff = grid.draft.diffTo(grid.published);
        this.applyDraftChanges(floorName, diff.cells, diff.edges, { undo: true }, diff.terrain);
        this.setEditing(floorName, false);
    }

    /** Publish the draft: everyone sees it, and the wall shapes are regenerated in one batch. */
    async bake(floorName: string): Promise<void> {
        const grid = this.getGrid(floorName);
        mapBuilderState.baking = true;
        try {
            grid.published = grid.draft.clone();
            grid.editing = false;
            sendBake(floorName);
            await syncWallsForFloor(floorName, grid.published);
        } finally {
            mapBuilderState.baking = false;
            this.invalidate(floorName);
            this.refreshUi();
        }
    }

    // ---------------------------------------------------------------- server events

    loadFromServer(data: MapBuilderSetData): void {
        const grid = this.getGrid(data.floor);
        grid.published.loadCells(data.publishedCells);
        grid.published.loadEdges(data.publishedEdges);
        grid.published.loadTerrain(data.publishedTerrain);
        if (data.cells !== undefined) {
            grid.draft.loadCells(data.cells);
            grid.draft.loadEdges(data.edges);
            grid.draft.loadTerrain(data.terrain);
        } else {
            grid.draft = grid.published.clone();
        }
        grid.editing = data.editing;
        grid.settings = data.settings ?? {};
        mapBuilderState.settingsVersion++;
        if (data.explored !== undefined) {
            grid.explored = GridLayerData.cellKeysFrom(data.explored);
            grid.exploredVersion++;
        }
        this.invalidate(data.floor);
        this.refreshUi();
    }

    // ---------------------------------------------------------------- explored memory (players)

    private pendingExplored = new Map<string, [number, number][]>();
    private exploredTimer: number | undefined;

    /** Record newly seen squares; they're sent to the server in small batches. */
    addExplored(floorName: string, cells: [number, number][]): void {
        if (cells.length === 0) return;
        const grid = this.getGrid(floorName);
        for (const [x, y] of cells) grid.explored.add(`${x},${y}`);
        grid.exploredVersion++;
        const pending = this.pendingExplored.get(floorName) ?? [];
        pending.push(...cells);
        this.pendingExplored.set(floorName, pending);
        if (this.exploredTimer === undefined) {
            this.exploredTimer = window.setTimeout(() => {
                this.exploredTimer = undefined;
                for (const [floor, list] of this.pendingExplored) sendExplored(floor, list);
                this.pendingExplored.clear();
            }, 1500);
        }
    }

    /** DM: make every player forget what they've explored on this floor. */
    resetExplored(floorName: string): void {
        sendExploredReset(floorName);
    }

    applyExploredReset(floorName: string): void {
        const grid = this.getGrid(floorName);
        grid.explored.clear();
        grid.exploredVersion++;
        this.pendingExplored.delete(floorName);
        const floor = floorSystem.getFloor({ name: floorName });
        if (floor !== undefined) floorSystem.invalidateLight(floor.id);
    }

    // ---------------------------------------------------------------- floor settings

    setSettings(floorName: string, settings: FloorSettings, sync = true): void {
        const grid = this.getGrid(floorName);
        grid.settings = { ...grid.settings, ...settings };
        mapBuilderState.settingsVersion++;
        if (sync) sendSettings(floorName, settings);
        this.invalidate(floorName);
        this.refreshUi();
    }

    /** Draft changes made by the DM in another tab. */
    applyRemoteCells(floorName: string, changes: CellChange[]): void {
        const grid = this.getGrid(floorName);
        grid.draft.applyCells(changes);
        grid.editing = true;
        this.invalidate(floorName);
        this.refreshUi();
    }

    applyRemoteTerrain(floorName: string, changes: CellChange[]): void {
        const grid = this.getGrid(floorName);
        grid.draft.applyTerrain(changes);
        grid.editing = true;
        this.invalidate(floorName);
        this.refreshUi();
    }

    applyRemoteEdges(floorName: string, changes: EdgeChange[]): void {
        const grid = this.getGrid(floorName);
        grid.draft.applyEdges(changes);
        grid.editing = true;
        this.invalidate(floorName);
        this.refreshUi();
    }

    applyRemoteEditing(floorName: string, editing: boolean): void {
        const grid = this.getGrid(floorName);
        grid.editing = editing;
        this.invalidate(floorName);
        this.refreshUi();
    }

    /** A door was unlocked by a successful Pick lock roll (handled by the server). */
    markDoorUnlocked(floorName: string, key: string): void {
        const grid = this.getGrid(floorName);
        for (const data of [grid.draft, grid.published]) {
            const edge = data.edges.get(key);
            if (edge?.kind === "door" && edge.locked === true) {
                data.applyEdges([[key, { ...edge, locked: false }]]);
            }
        }
        this.invalidate(floorName);
        this.refreshUi();
    }

    applyPublished(data: MapBuilderPublishedData): void {
        const grid = this.getGrid(data.floor);
        grid.published.loadCells(data.publishedCells);
        grid.published.loadEdges(data.publishedEdges);
        grid.published.loadTerrain(data.publishedTerrain);
        // After a bake (possibly from another DM tab) the draft is identical to the published map
        grid.draft = grid.published.clone();
        grid.editing = false;
        this.invalidate(data.floor);
        this.refreshUi();
    }
}

export const mapBuilderSystem = new MapBuilderSystem();

// Small helpers used by the tool

export function getDraftCell(floorName: string, x: number, y: number): number {
    return mapBuilderSystem.peekGrid(floorName)?.draft.getCell(x, y) ?? 0;
}

export function getDraftEdge(floorName: string, key: string): EdgeValue | undefined {
    return mapBuilderSystem.peekGrid(floorName)?.draft.edges.get(key);
}

export { parseCell };
