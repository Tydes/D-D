<script setup lang="ts">
// The right-hand sidebar: one tabbed panel for the active tool's options, the selected character,
// layers, rooms and markers (DM) and quick settings. It floats over the map (the map never resizes)
// and folds down to a strip of tab icons.
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";

import { currentMarkers } from "../../../mapBuilder/markers";
import { ToolName } from "../../../models/tools";
import { gameState } from "../../../systems/game/state";
import { selectedState } from "../../../systems/selected/state";
import { activeTool, toolMap } from "../../../tools/tools";
import { mapBuilderTool } from "../../../tools/variants/mapBuilder";
import { selectToolState } from "../../../tools/variants/select/state";
import type { IconName } from "../icons";
import LayersPanel from "../LayersPanel.vue";
import ShellIcon from "../ShellIcon.vue";

import CharacterPanel from "./CharacterPanel.vue";
import MarkersPanel from "./MarkersPanel.vue";
import QuickSettingsPanel from "./QuickSettingsPanel.vue";
import RoomsPanel from "./RoomsPanel.vue";
import { openSidebarTab, sidebarState } from "./state";
import type { SidebarTab } from "./state";

const { t } = useI18n();

const isDm = computed(() => gameState.reactive.isDm);

// Tools that show options in the Tool tab (Select only does when something is selected)
const TOOLS_WITH_OPTIONS = new Set<ToolName>([
    ToolName.Spell,
    ToolName.Draw,
    ToolName.Ruler,
    ToolName.Map,
    ToolName.MapBuilder,
    ToolName.Light,
    ToolName.Vision,
    ToolName.Dice,
]);
const toolHasOptions = computed(
    () =>
        TOOLS_WITH_OPTIONS.has(activeTool.value) ||
        (activeTool.value === ToolName.Select && selectToolState.$.hasSelection),
);

interface TabDef {
    id: SidebarTab;
    icon: IconName;
    label: string;
}
const tabs = computed<TabDef[]>(() => {
    const list: TabDef[] = [
        { id: "tool", icon: "settings", label: t("game.ui.shell.sidebar.tab_tool") },
        { id: "character", icon: "token", label: t("game.ui.shell.sidebar.tab_character") },
        { id: "layers", icon: "layers", label: t("game.ui.shell.sidebar.tab_layers") },
    ];
    if (isDm.value) {
        list.push(
            { id: "rooms", icon: "town", label: t("game.ui.shell.sidebar.tab_rooms") },
            { id: "markers", icon: "ping", label: t("game.ui.shell.sidebar.tab_markers") },
        );
    }
    list.push({ id: "quick", icon: "compass", label: t("game.ui.shell.sidebar.tab_quick") });
    return list;
});
// The tool tab's icon is the active tool's own icon
const TOOL_ICONS: Partial<Record<ToolName, IconName>> = {
    [ToolName.Select]: "select",
    [ToolName.MapBuilder]: "mapBuilder",
    [ToolName.Draw]: "draw",
    [ToolName.Ruler]: "ruler",
    [ToolName.Map]: "map",
    [ToolName.Light]: "light",
    [ToolName.Vision]: "vision",
    [ToolName.Spell]: "spell",
    [ToolName.Dice]: "dice",
};
function iconFor(tab: TabDef): IconName {
    return tab.id === "tool" ? (TOOL_ICONS[activeTool.value] ?? tab.icon) : tab.icon;
}
const toolName = computed(() => toolMap[activeTool.value].toolTranslation);
function labelFor(tab: TabDef): string {
    return tab.id === "tool" ? `${tab.label}: ${toolName.value}` : tab.label;
}

// A player who was on a DM-only tab (e.g. the DM toggled fake-player) goes back to layers
watch(isDm, (dm) => {
    if (!dm && (sidebarState.tab === "rooms" || sidebarState.tab === "markers")) sidebarState.tab = "layers";
});

// Follow what you're doing. Only switch tabs; never open a folded sidebar by itself.
function follow(tab: SidebarTab): void {
    sidebarState.tab = tab;
}
watch(activeTool, (tool) => {
    if (tool === ToolName.MapBuilder) {
        const mode = mapBuilderTool.state.mode;
        follow(mode === "rooms" ? "rooms" : mode === "markers" ? "markers" : "tool");
    } else if (TOOLS_WITH_OPTIONS.has(tool)) follow("tool");
    else if (sidebarState.tab === "tool" && !toolHasOptions.value) follow("layers");
});
watch(
    () => mapBuilderTool.state.mode,
    (mode) => {
        if (activeTool.value !== ToolName.MapBuilder) return;
        if (mode === "rooms") follow("rooms");
        else if (mode === "markers") follow("markers");
        else if (sidebarState.tab === "rooms" || sidebarState.tab === "markers") follow("tool");
    },
);
watch(
    () => selectedState.reactive.focus,
    (focus) => {
        if (focus === undefined || activeTool.value !== ToolName.Select) return;
        if (isDm.value && currentMarkers().some((m) => m.shape.id === focus)) follow("markers");
        else follow("character");
    },
);

// Rooms and markers are edited with the Map Builder, so their tabs switch it to that mode
function pick(tab: SidebarTab): void {
    if (sidebarState.collapsed || sidebarState.tab !== tab) openSidebarTab(tab);
    else sidebarState.collapsed = true;
    if (tab === "rooms" || tab === "markers") {
        mapBuilderTool.state.mode = tab;
        activeTool.value = ToolName.MapBuilder;
    }
}

function toggleCollapsed(): void {
    sidebarState.collapsed = !sidebarState.collapsed;
}

const title = computed(() => {
    const tab = tabs.value.find((x) => x.id === sidebarState.tab) ?? tabs.value[0]!;
    return labelFor(tab);
});
</script>

<template>
    <aside class="right-sidebar" :class="{ collapsed: sidebarState.collapsed }">
        <nav class="sb-tabs" role="tablist" :aria-label="t('game.ui.shell.sidebar.label')">
            <button
                class="sb-tab sb-fold"
                :title="
                    sidebarState.collapsed ? t('game.ui.shell.sidebar.expand') : t('game.ui.shell.sidebar.collapse')
                "
                :aria-expanded="!sidebarState.collapsed"
                @click="toggleCollapsed"
            >
                <ShellIcon :name="sidebarState.collapsed ? 'back' : 'chevronRight'" :size="16" />
            </button>
            <button
                v-for="tab in tabs"
                :key="tab.id"
                class="sb-tab"
                role="tab"
                :class="{ active: !sidebarState.collapsed && sidebarState.tab === tab.id }"
                :aria-selected="sidebarState.tab === tab.id"
                :title="labelFor(tab)"
                @click="pick(tab.id)"
            >
                <ShellIcon :name="iconFor(tab)" :size="18" />
                <span v-if="tab.id === 'tool' && toolHasOptions" class="sb-dot"></span>
            </button>
        </nav>
        <!-- Kept in the page while folded: tool panels teleport into #tool-dock -->
        <section v-show="!sidebarState.collapsed" class="sb-body" role="tabpanel">
            <header class="sb-title">{{ title }}</header>
            <div class="sb-content">
                <div v-show="sidebarState.tab === 'tool'">
                    <div id="tool-dock"></div>
                    <p v-if="!toolHasOptions" class="sb-hint">{{ t("game.ui.shell.sidebar.tool_empty") }}</p>
                </div>
                <CharacterPanel v-show="sidebarState.tab === 'character'" />
                <LayersPanel v-show="sidebarState.tab === 'layers'" embedded />
                <template v-if="isDm">
                    <RoomsPanel v-if="sidebarState.tab === 'rooms'" />
                    <MarkersPanel v-if="sidebarState.tab === 'markers'" />
                </template>
                <QuickSettingsPanel v-if="sidebarState.tab === 'quick'" />
            </div>
        </section>
    </aside>
</template>

<style scoped lang="scss">
.right-sidebar {
    pointer-events: auto;
    position: absolute;
    top: 12px;
    right: 12px;
    bottom: 64px;
    display: flex;
    flex-direction: row-reverse;
    width: 360px;
    max-width: calc(100% - 24px);

    border: solid 1px var(--pa-border);
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    overflow: hidden;
    transition: width 160ms ease;

    &.collapsed {
        bottom: auto;
        width: 48px;
    }
}

.sb-tabs {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    gap: 4px;
    width: 48px;
    padding: 6px 0;
    box-sizing: border-box;
    border-left: solid 1px var(--pa-border);

    .collapsed & {
        border-left: none;
    }
}

.sb-tab {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--pa-muted);
    cursor: pointer;
    transition:
        background-color 120ms ease,
        color 120ms ease;

    &:hover {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
    }

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: 1px;
    }

    &.active {
        background-color: var(--pa-selected);
        color: var(--pa-primary);
    }
}

.sb-fold {
    margin-bottom: 4px;
}

.sb-dot {
    position: absolute;
    top: 6px;
    right: 6px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background-color: var(--pa-primary);
}

.sb-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
}

.sb-title {
    flex: none;
    padding: 12px 14px 10px;
    border-bottom: solid 1px var(--pa-border);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 14px;
    font-weight: 700;
}

.sb-content {
    flex: 1;
    min-height: 0;
    padding: 12px 14px 16px;
    overflow-y: auto;
}

#tool-dock {
    display: flex;
    flex-direction: column;
    gap: 12px;
}
</style>

<style lang="scss">
// Tool option panels were floating cards; inside the sidebar they sit flat and fill the width
.right-sidebar {
    .tool-detail {
        max-width: none;
        padding: 0;
        border: none;
        border-radius: 0;
        box-shadow: none;
        background: none;
    }

    // The Draw tool's category column sat outside its card, to the left; here it is a row on top
    #draw-tool-categories {
        position: static;
        flex-direction: row;
        width: fit-content;
        margin-bottom: 12px;
    }

    .sb-hint {
        margin: 0;
        color: var(--pa-muted);
        font-size: 13px;
        line-height: 1.45;
    }

    .sb-heading {
        margin: 4px 0;
        color: var(--pa-muted);
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
    }

    .sb-check {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        cursor: pointer;

        input {
            width: auto;
            margin: 0;
            accent-color: var(--pa-primary);
        }
    }

    .sb-slider {
        display: grid;
        grid-template-columns: 1fr 44px;
        align-items: center;
        gap: 4px 8px;
        font-size: 13px;

        > span:first-child {
            grid-column: 1 / -1;
        }

        input[type="range"] {
            width: 100%;
            margin: 0;
            accent-color: var(--pa-primary);
        }
    }

    .sb-value {
        color: var(--pa-muted);
        font-variant-numeric: tabular-nums;
        text-align: right;
    }

    .sb-button {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        height: 34px;
        padding: 0 12px;
        border: solid 1px var(--pa-border);
        border-radius: 8px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;

        &:hover {
            border-color: var(--pa-primary);
            color: var(--pa-primary);
        }
    }
}
</style>
