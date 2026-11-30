<script setup lang="ts">
import { computed } from "vue";
import type { CSSProperties } from "vue";
import { useI18n } from "vue-i18n";

import { baseAdjust } from "../../../core/http";
import { ToolMode, ToolName } from "../../models/tools";
import { accessState } from "../../systems/access/state";
import { floorSystem } from "../../systems/floors";
import { gameSystem } from "../../systems/game";
import { gameState } from "../../systems/game/state";
import { initiativeSystem } from "../../systems/initiative";
import { initiativeState } from "../../systems/initiative/state";
import { roomState } from "../../systems/room/state";
import { locationSettingsState } from "../../systems/settings/location/state";
import { playerSettingsState } from "../../systems/settings/players/state";
import { activeModeTools, activeTool, activeToolMode, dmTools, toggleActiveMode, toolMap } from "../../tools/tools";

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

const detailBottom = computed(() => (playerSettingsState.reactive.useToolIcons.value ? "7.8rem" : "6.6rem"));

const visibleTools = computed(() => {
    {
        const tools = [];
        for (const [toolName] of activeModeTools.value) {
            if (dmTools.includes(toolName) && !gameState.reactive.isDm) continue;

            if (toolName === ToolName.Vision) {
                if (accessState.reactive.ownedTokens.size <= 1) continue;
            } else if (toolName === ToolName.Dice) {
                if (!roomState.reactive.enableDice) continue;
            }

            const tool = toolMap[toolName];
            tools.push({
                name: toolName,
                translation: tool.toolTranslation,
                alert: tool.alert.value,
            });
        }
        return tools;
    }
});

function getStyle(tool: ToolMode): CSSProperties {
    if (tool === activeToolMode.value) {
        return {
            fontWeight: "bold",
            fontSize: "larger",
            textDecoration: "underline",
            textUnderlineOffset: "6px",
            textDecorationThickness: "3px",
        };
    }
    return { fontStyle: "italic" };
}

function getStaticToolImg(img: string): string {
    return baseAdjust(`/static/img/tools/${img}`);
}

const toolModes = computed(() => {
    return [
        { name: t("tool.Build"), style: getStyle(ToolMode.Build) },
        { name: t("tool.Play"), style: getStyle(ToolMode.Play) },
    ];
});

function toggleFakePlayer(): void {
    gameSystem.setFakePlayer(!gameState.raw.isFakePlayer);
}

function toggleLoS(): void {
    locationSettingsState.mutableReactive.losOverwritten = !locationSettingsState.raw.losOverwritten;
    floorSystem.invalidateLightAllFloors();
}
</script>

<template>
    <div id="tools" :style="{ '--detailBottom': detailBottom }">
        <div id="toolselect">
            <ul>
                <li
                    v-for="tool in visibleTools"
                    :id="tool.name + '-selector'"
                    :key="tool.name"
                    class="tool"
                    :class="{ 'tool-selected': activeTool === tool.name, 'tool-alert': tool.alert }"
                    @click.prevent="activeTool = tool.name"
                >
                    <a href="#" :title="tool.translation">
                        <template v-if="playerSettingsState.reactive.useToolIcons.value">
                            <img :src="getStaticToolImg(`${tool.name.toLowerCase()}.svg`)" :alt="tool.translation" />
                        </template>
                        <template v-else>{{ tool.translation }}</template>
                    </a>
                </li>
                <li id="tool-mode"></li>
            </ul>
            <div id="tool-status">
                <div v-if="gameState.isDmOrFake.value" id="tool-status-toggles">
                    <div
                        :class="{ active: gameState.reactive.isFakePlayer }"
                        :title="t('game.ui.tools.tools.FP_title')"
                        @click="toggleFakePlayer"
                    >
                        {{ t("game.ui.tools.tools.FP") }}
                    </div>
                    <div
                        v-if="locationSettingsState.reactive.fowLos.value"
                        :class="{
                            active: !locationSettingsState.reactive.losOverwritten,
                            disabled: locationSettingsState.reactive.losOverwritten,
                        }"
                        :title="t('game.ui.tools.tools.LOS_title')"
                        @click="toggleLoS"
                    >
                        {{ t("game.ui.tools.tools.LOS") }}
                    </div>
                    <div
                        :class="{ active: initiativeState.reactive.isActive }"
                        :title="t('game.ui.tools.tools.INI_title')"
                        @click="initiativeSystem.toggleActive()"
                    >
                        {{ t("game.ui.tools.tools.INI") }}
                    </div>
                </div>
                <div style="flex-grow: 1"></div>
                <div id="tool-status-modes" :title="t('game.ui.tools.tools.change_mode')" @click="toggleActiveMode">
                    <span v-for="mode of toolModes" :key="mode.name" :style="mode.style">{{ mode.name }}</span>
                </div>
            </div>
        </div>
        <div>
            <SelectTool v-lazy-show="activeTool === ToolName.Select" />
            <SpellTool v-lazy-show="activeTool === ToolName.Spell" />
            <DrawTool v-lazy-show="activeTool === ToolName.Draw" />
            <RulerTool v-lazy-show="activeTool === ToolName.Ruler" />
            <MapTool v-lazy-show="activeTool === ToolName.Map" />
            <MapBuilderTool v-lazy-show="activeTool === ToolName.MapBuilder" />
            <LightTool v-lazy-show="activeTool === ToolName.Light" />
            <VisionTool v-lazy-show="activeTool === ToolName.Vision" />
            <DiceTool v-lazy-show="roomState.reactive.enableDice && activeTool === ToolName.Dice" />
        </div>
    </div>
</template>

<style scoped lang="scss">
#tools > * {
    pointer-events: auto;
}

#toolselect {
    position: absolute;
    bottom: 0.8rem;
    right: 25px;
    display: flex;
    flex-direction: column;
    color-scheme: var(--pa-color-scheme);

    * {
        user-select: none !important;
        -webkit-user-drag: none !important;
    }

    > ul {
        display: flex;
        list-style: none;
        padding: 0;
        margin: 0;
        border: solid 1px var(--pa-border);
        background-color: var(--pa-panel);
        border-radius: 10px 10px 0 10px;
        overflow: hidden;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.25);

        #tool-mode {
            padding: 5px;
        }
    }

    #tool-status {
        display: flex;

        #tool-status-toggles {
            padding-top: 0.3em;
            display: flex;

            > div {
                margin: 0 0.5rem;
                background-color: var(--pa-panel);
                padding: 5px;
                border-radius: 7px;
                border: solid 2px var(--pa-border);
                color: var(--pa-muted);

                &:hover {
                    cursor: pointer;
                }

                &.active {
                    border-color: var(--pa-primary);
                    color: var(--pa-primary);
                }

                &.disabled {
                    border-color: #e74c3c;
                    color: #e74c3c;
                }
            }
        }

        #tool-status-modes {
            background-color: var(--pa-panel);
            color: var(--pa-text);
            border: solid 1px var(--pa-border);
            border-top: none;
            padding: 0.3em 0.75em;
            border-radius: 0 0 10px 10px;
            cursor: pointer;

            span + span {
                padding-left: 10px;
            }
        }
    }
}

.tool {
    border-right: solid 1px var(--pa-border);

    &:hover {
        background-color: var(--pa-selected);
    }

    a {
        display: flex;
        justify-content: center;
        align-items: center;
        padding: 0.625rem;
        text-decoration: none;
        color: var(--pa-text);

        > img {
            height: 2.5rem;
            width: 2.5rem;
            filter: var(--pa-icon-filter);
        }
    }

    &.tool-selected {
        background-color: var(--pa-primary);

        a {
            color: var(--pa-on-primary);
            font-weight: 600;

            > img {
                filter: var(--pa-icon-filter-on-primary);
            }
        }
    }

    &.tool-alert {
        background-color: #ff7052;
    }
}
</style>

<style lang="scss">
// Shared look for every tool's option panel (bottom right).
.tool-detail {
    position: absolute;

    bottom: var(--detailBottom);
    right: 25px;
    padding: 1rem;

    border: solid 1px var(--pa-border);
    border-radius: 1rem;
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
