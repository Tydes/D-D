<script setup lang="ts">
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";

import { ToolName } from "../../models/tools";
import { redoOperation, undoOperation } from "../../operations/undo";
import { accessState } from "../../systems/access/state";
import { floorSystem } from "../../systems/floors";
import { gameState } from "../../systems/game/state";
import { initiativeSystem } from "../../systems/initiative";
import { initiativeState } from "../../systems/initiative/state";
import { roomState } from "../../systems/room/state";
import { locationSettingsState } from "../../systems/settings/location/state";
import { activeModeTools, activeTool, dmTools, setToolModeForRole, toolGroups, toolMap } from "../../tools/tools";
import type { IconName } from "../shell/icons";
import ShellIcon from "../shell/ShellIcon.vue";

import DiceTool from "./DiceTool.vue";
import DrawTool from "./DrawTool.vue";
import LightTool from "./LightTool.vue";
import MapBuilderTool from "./MapBuilderTool.vue";
import MapTool from "./MapTool.vue";
import RulerTool from "./RulerTool.vue";
import SelectTool from "./SelectTool.vue";
import SpellTool from "./SpellTool.vue";
import VisionTool from "./VisionTool.vue";

const { t } = useI18n();

// No more Build/Play switch: the DM edits, players (and "View as player") play.
watch(
    () => gameState.reactive.isDm,
    (isDm) => setToolModeForRole(isDm),
    { immediate: true },
);

const TOOL_ICONS: Record<ToolName, IconName> = {
    [ToolName.Select]: "select",
    [ToolName.Pan]: "pan",
    [ToolName.MapBuilder]: "mapBuilder",
    [ToolName.Draw]: "draw",
    [ToolName.Ruler]: "ruler",
    [ToolName.Ping]: "ping",
    [ToolName.Map]: "map",
    [ToolName.Light]: "light",
    [ToolName.Vision]: "vision",
    [ToolName.Spell]: "spell",
    [ToolName.Dice]: "dice",
    [ToolName.Note]: "note",
};

function isVisible(toolName: ToolName): boolean {
    if (!activeModeTools.value.some(([name]) => name === toolName)) return false;
    if (dmTools.includes(toolName) && !gameState.reactive.isDm) return false;
    if (toolName === ToolName.Vision) return accessState.reactive.ownedTokens.size > 1;
    if (toolName === ToolName.Dice) return roomState.reactive.enableDice;
    return true;
}

const visibleGroups = computed(() =>
    toolGroups
        .map((group) =>
            group.filter(isVisible).map((name) => {
                const tool = toolMap[name];
                return { name, translation: tool.toolTranslation, alert: tool.alert.value, icon: TOOL_ICONS[name] };
            }),
        )
        .filter((group) => group.length > 0),
);

function toggleLoS(): void {
    locationSettingsState.mutableReactive.losOverwritten = !locationSettingsState.raw.losOverwritten;
    floorSystem.invalidateLightAllFloors();
}
</script>

<template>
    <nav id="tool-rail" :aria-label="t('game.ui.tools.tools.rail_label')">
        <template v-for="(group, gi) of visibleGroups" :key="gi">
            <div v-if="gi > 0" class="rail-divider"></div>
            <button
                v-for="tool of group"
                :id="tool.name + '-selector'"
                :key="tool.name"
                class="rail-button"
                :class="{ 'rail-selected': activeTool === tool.name, 'rail-alert': tool.alert }"
                :title="tool.translation"
                :aria-label="tool.translation"
                :aria-pressed="activeTool === tool.name"
                @click="activeTool = tool.name"
            >
                <ShellIcon :name="tool.icon" />
            </button>
        </template>
        <div class="rail-spacer"></div>
        <button
            class="rail-button"
            :class="{ 'rail-on': initiativeState.reactive.isActive }"
            :title="t('game.ui.tools.tools.INI_title')"
            :aria-pressed="initiativeState.reactive.isActive"
            @click="initiativeSystem.toggleActive()"
        >
            <ShellIcon name="initiative" />
        </button>
        <button
            v-if="gameState.reactive.isDm && locationSettingsState.reactive.fowLos.value"
            class="rail-button"
            :class="{ 'rail-on': !locationSettingsState.reactive.losOverwritten }"
            :title="t('game.ui.tools.tools.LOS_title')"
            :aria-pressed="!locationSettingsState.reactive.losOverwritten"
            @click="toggleLoS"
        >
            <ShellIcon :name="locationSettingsState.reactive.losOverwritten ? 'eyeOff' : 'eye'" />
        </button>
        <template v-if="gameState.reactive.isDm">
            <div class="rail-divider"></div>
            <button class="rail-button" :title="t('game.ui.tools.tools.undo')" @click="void undoOperation()">
                <ShellIcon name="undo" />
            </button>
            <button class="rail-button" :title="t('game.ui.tools.tools.redo')" @click="void redoOperation()">
                <ShellIcon name="redo" />
            </button>
        </template>
    </nav>
    <!-- Polygon edit handles are positioned on the map, so the Select tool stays here;
         its option panel teleports into the dock itself. -->
    <SelectTool v-lazy-show="activeTool === ToolName.Select" />
    <Teleport to="#tool-dock" defer>
        <SpellTool v-lazy-show="activeTool === ToolName.Spell" />
        <DrawTool v-lazy-show="activeTool === ToolName.Draw" />
        <RulerTool v-lazy-show="activeTool === ToolName.Ruler" />
        <MapTool v-lazy-show="activeTool === ToolName.Map" />
        <MapBuilderTool v-lazy-show="activeTool === ToolName.MapBuilder" />
        <LightTool v-lazy-show="activeTool === ToolName.Light" />
        <VisionTool v-lazy-show="activeTool === ToolName.Vision" />
        <DiceTool v-lazy-show="roomState.reactive.enableDice && activeTool === ToolName.Dice" />
    </Teleport>
</template>

<style scoped lang="scss">
#tool-rail {
    grid-area: rail;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    width: 52px;
    padding: 10px 0;
    box-sizing: border-box;
    overflow-y: auto;

    background-color: var(--pa-panel);
    border-right: solid 1px var(--pa-border);
    color-scheme: var(--pa-color-scheme);

    user-select: none;
}

.rail-button {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--pa-muted);
    cursor: pointer;

    &:hover {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
    }

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: 1px;
    }

    &.rail-selected {
        background-color: var(--pa-selected);
        color: var(--pa-primary);
    }

    &.rail-on {
        color: var(--pa-primary);
    }

    &.rail-alert {
        box-shadow: inset 0 0 0 2px #ff7052;
    }
}

.rail-divider {
    flex: none;
    width: 24px;
    height: 1px;
    margin: 4px 0;
    background-color: var(--pa-border);
}

.rail-spacer {
    flex: 1;
}
</style>

<style lang="scss">
// Shared look for every tool's option panel. Panels live in the right-hand dock (#tool-dock).
.tool-detail {
    position: relative;
    pointer-events: auto;
    box-sizing: border-box;
    max-width: 26rem;
    padding: 1rem;

    border: solid 1px var(--pa-border);
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);

    background-color: var(--pa-panel);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);

    input {
        width: 100%;
        box-sizing: border-box;
    }

    input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"]),
    select,
    textarea {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        border: solid 1px var(--pa-border);
        border-radius: 4px;
    }

    input[type="checkbox"],
    input[type="radio"],
    input[type="range"] {
        accent-color: var(--pa-primary);
    }

    a {
        color: var(--pa-accent-text);
    }
}
</style>
