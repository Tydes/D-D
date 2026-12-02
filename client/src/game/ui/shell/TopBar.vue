<script setup lang="ts">
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useToast } from "vue-toastification";

import { baseAdjust } from "../../../core/http";
import { locationStore } from "../../../store/location";
import { mapBuilderSystem } from "../../mapBuilder";
import { mapBuilderState } from "../../mapBuilder/state";
import { isTownFloor, setTownMode } from "../../mapBuilder/town";
import { ToolName } from "../../models/tools";
import { floorState } from "../../systems/floors/state";
import { gameSystem } from "../../systems/game";
import { gameState } from "../../systems/game/state";
import { locationSettingsState } from "../../systems/settings/location/state";
import { uiSystem } from "../../systems/ui";
import { activateTool } from "../../tools/tools";
import { helpState, toggleShortcuts } from "../help/state";

import PresencePill from "./PresencePill.vue";
import ShellIcon from "./ShellIcon.vue";

defineProps<{ menuOpen: boolean; locationsOpen: boolean }>();
const emit = defineEmits<{ (e: "toggle-menu"): void; (e: "toggle-locations"): void }>();

const { t } = useI18n();
const toast = useToast();

const isDm = computed(() => gameState.reactive.isDm);
const isFakePlayer = computed(() => gameState.reactive.isFakePlayer);

const roomName = computed(() => gameState.reactive.roomName);
const locationName = computed(
    () => locationStore.activeLocations.value.find((l) => l.id === locationSettingsState.reactive.activeLocation)?.name,
);
const floorName = computed(() => floorState.currentFloor.value?.name);

// The Map Builder status follows the floor you're looking at
watch(floorName, () => mapBuilderSystem.refreshUi());

const showBuilderStatus = computed(
    () => isDm.value && (mapBuilderState.editing || mapBuilderState.hasUnpublishedChanges),
);
const canBake = computed(
    () => !mapBuilderState.baking && (mapBuilderState.editing || mapBuilderState.hasUnpublishedChanges),
);

function bake(): void {
    if (floorName.value === undefined || !canBake.value) return;
    void mapBuilderSystem.bake(floorName.value);
}

// Town / Dungeon: how players see this location
const isTown = computed(() => {
    void mapBuilderState.settingsVersion;
    return isTownFloor(floorName.value);
});

function viewAsPlayer(): void {
    activateTool(ToolName.Select);
    gameSystem.setFakePlayer(true);
}

function backToDm(): void {
    gameSystem.setFakePlayer(false);
}

async function copyInvite(): Promise<void> {
    const url = `${window.location.protocol}//${gameState.raw.clientUrl}${baseAdjust("/invite/")}${gameState.raw.invitationCode}`;
    try {
        await navigator.clipboard.writeText(url);
        toast.success(t("game.ui.shell.TopBar.invite_copied"));
    } catch {
        // Clipboard can be blocked; show the link so it can be copied by hand
        window.prompt(t("game.ui.shell.TopBar.invite_manual"), url);
    }
}

function openSettings(): void {
    uiSystem.showClientSettings(true);
}
</script>

<template>
    <header id="top-bar">
        <!-- Left: menu, locations, where you are -->
        <div class="tb-left">
            <button
                class="tb-icon"
                :class="{ 'tb-icon-on': menuOpen }"
                :title="t('game.ui.shell.TopBar.menu')"
                :aria-label="t('game.ui.shell.TopBar.menu')"
                :aria-expanded="menuOpen"
                @click="emit('toggle-menu')"
            >
                <ShellIcon name="menu" />
            </button>
            <button
                v-if="isDm"
                class="tb-icon"
                :class="{ 'tb-icon-on': locationsOpen }"
                :title="t('game.ui.shell.TopBar.locations')"
                :aria-label="t('game.ui.shell.TopBar.locations')"
                :aria-expanded="locationsOpen"
                @click="emit('toggle-locations')"
            >
                <ShellIcon name="compass" />
            </button>
            <nav class="tb-crumbs" :aria-label="t('game.ui.shell.TopBar.where')">
                <span class="tb-room">{{ roomName }}</span>
                <template v-if="locationName">
                    <span class="tb-sep">/</span>
                    <span>{{ locationName }}</span>
                </template>
                <template v-if="floorName">
                    <span class="tb-sep">/</span>
                    <span>{{ floorName }}</span>
                </template>
            </nav>
        </div>

        <!-- Centre: how players see this location (DM), or the "viewing as player" notice -->
        <div class="tb-centre">
            <template v-if="isFakePlayer">
                <div class="tb-chip tb-chip-info">
                    <span class="tb-dot"></span>
                    {{ t("game.ui.shell.TopBar.viewing_as_player") }}
                </div>
                <button class="tb-primary" @click="backToDm">
                    <ShellIcon name="back" :size="16" />
                    {{ t("game.ui.shell.TopBar.back_to_dm") }}
                </button>
            </template>
            <template v-else-if="isDm">
                <div class="tb-segmented" role="radiogroup" :aria-label="t('game.ui.shell.TopBar.vision_mode')">
                    <button
                        role="radio"
                        :aria-checked="!isTown"
                        :class="{ 'tb-seg-on': !isTown }"
                        :title="t('game.ui.shell.TopBar.dungeon_hint')"
                        @click="setTownMode(false)"
                    >
                        <ShellIcon name="fog" :size="15" />
                        <span class="tb-label">{{ t("game.ui.shell.TopBar.dungeon") }}</span>
                    </button>
                    <button
                        role="radio"
                        :aria-checked="isTown"
                        :class="{ 'tb-seg-on': isTown }"
                        :title="t('game.ui.shell.TopBar.town_hint')"
                        @click="setTownMode(true)"
                    >
                        <ShellIcon name="town" :size="15" />
                        <span class="tb-label">{{ t("game.ui.shell.TopBar.town") }}</span>
                    </button>
                </div>
            </template>
        </div>

        <!-- Right: who's online, publishing, player view, invite, settings -->
        <div class="tb-right">
            <PresencePill />
            <template v-if="isDm && !isFakePlayer">
                <template v-if="showBuilderStatus">
                    <div
                        class="tb-chip tb-chip-warn"
                        :title="
                            (mapBuilderState.hasUnpublishedChanges
                                ? t('game.ui.shell.TopBar.editing_unpublished')
                                : t('game.ui.shell.TopBar.editing')) +
                            ' — ' +
                            t('game.ui.shell.TopBar.editing_hint')
                        "
                    >
                        <span class="tb-dot"></span>
                        <span class="tb-label-wide">{{
                            mapBuilderState.hasUnpublishedChanges
                                ? t("game.ui.shell.TopBar.editing_unpublished")
                                : t("game.ui.shell.TopBar.editing")
                        }}</span>
                    </div>
                    <button class="tb-primary" :disabled="!canBake" @click="bake">
                        <ShellIcon name="check" :size="16" />
                        {{ mapBuilderState.baking ? t("game.ui.shell.TopBar.baking") : t("game.ui.shell.TopBar.bake") }}
                    </button>
                    <div class="tb-divider"></div>
                </template>
                <button class="tb-button" :title="t('game.ui.shell.TopBar.view_as_player_hint')" @click="viewAsPlayer">
                    <ShellIcon name="eye" :size="16" />
                    <span class="tb-label">{{ t("game.ui.shell.TopBar.view_as_player") }}</span>
                </button>
                <button class="tb-button" :title="t('game.ui.shell.TopBar.invite_hint')" @click="copyInvite">
                    <ShellIcon name="invite" :size="16" />
                    <span class="tb-label">{{ t("game.ui.shell.TopBar.invite") }}</span>
                </button>
            </template>

            <button
                class="tb-icon"
                :class="{ 'tb-icon-on': helpState.shortcuts }"
                :title="t('game.ui.help.shortcuts_button')"
                :aria-label="t('game.ui.help.shortcuts_button')"
                @click="toggleShortcuts"
            >
                <span class="tb-help">?</span>
            </button>
            <button
                class="tb-icon"
                :title="t('game.ui.shell.TopBar.settings')"
                :aria-label="t('game.ui.shell.TopBar.settings')"
                @click="openSettings"
            >
                <ShellIcon name="settings" />
            </button>
        </div>
    </header>
</template>

<style scoped lang="scss">
#top-bar {
    grid-area: topbar;
    pointer-events: auto;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 12px;
    height: 48px;
    padding: 0 10px;
    box-sizing: border-box;
    overflow: hidden;

    background-color: var(--pa-panel);
    border-bottom: solid 1px var(--pa-border);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    font-size: 14px;
    white-space: nowrap;
}

button {
    font: inherit;
    cursor: pointer;

    &:disabled {
        opacity: 0.5;
        cursor: not-allowed;
    }

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: 1px;
    }
}

.tb-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 34px;
    height: 34px;
    padding: 0;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--pa-muted);

    &:hover {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
    }

    &.tb-icon-on {
        background-color: var(--pa-selected);
        color: var(--pa-primary);
    }
}

.tb-crumbs {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    margin-left: 4px;
    overflow: hidden;
    color: var(--pa-muted);

    span {
        overflow: hidden;
        text-overflow: ellipsis;
    }

    .tb-room {
        color: var(--pa-text);
        font-weight: 600;
    }

    .tb-sep {
        flex: none;
        opacity: 0.6;
    }
}

.tb-help {
    font-size: 16px;
    font-weight: 700;
}

.tb-left,
.tb-centre,
.tb-right {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
}

.tb-right {
    justify-content: flex-end;
}

// The editing notice is the longest text: it goes first (its dot stays, with the full text as a tooltip)
@media (max-width: 1700px) {
    .tb-label-wide {
        display: none;
    }
}

.tb-right > * {
    flex: none;
}

// Narrow windows: buttons keep their icons, labels go (the tooltips still say what they are)
@media (max-width: 1250px) {
    .tb-label {
        display: none;
    }
}

.tb-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 5px 12px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 500;
    overflow: hidden;
    text-overflow: ellipsis;

    .tb-dot {
        flex: none;
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background-color: currentColor;
    }

    &.tb-chip-warn {
        background-color: var(--pa-warning-bg);
        color: var(--pa-accent-text);
    }

    &.tb-chip-info {
        background-color: var(--pa-selected);
        color: var(--pa-primary);
    }
}

.tb-primary,
.tb-button {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
    height: 32px;
    padding: 0 12px;
    border-radius: 8px;
    font-size: 13px;
}

.tb-primary {
    border: none;
    background-color: var(--pa-primary);
    color: var(--pa-on-primary);
    font-weight: 600;

    &:hover:not(:disabled) {
        background-color: var(--pa-primary-hover);
    }
}

.tb-button {
    border: solid 1px var(--pa-border);
    background-color: var(--pa-panel-2);
    color: var(--pa-text);
    font-weight: 500;

    &:hover {
        border-color: var(--pa-primary);
    }
}

.tb-segmented {
    display: flex;
    flex: none;
    padding: 2px;
    border: solid 1px var(--pa-border);
    border-radius: 8px;
    background-color: var(--pa-panel-2);

    button {
        display: flex;
        align-items: center;
        gap: 5px;
        height: 26px;
        padding: 0 10px;
        border: none;
        border-radius: 6px;
        background: transparent;
        color: var(--pa-muted);
        font-size: 12px;
        font-weight: 600;

        &:hover {
            color: var(--pa-text);
        }

        &.tb-seg-on {
            background-color: var(--pa-primary);
            color: var(--pa-on-primary);
        }
    }
}

.tb-divider {
    flex: none;
    width: 1px;
    height: 26px;
    background-color: var(--pa-border);
}
</style>
