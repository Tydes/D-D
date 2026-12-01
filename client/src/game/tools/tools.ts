import { computed, ref, watch } from "vue";

import { ToolMode, ToolName } from "../models/tools";
import type { ITool, ToolFeatures } from "../models/tools";

import { SelectFeatures } from "./models/select";
import { diceTool } from "./variants/dice";
import { drawTool } from "./variants/draw";
import { lightTool } from "./variants/light";
import { mapTool } from "./variants/map";
import { mapBuilderTool } from "./variants/mapBuilder";
import { noteTool } from "./variants/note";
import { panTool } from "./variants/pan";
import { pingTool } from "./variants/ping";
import { rulerTool } from "./variants/ruler";
import { selectTool } from "./variants/select";
import { spellTool } from "./variants/spell";
import { visionTool } from "./variants/vision";

export const activeToolMode = ref(ToolMode.Play);

export const activeTool = ref(ToolName.Select);

export const toolMap: Record<ToolName, ITool> = {
    [ToolName.Select]: selectTool,
    [ToolName.Pan]: panTool,
    [ToolName.Draw]: drawTool,
    [ToolName.Ruler]: rulerTool,
    [ToolName.Ping]: pingTool,
    [ToolName.Map]: mapTool,
    [ToolName.MapBuilder]: mapBuilderTool,
    [ToolName.Light]: lightTool,
    [ToolName.Vision]: visionTool,
    [ToolName.Spell]: spellTool,
    [ToolName.Dice]: diceTool,
    [ToolName.Note]: noteTool,
};
// eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
(window as any).toolMap = toolMap;

// The DM always gets the full set; players (and the DM's "View as player") get the play set.
// Order matters: the tool rail shows them in this order, split into groups.
const buildTools: [ToolName, ToolFeatures][] = [
    [ToolName.Select, {}],
    [ToolName.Pan, {}],
    [ToolName.MapBuilder, {}],
    [ToolName.Draw, {}],
    [ToolName.Map, {}],
    [ToolName.Light, {}],
    [ToolName.Vision, {}],
    [ToolName.Ruler, {}],
    [ToolName.Spell, {}],
    [ToolName.Ping, {}],
    [ToolName.Dice, {}],
];
const playTools: [ToolName, ToolFeatures][] = [
    [ToolName.Select, { disabled: [SelectFeatures.Resize, SelectFeatures.Rotate, SelectFeatures.PolygonEdit] }],
    [ToolName.Pan, {}],
    [ToolName.Spell, {}],
    [ToolName.Ruler, {}],
    [ToolName.Ping, {}],
    [ToolName.Vision, {}],
    [ToolName.Dice, {}],
];

export const dmTools = [ToolName.Map, ToolName.MapBuilder, ToolName.Light];

export const activeModeTools = computed(() => (activeToolMode.value === ToolMode.Build ? buildTools : playTools));

watch(activeTool, async (newTool, oldTool) => {
    toolMap[oldTool].onDeselect();
    await toolMap[newTool].onSelect();
});

export function getActiveTool(): ITool {
    return toolMap[activeTool.value];
}

/** Tool groups for the rail: a divider is drawn between groups. */
export const toolGroups: ToolName[][] = [
    [ToolName.Select, ToolName.Pan],
    [ToolName.MapBuilder, ToolName.Draw],
    [ToolName.Ruler, ToolName.Spell, ToolName.Ping],
];

/** Tools used less often, behind the rail's "More tools" button. */
export const moreTools: ToolName[] = [ToolName.Light, ToolName.Map, ToolName.Vision];

/**
 * There is no Build/Play switch any more: the DM edits, players play.
 * Called whenever the DM/fake-player state changes.
 */
export function setToolModeForRole(isDm: boolean): void {
    const mode = isDm ? ToolMode.Build : ToolMode.Play;
    if (activeToolMode.value === mode) return;
    toggleActiveMode();
}

export function toggleActiveMode(): void {
    activeToolMode.value = activeToolMode.value === ToolMode.Build ? ToolMode.Play : ToolMode.Build;

    if (!buildTools.some((t) => t[0] === activeTool.value) || !playTools.some((t) => t[0] === activeTool.value)) {
        activeTool.value = ToolName.Select;
    }

    const tool = getActiveTool();
    for (const permitted of tool.permittedTools) {
        if (!(permitted.early ?? false)) continue;
        toolMap[permitted.name].onToolsModeChange(activeToolMode.value, permitted.features);
    }
    tool.onToolsModeChange(activeToolMode.value, getFeatures(activeTool.value));
    for (const permitted of tool.permittedTools) {
        if (permitted.early ?? false) continue;
        toolMap[permitted.name].onToolsModeChange(activeToolMode.value, permitted.features);
    }
}

export function getFeatures(tool: ToolName): ToolFeatures {
    return activeModeTools.value.find((t) => t[0] === tool)?.[1] ?? {};
}

export function activateTool(tool: ToolName): void {
    activeTool.value = tool;
}
