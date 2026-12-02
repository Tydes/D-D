<script setup lang="ts">
// "Add token": a player token (for one of your players), a friendly NPC, or an enemy (2024 SRD monsters),
// each with a simple custom option, then place it on the map.
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import Modal from "../../../core/components/modals/Modal.vue";
import { Role } from "../../models/role";
import { rollInitiative } from "../../npc/combat";
import { rollFormula } from "../../npc/dice";
import { FRIENDLY_GROUPS, FRIENDLY_NPCS } from "../../npc/friendly";
import { PLAYER_COLOURS, placePlayerToken } from "../../npc/playerToken";
import { loadLibrary, placeNpcs, removeFromLibrary } from "../../npc/store";
import { blankStatBlock, SIZE_CELLS } from "../../npc/types";
import type { StatBlock } from "../../npc/types";
import { initiativeState } from "../../systems/initiative/state";
import { playerState } from "../../systems/players/state";
import { positionSystem } from "../../systems/position";
import { selectedSystem } from "../../systems/selected";
import { openCharacterSheet } from "../shell/characterSheet";

import StatBlockView from "./StatBlockView.vue";
import { addNpcState } from "./state";
import type { TokenKind } from "./state";

const { t } = useI18n();

// The monster list is large, so it's only loaded the first time the window opens
const monsters = shallowRef<StatBlock[]>([]);
const loading = ref(false);
async function loadMonsters(): Promise<void> {
    if (monsters.value.length > 0 || loading.value) return;
    loading.value = true;
    try {
        monsters.value = (await import("../../npc/monsters.json")).default as StatBlock[];
    } finally {
        loading.value = false;
    }
}

// My NPCs (saved by the DM from an NPC's panel)
const mine = shallowRef<StatBlock[]>([]);
async function loadMine(): Promise<void> {
    const block = await loadLibrary();
    mine.value = block?.data.npcs ?? [];
}
async function forget(name: string): Promise<void> {
    await removeFromLibrary(name);
    await loadMine();
    if (chosenId.value === `mine:${name}`) chosenId.value = undefined;
}

const search = ref<HTMLInputElement | null>(null);
watch(
    () => addNpcState.open,
    async (open) => {
        if (!open) return;
        // Roll initiative straight away when a fight is already on
        addToInitiative.value = initiativeState.raw.isActive;
        await Promise.all([loadMonsters(), loadMine()]);
        await nextTick();
        (addNpcState.tab === "player" ? playerName.value : search.value)?.focus();
    },
);

// Switching between player / NPC / enemy starts a fresh pick
const TABS: TokenKind[] = ["player", "npc", "enemy"];
watch(
    () => addNpcState.tab,
    async (tab) => {
        chosenId.value = undefined;
        query.value = "";
        await nextTick();
        (tab === "player" ? playerName.value : search.value)?.focus();
    },
);

// ---- player tokens
const playerName = ref<HTMLInputElement | null>(null);
const player = ref({ name: "", owner: "" as string, colour: PLAYER_COLOURS[0]!, sheet: true });
const roomPlayers = computed(() =>
    [...playerState.reactive.players.values()].filter((p) => p.role !== Role.DM).map((p) => p.name),
);

function placePlayer(): void {
    const name = player.value.name.trim();
    if (name === "") return;
    const id = placePlayerToken({
        name,
        player: player.value.owner === "" ? undefined : player.value.owner,
        colour: player.value.colour,
        at: addNpcState.at ?? positionSystem.screenCenter,
    });
    if (id === undefined) return;
    selectedSystem.set(id);
    close();
    if (player.value.sheet) openCharacterSheet(id);
    player.value.name = "";
}

// CR as a number, for sorting and filtering
function crValue(cr: string | undefined): number {
    if (cr === undefined) return 0;
    if (cr.includes("/")) {
        const [a, b] = cr.split("/");
        return Number(a) / Number(b);
    }
    return Number(cr);
}

const query = ref("");
const maxCr = ref<number | "any">("any");
const CR_OPTIONS = [0.25, 1, 2, 5, 10, 20, 30];

const filteredMine = computed(() => {
    const q = query.value.trim().toLowerCase();
    return mine.value.filter((m) => q === "" || m.name.toLowerCase().includes(q) || m.type.toLowerCase().includes(q));
});

// Friendly NPCs: each one built on an SRD block (see npc/friendly.ts)
const filteredFriends = computed(() => {
    const q = query.value.trim().toLowerCase();
    return FRIENDLY_NPCS.filter((n) => q === "" || n.name.toLowerCase().includes(q));
});

const filtered = computed(() => {
    const q = query.value.trim().toLowerCase();
    return monsters.value.filter(
        (m) =>
            (q === "" || m.name.toLowerCase().includes(q) || m.type.toLowerCase().includes(q)) &&
            (maxCr.value === "any" || crValue(m.cr) <= maxCr.value),
    );
});

// "custom" or a monster id
const chosenId = ref<string | undefined>();
const custom = ref({ name: "", size: "Medium", ac: 12, hp: 10 });
const chosen = computed<StatBlock | undefined>(() => {
    if (chosenId.value === "custom") {
        return {
            ...blankStatBlock(custom.value.name.trim() || t("game.ui.npc.custom_default_name")),
            size: custom.value.size,
            ac: custom.value.ac,
            hp: custom.value.hp,
        };
    }
    if (chosenId.value?.startsWith("mine:") === true) {
        return mine.value.find((m) => `mine:${m.name}` === chosenId.value);
    }
    if (chosenId.value?.startsWith("friend:") === true) {
        const friend = FRIENDLY_NPCS.find((n) => `friend:${n.name}` === chosenId.value);
        const base = monsters.value.find((m) => m.id === friend?.base);
        if (friend === undefined || base === undefined) return undefined;
        return {
            ...base,
            id: undefined,
            name: friend.name,
            basedOn: base.name,
            size: friend.size ?? base.size,
            hp: friend.hp ?? base.hp,
            hpRoll: friend.hp === undefined ? base.hpRoll : undefined,
        };
    }
    return monsters.value.find((m) => m.id === chosenId.value);
});

const count = ref(1);
const hpMode = ref<"average" | "roll">("average");
const addToInitiative = ref(false);

function close(): void {
    addNpcState.open = false;
}

function place(): void {
    const stats = chosen.value;
    if (stats === undefined) return;
    const formula = stats.hpRoll;
    const ids = placeNpcs({
        stats,
        count: Math.max(1, Math.min(20, count.value)),
        hp: () => (hpMode.value === "roll" && formula ? (rollFormula(formula) ?? stats.hp) : stats.hp),
        at: addNpcState.at ?? positionSystem.screenCenter,
        number: false,
        role: addNpcState.tab === "npc" ? "friendly" : "enemy",
    });
    if (addToInitiative.value) for (const id of ids) rollInitiative(id, stats);
    if (ids.length > 0) selectedSystem.set(ids[0]!);
    close();
}

function crLabel(value: number): string {
    return value === 0.25 ? "1/4" : String(value);
}
</script>

<template>
    <Modal :visible="addNpcState.open" colour="var(--pa-panel)" extra-class="add-npc-modal" @close="close">
        <template #header="m">
            <div class="an-header" draggable="true" @dragstart="m.dragStart" @dragend="m.dragEnd">
                {{ t("game.ui.npc.add_token_title") }}
                <div class="an-tabs" role="tablist">
                    <button
                        v-for="tab of TABS"
                        :key="tab"
                        role="tab"
                        class="an-tab"
                        :class="[`an-tab-${tab}`, { active: addNpcState.tab === tab }]"
                        :aria-selected="addNpcState.tab === tab"
                        @click="addNpcState.tab = tab"
                    >
                        <span class="an-dot"></span>
                        {{ t(`game.ui.npc.kind_${tab}`) }}
                    </button>
                </div>
                <button class="an-close" :title="t('common.close')" @click="close">×</button>
            </div>
        </template>
        <!-- Player token -->
        <div v-if="addNpcState.tab === 'player'" class="an-player">
            <p class="an-hint">{{ t("game.ui.npc.player_hint") }}</p>
            <label>
                {{ t("game.ui.npc.character_name") }}
                <input
                    ref="playerName"
                    v-model="player.name"
                    type="text"
                    :placeholder="t('game.ui.npc.character_name_placeholder')"
                    @keydown.enter="placePlayer"
                />
            </label>
            <label>
                {{ t("game.ui.npc.played_by") }}
                <select v-model="player.owner">
                    <option value="">{{ t("game.ui.npc.nobody_yet") }}</option>
                    <option v-for="p of roomPlayers" :key="p" :value="p">{{ p }}</option>
                </select>
            </label>
            <p v-if="roomPlayers.length === 0" class="an-note">{{ t("game.ui.npc.no_players_yet") }}</p>
            <div class="an-colours">
                <span>{{ t("game.ui.npc.colour") }}</span>
                <button
                    v-for="c of PLAYER_COLOURS"
                    :key="c"
                    class="an-colour"
                    :class="{ active: player.colour === c }"
                    :style="{ backgroundColor: c }"
                    :aria-label="c"
                    @click="player.colour = c"
                ></button>
            </div>
            <label class="an-check">
                <input v-model="player.sheet" type="checkbox" />
                {{ t("game.ui.npc.open_sheet_after") }}
            </label>
            <div class="an-player-buttons">
                <button class="an-place" :disabled="player.name.trim() === ''" @click="placePlayer">
                    {{ t("game.ui.npc.place_player") }}
                </button>
            </div>
        </div>
        <div v-else class="an-body">
            <div class="an-list-col">
                <div class="an-filters">
                    <input
                        ref="search"
                        v-model="query"
                        type="search"
                        :placeholder="
                            addNpcState.tab === 'npc' ? t('game.ui.npc.search_friendly') : t('game.ui.npc.search')
                        "
                        @keydown.enter="
                            addNpcState.tab === 'npc'
                                ? filteredFriends[0] && (chosenId = `friend:${filteredFriends[0].name}`)
                                : filtered[0] && (chosenId = filtered[0].id)
                        "
                    />
                    <select v-if="addNpcState.tab === 'enemy'" v-model="maxCr" :title="t('game.ui.npc.max_cr')">
                        <option value="any">{{ t("game.ui.npc.any_cr") }}</option>
                        <option v-for="cr of CR_OPTIONS" :key="cr" :value="cr">
                            {{ t("game.ui.npc.cr_up_to", { cr: crLabel(cr) }) }}
                        </option>
                    </select>
                </div>
                <ul class="an-list" role="listbox">
                    <li
                        class="an-item an-custom"
                        role="option"
                        :aria-selected="chosenId === 'custom'"
                        :class="{ selected: chosenId === 'custom' }"
                        @click="chosenId = 'custom'"
                    >
                        <span class="an-item-name">+ {{ t("game.ui.npc.custom") }}</span>
                    </li>
                    <template v-if="filteredMine.length > 0">
                        <li class="an-group">{{ t("game.ui.npc.my_npcs") }}</li>
                        <li
                            v-for="m of filteredMine"
                            :key="`mine:${m.name}`"
                            class="an-item an-mine"
                            role="option"
                            :aria-selected="chosenId === `mine:${m.name}`"
                            :class="{ selected: chosenId === `mine:${m.name}` }"
                            @click="chosenId = `mine:${m.name}`"
                            @dblclick="place"
                        >
                            <span class="an-item-name">{{ m.name }}</span>
                            <span class="an-item-meta">{{ m.type }} · CR {{ m.cr ?? "–" }}</span>
                            <button class="an-forget" :title="t('game.ui.npc.forget')" @click.stop="forget(m.name)">
                                ×
                            </button>
                        </li>
                        <li v-if="addNpcState.tab === 'enemy'" class="an-group">{{ t("game.ui.npc.srd_monsters") }}</li>
                    </template>
                    <template v-if="addNpcState.tab === 'npc'">
                        <template v-for="group of FRIENDLY_GROUPS" :key="group">
                            <li v-if="filteredFriends.some((n) => n.group === group)" class="an-group">
                                {{ t(`game.ui.npc.friendly_${group}`) }}
                            </li>
                            <li
                                v-for="n of filteredFriends.filter((f) => f.group === group)"
                                :key="n.name"
                                class="an-item"
                                role="option"
                                :aria-selected="chosenId === `friend:${n.name}`"
                                :class="{ selected: chosenId === `friend:${n.name}` }"
                                @click="chosenId = `friend:${n.name}`"
                                @dblclick="place"
                            >
                                <span class="an-item-name">{{ n.name }}</span>
                            </li>
                        </template>
                        <li v-if="filteredFriends.length === 0" class="an-empty">{{ t("game.ui.npc.no_match") }}</li>
                    </template>
                    <li v-if="loading" class="an-empty">{{ t("game.ui.npc.loading") }}</li>
                    <li
                        v-for="m of addNpcState.tab === 'enemy' ? filtered : []"
                        :key="m.id"
                        class="an-item"
                        role="option"
                        :aria-selected="chosenId === m.id"
                        :class="{ selected: chosenId === m.id }"
                        @click="chosenId = m.id"
                        @dblclick="place"
                    >
                        <span class="an-item-name">{{ m.name }}</span>
                        <span class="an-item-meta">{{ m.type }} · CR {{ m.cr }}</span>
                    </li>
                    <li v-if="addNpcState.tab === 'enemy' && !loading && filtered.length === 0" class="an-empty">
                        {{ t("game.ui.npc.no_match") }}
                    </li>
                </ul>
            </div>
            <div class="an-detail">
                <p v-if="chosen === undefined" class="an-hint">
                    {{ addNpcState.tab === "npc" ? t("game.ui.npc.pick_hint_friendly") : t("game.ui.npc.pick_hint") }}
                </p>
                <template v-else>
                    <div v-if="chosenId === 'custom'" class="an-custom-form">
                        <label>
                            {{ t("game.ui.npc.name") }}
                            <input
                                v-model="custom.name"
                                type="text"
                                :placeholder="t('game.ui.npc.custom_default_name')"
                            />
                        </label>
                        <label>
                            {{ t("game.ui.npc.size") }}
                            <select v-model="custom.size">
                                <option v-for="size of Object.keys(SIZE_CELLS)" :key="size" :value="size">
                                    {{ size }}
                                </option>
                            </select>
                        </label>
                        <label>
                            {{ t("game.ui.npc.ac") }}
                            <input v-model.number="custom.ac" type="number" min="0" />
                        </label>
                        <label>
                            {{ t("game.ui.npc.hp") }}
                            <input v-model.number="custom.hp" type="number" min="1" />
                        </label>
                    </div>
                    <div class="an-preview">
                        <StatBlockView :stats="chosen" />
                    </div>
                </template>
            </div>
        </div>
        <footer v-if="addNpcState.tab !== 'player'" class="an-footer">
            <span class="an-credit">{{ t("game.ui.npc.credit") }}</span>
            <label class="an-count">
                {{ t("game.ui.npc.how_many") }}
                <input v-model.number="count" type="number" min="1" max="20" />
            </label>
            <label class="an-hpmode">
                {{ t("game.ui.npc.hp") }}
                <select v-model="hpMode" :disabled="!chosen?.hpRoll">
                    <option value="average">{{ t("game.ui.npc.hp_average") }}</option>
                    <option value="roll">{{ t("game.ui.npc.hp_roll") }}</option>
                </select>
            </label>
            <label class="an-init" :title="t('game.ui.npc.initiative_hint')">
                <input v-model="addToInitiative" type="checkbox" />
                {{ t("game.ui.npc.roll_initiative") }}
            </label>
            <button class="an-place" :disabled="chosen === undefined" @click="place">
                {{ count > 1 ? t("game.ui.npc.place_n", { n: count }) : t("game.ui.npc.place") }}
            </button>
        </footer>
    </Modal>
</template>

<style scoped lang="scss">
.an-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    border-bottom: solid 1px var(--pa-border);
    color: var(--pa-text);
    font-size: 16px;
    font-weight: 700;
    cursor: move;
}

.an-tabs {
    display: flex;
    gap: 4px;
    margin: 0 auto 0 18px;
}

.an-tab {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 12px;
    border: solid 1px var(--pa-border);
    border-radius: 999px;
    background: transparent;
    color: var(--pa-muted);
    font: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;

    &.active {
        border-color: var(--pa-primary);
        background-color: var(--pa-selected);
        color: var(--pa-text);
    }
}

.an-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;

    .an-tab-player & {
        background-color: #2f6db5;
    }

    .an-tab-npc & {
        background-color: #2c9a8e;
    }

    .an-tab-enemy & {
        background-color: #a8384f;
    }
}

.an-player {
    display: flex;
    flex-direction: column;
    gap: 12px;
    width: 460px;
    padding: 16px 18px 18px;
    color: var(--pa-text);
    font-size: 13px;

    label:not(.an-check) {
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: var(--pa-muted);
    }

    input[type="text"],
    select {
        padding: 7px 9px;
        border: solid 1px var(--pa-border);
        border-radius: 8px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
        font-size: 14px;
    }

    .an-hint {
        margin: 0;
        padding: 0;
    }
}

.an-note {
    margin: -6px 0 0;
    color: var(--pa-muted);
    font-size: 12px;
}

.an-colours {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--pa-muted);

    span {
        margin-right: 4px;
    }
}

.an-colour {
    width: 24px;
    height: 24px;
    padding: 0;
    border: solid 2px transparent;
    border-radius: 50%;
    cursor: pointer;

    &.active {
        border-color: var(--pa-text);
        box-shadow: 0 0 0 2px var(--pa-primary);
    }
}

.an-check {
    display: flex;
    align-items: center;
    gap: 8px;

    input {
        accent-color: var(--pa-primary);
    }
}

.an-player-buttons {
    display: flex;
    justify-content: flex-end;
}

.an-close {
    border: none;
    background: none;
    color: var(--pa-muted);
    font-size: 22px;
    line-height: 1;
    cursor: pointer;

    &:hover {
        color: var(--pa-text);
    }
}

.an-body {
    display: grid;
    grid-template-columns: 300px 420px;
    height: min(560px, 70vh);
    color: var(--pa-text);
}

.an-list-col {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: solid 1px var(--pa-border);
}

.an-filters {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 6px;
    padding: 10px;

    input,
    select {
        min-width: 0;
        padding: 6px 8px;
        border: solid 1px var(--pa-border);
        border-radius: 8px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
        font-size: 13px;
    }
}

.an-list {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0 6px 8px;
    list-style: none;
    overflow-y: auto;
}

.an-item {
    display: flex;
    flex-direction: column;
    padding: 6px 10px;
    border-radius: 6px;
    cursor: pointer;

    &:hover {
        background-color: var(--pa-panel-2);
    }

    &.selected {
        background-color: var(--pa-selected);

        .an-item-name {
            color: var(--pa-primary);
        }
    }
}

.an-group {
    padding: 8px 10px 2px;
    color: var(--pa-muted);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
}

.an-mine {
    position: relative;
}

.an-forget {
    position: absolute;
    top: 6px;
    right: 6px;
    border: none;
    background: none;
    color: var(--pa-muted);
    font-size: 16px;
    cursor: pointer;

    &:hover {
        color: #e07070;
    }
}

.an-init input {
    width: auto !important;
    accent-color: var(--pa-primary);
}

.an-custom .an-item-name {
    color: var(--pa-primary);
}

.an-item-name {
    font-size: 14px;
    font-weight: 600;
}

.an-item-meta {
    color: var(--pa-muted);
    font-size: 12px;
    text-transform: capitalize;
}

.an-empty,
.an-hint {
    padding: 10px;
    color: var(--pa-muted);
    font-size: 13px;
}

.an-detail {
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.an-preview {
    flex: 1;
    min-height: 0;
    padding: 14px 16px;
    overflow-y: auto;
}

.an-custom-form {
    display: grid;
    grid-template-columns: 2fr 1fr 1fr 1fr;
    gap: 8px;
    padding: 12px 16px 0;

    label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        color: var(--pa-muted);
        font-size: 12px;
    }

    input,
    select {
        min-width: 0;
        padding: 5px 6px;
        border: solid 1px var(--pa-border);
        border-radius: 6px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
        font-size: 13px;
    }
}

.an-footer {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    border-top: solid 1px var(--pa-border);
    color: var(--pa-text);
    font-size: 13px;

    label {
        display: flex;
        align-items: center;
        gap: 6px;
    }

    input,
    select {
        padding: 5px 6px;
        border: solid 1px var(--pa-border);
        border-radius: 6px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
    }

    input {
        width: 4em;
    }
}

.an-credit {
    flex: 1;
    color: var(--pa-muted);
    font-size: 11px;
}

.an-place {
    padding: 8px 18px;
    border: none;
    border-radius: 8px;
    background-color: var(--pa-primary);
    color: var(--pa-on-primary);
    font: inherit;
    font-weight: 700;
    cursor: pointer;

    &:hover:not(:disabled) {
        background-color: var(--pa-primary-hover);
    }

    &:disabled {
        opacity: 0.45;
        cursor: default;
    }
}
</style>
