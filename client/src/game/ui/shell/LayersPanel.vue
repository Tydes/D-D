<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { VueDraggable } from "vue-draggable-plus";
import { useI18n } from "vue-i18n";

import { useModal } from "../../../core/plugins/modals/plugin";
import { sendCreateFloor } from "../../api/emits/floor";
import { LayerName } from "../../models/floor";
import type { Floor, FloorId } from "../../models/floor";
import { floorSystem } from "../../systems/floors";
import { floorState } from "../../systems/floors/state";
import { gameState } from "../../systems/game/state";
import { uiSystem } from "../../systems/ui";

import type { IconName } from "./icons";
import { isLayerHidden, setLayerHidden } from "./layerVisibility";
import ShellIcon from "./ShellIcon.vue";

const { t } = useI18n();
const modals = useModal();

// Embedded in the sidebar: always open, no card look (the sidebar tab is the title)
const props = defineProps<{ embedded?: boolean }>();

const isDm = computed(() => gameState.reactive.isDm);

// ---------------------------------------------------------------- collapse

const COLLAPSE_KEY = "pa-layers-collapsed";
function readCollapsed(): boolean {
    try {
        return localStorage.getItem(COLLAPSE_KEY) === "1";
    } catch {
        return false;
    }
}
const collapsed = ref(readCollapsed());
watch(collapsed, (value) => {
    try {
        localStorage.setItem(COLLAPSE_KEY, value ? "1" : "0");
    } catch {
        // ignore
    }
});

// ---------------------------------------------------------------- floors

interface FloorRow {
    floor: Floor;
    current: boolean;
}

// Highest floor first, like a stack of layers
const floors = computed<FloorRow[]>({
    get() {
        const current = floorState.currentFloor.value?.id;
        return (
            floorState.reactive.floors
                .toReversed()
                // Players can switch to floors the DM opened up for them, and always see their current one
                .filter((f) => f.playerVisible || isDm.value || f.id === current)
                .map((f) => ({ floor: f, current: f.id === current }))
        );
    },
    set(rows: FloorRow[]) {
        floorSystem.reorderFloors(rows.map((r) => r.floor.name).toReversed(), true);
    },
});

// Players only need the panel when there is more than one floor to choose from
const visible = computed(() => props.embedded === true || isDm.value || floors.value.length > 1);
const open = computed(() => props.embedded === true || !collapsed.value);

// Floors the user has opened in the panel (the current floor is always open)
const expanded = ref(new Set<FloorId>());
function isExpanded(row: FloorRow): boolean {
    return row.current || expanded.value.has(row.floor.id);
}
function toggleExpanded(row: FloorRow): void {
    if (row.current) return;
    const next = new Set(expanded.value);
    if (next.has(row.floor.id)) next.delete(row.floor.id);
    else next.add(row.floor.id);
    expanded.value = next;
}

function selectFloor(row: FloorRow): void {
    floorSystem.selectFloor({ id: row.floor.id }, true);
}

// ---------------------------------------------------------------- layers

interface LayerInfo {
    name: LayerName;
    label: string;
    icon: IconName;
    hint?: string;
}

// Top of the list is drawn on top, like Photoshop
const LAYER_INFO: LayerInfo[] = [
    {
        name: LayerName.Lighting,
        label: t("game.ui.shell.LayersPanel.layer_fow"),
        icon: "fog",
        hint: t("game.ui.shell.LayersPanel.layer_fow_hint"),
    },
    {
        name: LayerName.Dm,
        label: t("game.ui.shell.LayersPanel.layer_dm"),
        icon: "dmNotes",
        hint: t("game.ui.shell.LayersPanel.layer_dm_hint"),
    },
    { name: LayerName.Tokens, label: t("game.ui.shell.LayersPanel.layer_tokens"), icon: "token" },
    {
        name: LayerName.Map,
        label: t("game.ui.shell.LayersPanel.layer_map"),
        icon: "map",
        hint: t("game.ui.shell.LayersPanel.layer_map_hint"),
    },
];

function layersFor(floor: Floor): LayerInfo[] {
    if (!gameState.reactive.boardInitialized) return [];
    const writable = floorSystem.getFloor({ id: floor.id }, false);
    if (writable === undefined) return [];
    const available = new Set(
        floorSystem
            .getLayers(writable)
            .filter((l) => l.selectable && (isDm.value || l.playerEditable))
            .map((l) => l.name),
    );
    return LAYER_INFO.filter((l) => available.has(l.name));
}

const selectedLayer = computed(() => floorState.currentLayer.value?.name);

function selectLayer(row: FloorRow, layer: LayerName): void {
    if (!row.current) floorSystem.selectFloor({ id: row.floor.id }, true);
    floorSystem.selectLayer(layer);
}

function toggleLayerHidden(floor: Floor, layer: LayerName): void {
    setLayerHidden(floor.id, layer, !isLayerHidden(floor.id, layer));
}

// ---------------------------------------------------------------- add floor

const adding = ref(false);
const newName = ref("");
const newPlacement = ref<"above" | "below">("above");
const nameInput = ref<HTMLInputElement | null>(null);
// The floor we just asked the server for, and where it should go once it arrives
const pending = ref<{ name: string; placement: "above" | "below"; relativeTo: string } | undefined>();

// One-click names for the usual storeys
const namePresets = computed(() =>
    ["upstairs", "basement", "cellar", "attic", "roof"]
        .map((k) => t(`game.ui.shell.LayersPanel.preset_${k}`))
        .filter((n) => !floorState.reactive.floors.some((f) => f.name === n)),
);

function suggestName(): string {
    const names = new Set(floorState.raw.floors.map((f) => f.name));
    for (let i = floorState.raw.floors.length + 1; ; i++) {
        const name = t("game.ui.shell.LayersPanel.floor_n", { n: i });
        if (!names.has(name)) return name;
    }
}

async function startAdding(): Promise<void> {
    collapsed.value = false;
    newName.value = suggestName();
    newPlacement.value = "above";
    adding.value = true;
    await nextTick();
    nameInput.value?.select();
}

const nameError = computed(() => {
    const name = newName.value.trim();
    if (name === "") return t("game.ui.shell.LayersPanel.name_required");
    if (floorState.reactive.floors.some((f) => f.name === name)) return t("game.ui.shell.LayersPanel.name_taken");
    return undefined;
});

function createFloor(): void {
    if (nameError.value !== undefined) return;
    const name = newName.value.trim();
    const current = floorState.currentFloor.value;
    if (current !== undefined) pending.value = { name, placement: newPlacement.value, relativeTo: current.name };
    sendCreateFloor(name);
    adding.value = false;
}

// The server always adds new floors at the top; move it next to the floor it was added from
watch(
    () => floorState.reactive.floors.map((f) => f.name),
    (names) => {
        const p = pending.value;
        if (p === undefined || !names.includes(p.name)) return;
        pending.value = undefined;
        const order = names.filter((n) => n !== p.name);
        const at = order.indexOf(p.relativeTo);
        if (at < 0) return;
        order.splice(p.placement === "above" ? at + 1 : at, 0, p.name);
        if (order.some((n, i) => n !== names[i])) floorSystem.reorderFloors(order, true);
    },
);

// ---------------------------------------------------------------- floor menu

const menuFor = ref<FloorId | undefined>();

function openMenu(row: FloorRow): void {
    menuFor.value = menuFor.value === row.floor.id ? undefined : row.floor.id;
}

function closeMenu(): void {
    menuFor.value = undefined;
}

async function renameFloor(floor: Floor): Promise<void> {
    closeMenu();
    const name = await modals.prompt(
        t("game.ui.shell.LayersPanel.rename_question"),
        t("game.ui.shell.LayersPanel.rename_title"),
        (value) => {
            const v = value.trim();
            if (v === "") return { valid: false, reason: t("game.ui.shell.LayersPanel.name_required") };
            if (v !== floor.name && floorState.raw.floors.some((f) => f.name === v)) {
                return { valid: false, reason: t("game.ui.shell.LayersPanel.name_taken") };
            }
            return { valid: true };
        },
    );
    const trimmed = name?.trim();
    if (trimmed === undefined || trimmed === "" || trimmed === floor.name) return;
    const index = floorSystem.getFloorIndex({ id: floor.id });
    if (index !== undefined) floorSystem.renameFloor(index, trimmed, true);
}

function togglePlayerVisible(floor: Floor): void {
    closeMenu();
    floorSystem.setFloorPlayerVisible({ id: floor.id }, !floor.playerVisible, true);
}

function openSettings(floor: Floor): void {
    closeMenu();
    uiSystem.showFloorSettings(floor.id);
}

async function deleteFloor(floor: Floor): Promise<void> {
    closeMenu();
    if (floorState.raw.floors.length <= 1) return;
    const ok = await modals.confirm(
        t("game.ui.shell.LayersPanel.delete_title"),
        t("game.ui.shell.LayersPanel.delete_question", { name: floor.name }),
    );
    if (ok !== true) return;
    floorSystem.removeFloor({ id: floor.id }, true);
}
</script>

<template>
    <section
        v-if="visible"
        id="layers-panel"
        :class="{ embedded }"
        :aria-label="t('game.ui.shell.LayersPanel.title')"
        @click="closeMenu"
    >
        <header class="lp-header">
            <span v-if="embedded" class="lp-title lp-title-static">
                <ShellIcon name="layers" :size="16" />
                {{ isDm ? t("game.ui.shell.LayersPanel.title") : t("game.ui.shell.LayersPanel.title_player") }}
            </span>
            <button
                v-else
                class="lp-title"
                :aria-expanded="!collapsed"
                :title="collapsed ? t('game.ui.shell.LayersPanel.expand') : t('game.ui.shell.LayersPanel.collapse')"
                @click="collapsed = !collapsed"
            >
                <ShellIcon :name="collapsed ? 'chevronRight' : 'chevronDown'" :size="14" />
                <ShellIcon name="layers" :size="16" />
                {{ isDm ? t("game.ui.shell.LayersPanel.title") : t("game.ui.shell.LayersPanel.title_player") }}
            </button>
            <button
                v-if="isDm"
                class="lp-small"
                :title="t('game.ui.shell.LayersPanel.add_floor')"
                :aria-label="t('game.ui.shell.LayersPanel.add_floor')"
                @click="startAdding"
            >
                <ShellIcon name="plus" :size="15" />
            </button>
        </header>

        <template v-if="open">
            <form v-if="adding" class="lp-add" @submit.prevent="createFloor">
                <label class="lp-field">
                    <span>{{ t("game.ui.shell.LayersPanel.new_floor_name") }}</span>
                    <input ref="nameInput" v-model="newName" type="text" maxlength="60" />
                </label>
                <div class="lp-name-chips">
                    <button
                        v-for="preset of namePresets"
                        :key="preset"
                        type="button"
                        class="lp-chip"
                        @click="newName = preset"
                    >
                        {{ preset }}
                    </button>
                </div>
                <div class="lp-placement" role="radiogroup">
                    <label>
                        <input v-model="newPlacement" type="radio" value="above" />
                        {{ t("game.ui.shell.LayersPanel.above", { name: floorState.currentFloor.value?.name }) }}
                    </label>
                    <label>
                        <input v-model="newPlacement" type="radio" value="below" />
                        {{ t("game.ui.shell.LayersPanel.below", { name: floorState.currentFloor.value?.name }) }}
                    </label>
                </div>
                <div v-if="nameError && newName !== ''" class="lp-error">{{ nameError }}</div>
                <div class="lp-add-actions">
                    <button type="button" class="lp-button" @click="adding = false">
                        {{ t("common.cancel") }}
                    </button>
                    <button type="submit" class="lp-button lp-primary" :disabled="nameError !== undefined">
                        {{ t("game.ui.shell.LayersPanel.create_floor") }}
                    </button>
                </div>
            </form>

            <VueDraggable v-model="floors" :disabled="!isDm" handle=".lp-grip" :animation="150" class="lp-floors">
                <div v-for="row of floors" :key="row.floor.id" class="lp-floor">
                    <div
                        class="lp-floor-row"
                        :class="{ 'lp-current': row.current }"
                        @click="selectFloor(row)"
                        @contextmenu.prevent.stop="isDm && openMenu(row)"
                    >
                        <span v-if="isDm" class="lp-grip" :title="t('game.ui.shell.LayersPanel.drag')">
                            <ShellIcon name="grip" :size="14" />
                        </span>
                        <button
                            class="lp-chevron"
                            :class="{ 'lp-invisible': row.current || !isDm }"
                            :aria-label="t('game.ui.shell.LayersPanel.show_layers')"
                            @click.stop="toggleExpanded(row)"
                        >
                            <ShellIcon :name="isExpanded(row) ? 'chevronDown' : 'chevronRight'" :size="14" />
                        </button>
                        <ShellIcon name="layers" :size="16" class="lp-floor-icon" />
                        <span class="lp-name">{{ row.floor.name }}</span>
                        <span
                            v-if="isDm && row.floor.playerVisible"
                            class="lp-badge"
                            :title="t('game.ui.shell.LayersPanel.players_can_switch_hint')"
                        >
                            {{ t("game.ui.shell.LayersPanel.players_can_switch") }}
                        </span>
                        <button
                            v-if="isDm"
                            class="lp-small"
                            :title="t('game.ui.shell.LayersPanel.floor_options')"
                            :aria-label="t('game.ui.shell.LayersPanel.floor_options')"
                            @click.stop="openMenu(row)"
                        >
                            <ShellIcon name="more" :size="15" />
                        </button>
                    </div>

                    <div v-if="menuFor === row.floor.id" class="lp-menu" role="menu" @click.stop>
                        <button role="menuitem" @click="renameFloor(row.floor)">
                            {{ t("game.ui.shell.LayersPanel.rename") }}
                        </button>
                        <button role="menuitem" @click="togglePlayerVisible(row.floor)">
                            {{
                                row.floor.playerVisible
                                    ? t("game.ui.shell.LayersPanel.stop_players_switching")
                                    : t("game.ui.shell.LayersPanel.let_players_switch")
                            }}
                        </button>
                        <button role="menuitem" @click="openSettings(row.floor)">
                            {{ t("game.ui.shell.LayersPanel.floor_settings") }}
                        </button>
                        <button
                            role="menuitem"
                            class="lp-danger"
                            :disabled="floorState.reactive.floors.length <= 1"
                            :title="
                                floorState.reactive.floors.length <= 1
                                    ? t('game.ui.shell.LayersPanel.cant_delete_last')
                                    : undefined
                            "
                            @click="deleteFloor(row.floor)"
                        >
                            {{ t("game.ui.shell.LayersPanel.delete") }}
                        </button>
                    </div>

                    <div v-if="isExpanded(row) && (isDm || layersFor(row.floor).length > 1)" class="lp-layers">
                        <div
                            v-for="layer of layersFor(row.floor)"
                            :key="layer.name"
                            class="lp-layer-row"
                            :class="{
                                'lp-selected': row.current && selectedLayer === layer.name,
                                'lp-hidden': isLayerHidden(row.floor.id, layer.name),
                            }"
                            :title="layer.hint"
                            @click="selectLayer(row, layer.name)"
                        >
                            <ShellIcon :name="layer.icon" :size="15" />
                            <span class="lp-name">{{ layer.label }}</span>
                            <button
                                class="lp-small"
                                :title="
                                    isLayerHidden(row.floor.id, layer.name)
                                        ? t('game.ui.shell.LayersPanel.show_layer')
                                        : t('game.ui.shell.LayersPanel.hide_layer')
                                "
                                :aria-pressed="isLayerHidden(row.floor.id, layer.name)"
                                @click.stop="toggleLayerHidden(row.floor, layer.name)"
                            >
                                <ShellIcon
                                    :name="isLayerHidden(row.floor.id, layer.name) ? 'eyeOff' : 'eye'"
                                    :size="15"
                                />
                            </button>
                        </div>
                    </div>
                </div>
            </VueDraggable>
        </template>
    </section>
</template>

<style scoped lang="scss">
#layers-panel {
    pointer-events: auto;
    box-sizing: border-box;
    width: 17rem;
    padding: 6px;

    border: solid 1px var(--pa-border);
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    font-size: 13px;
    user-select: none;

    &.embedded {
        width: auto;
        padding: 0;
        border: none;
        border-radius: 0;
        box-shadow: none;
        background: none;
    }
}

.lp-title-static {
    cursor: default;
}

button {
    font: inherit;
    color: inherit;
    cursor: pointer;

    &:disabled {
        opacity: 0.45;
        cursor: not-allowed;
    }

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: 1px;
    }
}

.lp-header {
    display: flex;
    align-items: center;
    gap: 4px;
}

.lp-title {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    height: 30px;
    padding: 0 6px;
    border: none;
    border-radius: 6px;
    background: transparent;
    font-weight: 600;
    text-align: left;

    &:hover {
        background-color: var(--pa-panel-2);
    }
}

.lp-small {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 26px;
    height: 26px;
    padding: 0;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--pa-muted);

    &:hover {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
    }
}

.lp-floors {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 4px;
}

.lp-floor {
    position: relative;
}

.lp-floor-row,
.lp-layer-row {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 4px;
    border-radius: 6px;
    cursor: pointer;

    &:hover {
        background-color: var(--pa-panel-2);
    }
}

.lp-floor-row {
    font-weight: 500;

    &.lp-current {
        color: var(--pa-text);

        .lp-floor-icon {
            color: var(--pa-primary);
        }
    }

    &:not(.lp-current) {
        color: var(--pa-muted);
    }
}

.lp-grip {
    display: flex;
    color: var(--pa-muted);
    cursor: grab;
    opacity: 0.6;

    &:hover {
        opacity: 1;
    }
}

.lp-chevron {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    padding: 0;
    border: none;
    background: transparent;
    color: var(--pa-muted);

    &.lp-invisible {
        visibility: hidden;
    }
}

.lp-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.lp-badge {
    flex: none;
    padding: 1px 7px;
    border-radius: 999px;
    background-color: var(--pa-selected);
    color: var(--pa-primary);
    font-size: 11px;
}

.lp-layers {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 1px 0 4px 26px;
    padding-left: 8px;
    border-left: solid 1px var(--pa-border);
}

.lp-layer-row {
    height: 30px;
    color: var(--pa-muted);

    &.lp-selected {
        background-color: var(--pa-selected);
        color: var(--pa-primary);
        font-weight: 600;
    }

    &.lp-hidden .lp-name {
        opacity: 0.5;
        text-decoration: line-through;
    }
}

.lp-menu {
    position: absolute;
    top: 30px;
    right: 4px;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: 11rem;
    padding: 4px;

    border: solid 1px var(--pa-border);
    border-radius: 8px;
    background-color: var(--pa-panel);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);

    button {
        padding: 7px 10px;
        border: none;
        border-radius: 5px;
        background: transparent;
        text-align: left;

        &:hover:not(:disabled) {
            background-color: var(--pa-panel-2);
        }

        &.lp-danger {
            color: #e5675a;
        }
    }
}

.lp-add {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 4px 2px 8px;
    padding: 10px;
    border: solid 1px var(--pa-border);
    border-radius: 8px;
    background-color: var(--pa-panel-2);
}

.lp-field {
    display: flex !important;
    flex-direction: column;
    align-items: stretch;
    gap: 4px;
    font-size: 12px;
    color: var(--pa-muted);

    input {
        padding: 6px 8px;
        border: solid 1px var(--pa-border);
        border-radius: 6px;
        background-color: var(--pa-panel);
        color: var(--pa-text);
        font: inherit;
        font-size: 13px;
    }
}

.lp-name-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
}

.lp-chip {
    padding: 2px 8px;
    border: solid 1px var(--pa-border);
    border-radius: 999px;
    background-color: var(--pa-panel);
    font-size: 11px;

    &:hover {
        border-color: var(--pa-primary);
    }
}

.lp-placement {
    display: flex;
    flex-direction: column;
    gap: 4px;

    label {
        display: flex !important;
        align-items: center;
        justify-content: flex-start;
        gap: 6px;
        text-align: left;

        input {
            width: auto !important;
            margin: 0;
            accent-color: var(--pa-primary);
        }
    }
}

.lp-error {
    color: #e5675a;
    font-size: 12px;
}

.lp-add-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

.lp-button {
    height: 28px;
    padding: 0 10px;
    border: solid 1px var(--pa-border);
    border-radius: 6px;
    background-color: var(--pa-panel);

    &.lp-primary {
        border-color: var(--pa-primary);
        background-color: var(--pa-primary);
        color: var(--pa-on-primary);
        font-weight: 600;
    }
}
</style>
