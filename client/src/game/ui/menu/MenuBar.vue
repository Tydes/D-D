<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useRouter } from "vue-router";

import type { LocalId } from "../../../core/id";
import { clearGame } from "../../clear";
import { toggleAssetManager } from "../../systems/assets/ui";
import { compendiumSystem } from "../../systems/compendium";
import { compendiumState } from "../../systems/compendium/state";
import { gameState } from "../../systems/game/state";
import { markerSystem } from "../../systems/markers";
import { markerState } from "../../systems/markers/state";
import { toggleNoteManager } from "../../systems/notes/ui";
import { getProperties } from "../../systems/properties/state";

import Characters from "./Characters.vue";

const router = useRouter();
const { t } = useI18n();

async function exit(): Promise<void> {
    clearGame("leaving");
    await router.push({ name: "games" });
}

function settingsClick(event: MouseEvent): void {
    const target = event.target as HTMLDivElement;
    if (
        target.classList.contains("menu-accordion") &&
        (target.nextElementSibling?.classList.contains("menu-accordion-panel") ?? false)
    ) {
        target.classList.toggle("menu-accordion-active");
    }
}

function delMarker(marker: LocalId): void {
    markerSystem.removeMarker(marker, true);
}

function jumpToMarker(marker: LocalId): void {
    markerSystem.jumpToMarker(marker);
}

function nameMarker(marker: LocalId): string {
    const props = getProperties(marker);
    if (props !== undefined) {
        return props.name;
    } else {
        return "";
    }
}
</script>

<template>
    <!-- SETTINGS -->
    <div id="menu" @click="settingsClick">
        <div style="width: 12.5rem; overflow-y: auto; overflow-x: hidden">
            <!-- CHARACTERS -->
            <Characters />
            <!-- ASSETS -->
            <template v-if="gameState.isDmOrFake.value">
                <button class="menu-accordion" @click="toggleAssetManager">{{ t("common.assets") }}</button>
            </template>
            <!-- NOTES -->
            <button class="menu-accordion" @click="toggleNoteManager">
                {{ t("common.notes") }}
            </button>
            <button
                v-if="compendiumState.reactive.byRef.size > 0"
                class="menu-accordion"
                @click="compendiumSystem.toggle"
            >
                {{ t("common.compendium") }}
            </button>
            <!-- SAVED VIEWS (PlanarAlly's camera markers; not the Map Builder's DM markers) -->
            <button class="menu-accordion">{{ t("game.ui.menu.MenuBar.saved_views") }}</button>
            <div class="menu-accordion-panel">
                <div id="menu-markers" class="menu-accordion-subpanel">
                    <div v-for="marker of markerState.reactive.markers.values()" :key="marker" style="cursor: pointer">
                        <div class="menu-accordion-subpanel-text" @click="jumpToMarker(marker)">
                            {{ nameMarker(marker) || "[?]" }}
                        </div>
                        <div :title="t('game.ui.menu.MenuBar.delete_saved_view')" @click="delMarker(marker)">
                            <font-awesome-icon icon="minus-square" />
                        </div>
                    </div>
                    <div v-if="markerState.reactive.markers.size === 0">
                        {{ t("game.ui.menu.MenuBar.no_saved_views") }}
                    </div>
                </div>
            </div>
        </div>
        <div
            class="menu-accordion"
            style="width: 12.5rem; box-sizing: border-box; text-decoration: none; display: inline-block"
            @click="exit"
        >
            {{ t("common.exit") }}
        </div>
    </div>
</template>

<style scoped lang="scss">
.menu-accordion-active + #menu-assets {
    display: flex;
    flex-direction: column;
}

#asset-search {
    text-align: center;

    &::placeholder {
        text-align: center;
    }
}

/*
DIRECTORY.CSS changes

* Collapse all folders by default, use js to toggle visibility on click.
* On hover over folder show some visual feedback
* On hover over file show the image

*/
.folder {
    > * {
        display: none;
    }

    &:hover {
        font-weight: bold;
        cursor: pointer;
    }

    &:hover > * {
        font-weight: normal;
    }
}

.directory > .folder,
.directory > .file {
    display: block;
}

#menu {
    display: flex;
    position: relative;
    grid-area: menu;

    max-width: 12.5rem;

    flex-direction: column;
    justify-content: space-between;

    background-color: var(--pa-panel);
    border-right: solid 1px var(--pa-border);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    overflow: auto;
    pointer-events: auto;
    touch-action: none;
}

.actionButton {
    position: absolute;
    right: 5px;
    top: 3px;
}

:deep() {
    .menu-accordion {
        background-color: var(--pa-panel);
        color: var(--pa-text);
        cursor: pointer;
        padding: 1rem;
        text-align: left;
        border: none;
        outline: none;
        transition: 0.4s;
        border-top: solid 1px var(--pa-border);
        width: 100%;
        width: -moz-available;
        width: -webkit-fill-available;
        width: stretch;
    }

    .menu-accordion-active,
    .menu-accordion:hover {
        background-color: var(--pa-selected);
    }

    .menu-accordion-panel {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        display: none;
        overflow: hidden;
        min-height: 2em;
    }

    .menu-accordion-active + .menu-accordion-panel {
        display: block;
    }

    .menu-accordion-subpanel {
        display: flex;
        flex-direction: column;
        width: 100%;

        > * {
            padding: 5px;
            display: flex;
            justify-content: space-evenly;
            align-items: center;

            &:hover {
                background-color: var(--pa-selected);
            }
        }
    }

    .menu-accordion-subpanel-text {
        text-align: left;
        justify-content: flex-start;
        flex: 1;
    }
}
</style>
