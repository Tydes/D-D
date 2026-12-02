<script setup lang="ts">
import { onMounted, reactive, ref } from "vue";
import { useI18n } from "vue-i18n";
import { POSITION, useToast } from "vue-toastification";

import { activeShapeStore } from "../../store/activeShape";
import { coreStore } from "../../store/core";
import { ToolName } from "../models/tools";
import { gameState } from "../systems/game/state";
import { initiativeState } from "../systems/initiative/state";
import { closeInitiativeDialog } from "../systems/initiative/ui";
import { openInitiativeDialog } from "../systems/initiative/ui";
import { positionSystem } from "../systems/position";
import { positionState } from "../systems/position/state";
import { roomState } from "../systems/room/state";
import { uiState } from "../systems/ui/state";
import { activeTool } from "../tools/tools";

import Annotation from "./Annotation.vue";
import Chat from "./Chat.vue";
import RulePopover from "./compendium/RulePopover.vue";
import DefaultContext from "./contextmenu/DefaultContext.vue";
import ShapeContext from "./contextmenu/ShapeContext.vue";
import { showDefaultContextMenu, showShapeContextMenu } from "./contextmenu/state";
import MapBuilderTour from "./help/MapBuilderTour.vue";
import Minimap from "./help/Minimap.vue";
import ShortcutsCard from "./help/ShortcutsCard.vue";
import LocationBar from "./menu/LocationBar.vue";
import MenuBar from "./menu/MenuBar.vue";
import ModalStack from "./ModalStack.vue";
import AddNpcDialog from "./npc/AddNpcDialog.vue";
import PartyCard from "./shell/PartyCard.vue";
import ShellIcon from "./shell/ShellIcon.vue";
import RightSidebar from "./shell/sidebar/RightSidebar.vue";
import TopBar from "./shell/TopBar.vue";
import TurnOrderBar from "./shell/TurnOrderBar.vue";
import ZoomControl from "./shell/ZoomControl.vue";
import UpdateToast from "./toasts/UpdateToast.vue";
import CreateTokenDialog from "./tokendialog/CreateTokenDialog.vue";
import { tokenDialogVisible } from "./tokendialog/state";
import TokenDirections from "./TokenDirections.vue";
import Tools from "./tools/Tools.vue";

const uiEl = ref<HTMLDivElement | null>(null);

const coreState = coreStore.state;
const { t } = useI18n();
const toast = useToast();

const visible = reactive({
    locations: false,
    settings: false,
});

// Grid rows: top bar, location strip (animated open/closed), main area
const TOP_BAR = "48px";
// Grid columns: side menu (animated open/closed), tool rail, main area
const RAIL = "52px";

// Strips the patch part (2026.1.2 -> 2026.1), as only these major releases get a blog post.
// Returns undefined for versions that are not a release (e.g. dev builds).
function getMajorRelease(version: string): string | undefined {
    return /^(\d{4}\.\d+)(\.\d+)?$/.exec(version)?.[1];
}

function notifyNewVersion(): void {
    const release = coreState.version.release;
    if (release === "") return;
    const lastVersion = localStorage.getItem("last-version");
    if (lastVersion === release) return;
    localStorage.setItem("last-version", release);
    // First visit, there is nothing new for this user
    if (lastVersion === null) return;

    const majorRelease = getMajorRelease(release);
    if (majorRelease === undefined || majorRelease === getMajorRelease(lastVersion)) return;

    toast(
        {
            component: UpdateToast,
            props: {
                title: t("game.ui.ui.updated_to_RELEASE", { release: majorRelease }),
                message: t("game.ui.ui.update_msg"),
                whatsNewText: t("game.ui.ui.whats_new"),
                blogUrl: `https://www.planarally.io/blog/release-${majorRelease}/`,
            },
        },
        {
            position: POSITION.TOP_RIGHT,
            timeout: 15_000,
            icon: false,
            closeOnClick: false,
            toastClassName: "update-toast",
        },
    );
}

onMounted(() => {
    notifyNewVersion();
    // hide all UI elements that were previously open
    activeShapeStore.setShowEditDialog(false);
    closeInitiativeDialog();
    showDefaultContextMenu.value = false;
    showShapeContextMenu.value = false;
    tokenDialogVisible.value = false;
});

function toggleLocations(): void {
    const oldState = visible.locations;
    // Split up visible.locations setting to smooth in/out overflow fix
    if (oldState) visible.locations = false;
    let i = 0;
    const interval = setInterval(() => {
        if (uiEl.value === null) return;
        i += 0.625;
        uiEl.value.style.gridTemplateRows = `${TOP_BAR} ${!oldState ? i : 6.25 - i}rem 1fr`;
        if (i >= 6.25) {
            clearInterval(interval);
            // Force height to become auto instead of harcoding it to 100px
            uiEl.value.style.gridTemplateRows = `${TOP_BAR} ${!oldState ? "auto" : 0} 1fr`;
            if (!oldState) visible.locations = true;
        }
    }, 20);
}

function toggleMenu(): void {
    visible.settings = !visible.settings;
    let i = 0;
    const interval = setInterval(() => {
        if (uiEl.value === null) return;
        i += 0.625;
        uiEl.value.style.gridTemplateColumns = `${visible.settings ? i : 12.5 - i}rem ${RAIL} 1fr`;
        if (i >= 12.5) {
            clearInterval(interval);
        }
    }, 20);
}
</script>

<template>
    <div v-show="uiState.reactive.showUi" id="ui" ref="uiEl">
        <TopBar
            :menu-open="visible.settings"
            :locations-open="visible.locations"
            @toggle-menu="toggleMenu"
            @toggle-locations="toggleLocations"
        />
        <TokenDirections />
        <!-- Core overlays -->
        <MenuBar />
        <Tools />
        <LocationBar v-if="gameState.reactive.isDm" :active="visible.locations" :menu-active="visible.settings" />
        <div id="main-area">
            <Annotation />
            <Minimap />
            <MapBuilderTour />
            <div v-if="positionState.reactive.outOfBounds" id="oob" @click="positionSystem.returnToBounds">
                {{ t("game.ui.ui.return_to_content") }}
            </div>
            <!-- Right-hand sidebar: tool options, character, layers, rooms, markers, quick settings -->
            <RightSidebar />
            <div id="turn-order-dock">
                <TurnOrderBar />
            </div>
            <!-- Bottom left: the player's character card, chat and dice -->
            <div id="chat-dock">
                <PartyCard />
                <div class="chat-row">
                    <Chat v-if="roomState.reactive.enableChat" />
                    <button
                        v-if="roomState.reactive.enableDice"
                        class="dock-button"
                        :class="{ 'dock-button-on': activeTool === ToolName.Dice }"
                        @click="activeTool = activeTool === ToolName.Dice ? ToolName.Select : ToolName.Dice"
                    >
                        <ShellIcon name="dice" :size="16" />
                        {{ t("game.ui.shell.dock.roll_dice") }}
                    </button>
                    <!-- During combat: the full turn order list (the turn bar at the top shows whose turn it is) -->
                    <button
                        v-if="initiativeState.reactive.isActive"
                        class="dock-button"
                        :title="t('game.ui.shell.dock.turn_order_hint')"
                        @click="openInitiativeDialog(true)"
                    >
                        <ShellIcon name="initiative" :size="16" />
                        {{ t("game.ui.shell.dock.turn_order") }}
                    </button>
                </div>
            </div>
            <ZoomControl id="zoom" />
        </div>
        <DefaultContext />
        <ShapeContext />
        <RulePopover />
        <!-- Modals that can be rearranged -->
        <ModalStack />
        <!-- Modals that require immediate attention -->
        <CreateTokenDialog />
        <AddNpcDialog />
        <ShortcutsCard />
        <div id="teleport-modals"></div>
        <!-- end of main modals -->
    </div>
</template>

<style scoped lang="scss">
#ui {
    pointer-events: none;
    position: absolute;
    display: grid;
    grid-template-areas:
        "topbar topbar    topbar   "
        "menu   locations locations"
        "menu   rail      main     ";
    grid-template-rows: 48px 0 1fr;
    grid-template-columns: 0 52px 1fr;
    width: 100%;
    height: 100%;

    z-index: 0;
}

#main-area {
    grid-area: main;
    position: relative;
    min-width: 0;
    min-height: 0;
}

#chat-dock {
    position: absolute;
    left: 12px;
    bottom: 12px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;

    .chat-row {
        display: flex;
        align-items: flex-end;
        gap: 8px;
    }
}

.dock-button {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 42px;
    padding: 0 14px;
    border: solid 1px var(--pa-border);
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;

    &:hover {
        border-color: var(--pa-primary);
    }

    &.dock-button-on {
        border-color: var(--pa-primary);
        color: var(--pa-primary);
    }
}

#turn-order-dock {
    position: absolute;
    top: 12px;
    left: 0;
    right: 0;
    display: flex;
    justify-content: center;
    pointer-events: none;
}

#zoom {
    position: absolute;
    right: 12px;
    bottom: 12px;
}

#oob {
    position: absolute;
    bottom: 60px;
    left: 50%;
    transform: translateX(-50%);
    pointer-events: auto;

    background-color: var(--pa-panel);
    color: var(--pa-text);
    padding: 12px 32px;
    border-radius: 12px;
    border: solid 1px var(--pa-border);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);

    &:hover {
        border-color: var(--pa-primary);
        cursor: pointer;
    }
}

.settingsfade-enter-active,
.settingsfade-leave-active {
    transition: width 500ms;
}
.settingsfade-leave-to,
.settingsfade-enter {
    width: 0;
}
.settingsfade-enter-to,
.settingsfade-leave {
    width: 200px;
}
</style>

<style lang="scss">
.slider-checkbox {
    display: block;
    box-sizing: border-box;
    border: none;
    color: inherit;
    background: none;
    font: inherit;
    line-height: inherit;
    text-align: left;
    position: relative;
    outline: none;
    width: 2.6em;
    padding: 0.4em 0 0.4em 0.4em;

    &:hover {
        cursor: pointer;

        &::before {
            box-shadow: 0 0 0.5em #333;
        }

        &::after {
            background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 100 100' xmlns='http://www.w3.org/2000/svg'%3E%3Ccircle cx='50' cy='50' r='50' fill='rgba(0,0,0,.25)'/%3E%3C/svg%3E");
            background-size: 30%;
            background-repeat: no-repeat;
            background-position: center center;
        }
    }

    &::before,
    &::after {
        content: "";
        position: absolute;
        height: 1.1em;
        transition: all 0.25s ease;
        left: 0;
    }

    &::before {
        width: 2.6em;
        border: 0.2em solid #767676;
        top: -0.2em;
        background: #767676;
        border-radius: 1.1em;
    }

    &::after {
        background-color: #fff;
        background-position: center center;
        border-radius: 50%;
        width: 1.1em;
        border: 0.15em solid #767676;
        top: -0.15em;
    }

    &[aria-pressed="true"] {
        &::after {
            left: 1.6em;
            border-color: #36a829;
            color: #36a829;
        }

        &::before {
            background-color: #36a829;
            border-color: #36a829;
        }
    }
}
</style>
