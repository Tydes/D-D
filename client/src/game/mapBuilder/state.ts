import { reactive } from "vue";

import type { FloorGridState } from "./grid";
import type { FloorStyle } from "./textures";

export type MapBuilderMode = "paint" | "rect" | "erase" | "wall" | "corridor" | "door" | "window" | "light" | "style";
export type LightPreset = "torch" | "lantern" | "candle";

/** Non-reactive storage: these maps can hold thousands of cells, so keep them out of Vue's reactivity. */
export const grids = new Map<string, FloorGridState>(); // keyed by floor name

/** Small reactive state used by the toolbar UI. */
export const mapBuilderState = reactive({
    mode: "paint" as MapBuilderMode,
    corridorWidth: 1 as 1 | 2,
    /** Difficulty used when locking a door (Pick lock: d20 + bonus must reach this). */
    lockDc: 15,
    lightPreset: "torch" as LightPreset,
    /** Floor style used by Paint, Rectangle and Corridor */
    floorStyle: "plain" as FloorStyle,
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
