// Which tools the left rail shows (for this user), in order, with their number-key shortcuts.
import { computed } from "vue";

import { ToolName } from "../../models/tools";
import { accessState } from "../../systems/access/state";
import { gameState } from "../../systems/game/state";
import { roomState } from "../../systems/room/state";
import { activeModeTools, dmTools, moreTools, toolGroups } from "../../tools/tools";

export function isToolVisible(toolName: ToolName): boolean {
    if (!activeModeTools.value.some(([name]) => name === toolName)) return false;
    if (dmTools.includes(toolName) && !gameState.reactive.isDm) return false;
    // Only worth showing when you have more than one token to see through
    if (toolName === ToolName.Vision) return (accessState.reactive.ownedTokens.get("vision")?.size ?? 0) > 1;
    if (toolName === ToolName.Dice) return roomState.reactive.enableDice;
    return true;
}

/** The rail's groups, minus tools this user can't use (empty groups dropped). */
export const railGroups = computed(() => toolGroups.map((g) => g.filter(isToolVisible)).filter((g) => g.length > 0));

/** The "More tools" list for this user. */
export const railMoreTools = computed(() => moreTools.filter(isToolVisible));

/** Number keys 1–9 pick the rail's tools in order (More tools have no number). */
export const railShortcuts = computed(() => {
    const keys = new Map<ToolName, number>();
    let n = 1;
    for (const group of railGroups.value) for (const tool of group) if (n <= 9) keys.set(tool, n++);
    return keys;
});

export function toolForDigit(digit: number): ToolName | undefined {
    for (const [tool, key] of railShortcuts.value) if (key === digit) return tool;
    return undefined;
}
