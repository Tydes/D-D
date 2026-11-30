import { reactive } from "vue";

import type { FloorGridState } from "./grid";

export type MapBuilderMode = "paint" | "rect" | "erase" | "wall" | "corridor" | "door" | "window";

/** Non-reactive storage: these maps can hold thousands of cells, so keep them out of Vue's reactivity. */
export const grids = new Map<string, FloorGridState>(); // keyed by floor name

/** Small reactive state used by the toolbar UI. */
export const mapBuilderState = reactive({
    mode: "paint" as MapBuilderMode,
    corridorWidth: 1 as 1 | 2,
    /** Mirrors of the current floor's grid state, refreshed by mapBuilderSystem.refreshUi(). */
    editing: false,
    hasUnpublishedChanges: false,
    cellCount: 0,
    baking: false,
    /** Last measured timings in ms, shown in the toolbar when debug timings are on. */
    timings: { trace: 0, diff: 0, sync: 0, vision: 0 },
    showTimings: false,
});
