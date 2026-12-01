import { reactive } from "vue";

import type { FloorGridState } from "./grid";
import type { CustomStamp } from "./stamps";
import type { FloorStyle } from "./textures";

export type MapBuilderMode =
    | "paint"
    | "rect"
    | "erase"
    | "wall"
    | "corridor"
    | "door"
    | "window"
    | "light"
    | "style"
    | "stamp"
    | "rooms"
    | "markers";

export interface StampSelection {
    kind: "room" | "building" | "prop" | "custom";
    /** Prefab/prop id, or the file hash of a custom stamp */
    id: string;
}
export type LightPreset = "torch" | "lantern" | "candle";

/** Non-reactive storage: these maps can hold thousands of cells, so keep them out of Vue's reactivity. */
export const grids = new Map<string, FloorGridState>(); // keyed by floor name

/** Small reactive state used by the toolbar UI. */
export const mapBuilderState = reactive({
    mode: "paint" as MapBuilderMode,
    /** Rooms mode: anchor of the room being edited */
    selectedRoom: undefined as string | undefined,
    /** Version of the current floor's draft (see refreshUi) */
    draftVersion: 0,
    corridorWidth: 1 as 1 | 2,
    /** Difficulty used when locking a door (Pick lock: d20 + bonus must reach this). */
    lockDc: 15,
    lightPreset: "torch" as LightPreset,
    /** Markers mode: which marker a click places */
    markerType: "encounter" as "encounter" | "trap" | "treasure" | "monster" | "npc",
    /** Bumped when markers are added or removed, so the room panel recounts */
    markersVersion: 0,
    /** Floor style used by Paint, Rectangle and Corridor */
    floorStyle: "plain" as FloorStyle,
    /** Stamp palette */
    stamp: { kind: "room", id: "square-room" } as StampSelection,
    stampRotation: 0,
    customStamps: [] as CustomStamp[],
    /** True while the Map Builder tool is selected (used to draw editing helpers like light markers). */
    toolActive: false,
    /** Bumped when floor settings change, so the toolbar re-reads them. */
    settingsVersion: 0,
    /** Mirrors of the current floor's grid state, refreshed by mapBuilderSystem.refreshUi(). */
    editing: false,
    hasUnpublishedChanges: false,
    cellCount: 0,
    baking: false,
    /** Last measured timings in ms, shown in the toolbar when debug timings are on. */
    timings: { trace: 0, diff: 0, sync: 0, vision: 0 },
    showTimings: false,
});
