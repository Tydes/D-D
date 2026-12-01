<script setup lang="ts">
// "Add NPC": pick a 2024 SRD monster (or make a simple custom NPC), choose how many, and place them.
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import Modal from "../../../core/components/modals/Modal.vue";
import { rollFormula } from "../../npc/dice";
import { placeNpcs } from "../../npc/store";
import { blankStatBlock, SIZE_CELLS } from "../../npc/types";
import type { StatBlock } from "../../npc/types";
import { positionSystem } from "../../systems/position";
import { selectedSystem } from "../../systems/selected";

import StatBlockView from "./StatBlockView.vue";
import { addNpcState } from "./state";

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

const search = ref<HTMLInputElement | null>(null);
watch(
    () => addNpcState.open,
    async (open) => {
        if (!open) return;
        await loadMonsters();
        await nextTick();
        search.value?.focus();
    },
);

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
    return monsters.value.find((m) => m.id === chosenId.value);
});

const count = ref(1);
const hpMode = ref<"average" | "roll">("average");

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
    });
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
                {{ t("game.ui.npc.add_title") }}
                <button class="an-close" :title="t('common.close')" @click="close">×</button>
            </div>
        </template>
        <div class="an-body">
            <div class="an-list-col">
                <div class="an-filters">
                    <input
                        ref="search"
                        v-model="query"
                        type="search"
                        :placeholder="t('game.ui.npc.search')"
                        @keydown.enter="filtered[0] && (chosenId = filtered[0].id)"
                    />
                    <select v-model="maxCr" :title="t('game.ui.npc.max_cr')">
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
                    <li v-if="loading" class="an-empty">{{ t("game.ui.npc.loading") }}</li>
                    <li
                        v-for="m of filtered"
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
                    <li v-if="!loading && filtered.length === 0" class="an-empty">{{ t("game.ui.npc.no_match") }}</li>
                </ul>
            </div>
            <div class="an-detail">
                <p v-if="chosen === undefined" class="an-hint">{{ t("game.ui.npc.pick_hint") }}</p>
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
        <footer class="an-footer">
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
