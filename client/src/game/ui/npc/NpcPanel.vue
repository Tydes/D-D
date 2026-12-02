<script setup lang="ts">
// The DM's view of a selected NPC: hit points with damage/heal, the health word players see, the stat block and notes.
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import type { LocalId } from "../../../core/id";
import type { DataBlock } from "../../dataBlock/db";
import { diceEnabled, initiativeBonus, npcRollSettings, rollFor, rollInitiative } from "../../npc/combat";
import { npcHealth, saveHp, saveNpc, saveToLibrary, setHealthShown } from "../../npc/store";
import { signed } from "../../npc/types";
import type { NpcData, StatBlock } from "../../npc/types";

import HealthChip from "./HealthChip.vue";
import StatBlockEditor from "./StatBlockEditor.vue";
import StatBlockView from "./StatBlockView.vue";

const props = defineProps<{ shape: LocalId; block: DataBlock<NpcData, NpcData> }>();
const { t } = useI18n();

const data = computed(() => props.block.reactiveData.value);
const hp = computed(() => data.value.hp);
const health = computed(() => npcHealth.get(props.shape));
const hpPercent = computed(() =>
    hp.value.max > 0 ? Math.max(0, Math.min(100, (hp.value.current / hp.value.max) * 100)) : 0,
);

const amount = ref<number | undefined>();

function damage(value = amount.value): void {
    if (value === undefined || value <= 0) return;
    let { current, temp } = hp.value;
    const fromTemp = Math.min(temp, value);
    temp -= fromTemp;
    current -= value - fromTemp;
    saveHp(props.shape, props.block, { ...hp.value, current, temp });
    amount.value = undefined;
}

function heal(value = amount.value): void {
    if (value === undefined || value <= 0) return;
    saveHp(props.shape, props.block, { ...hp.value, current: hp.value.current + value });
    amount.value = undefined;
}

function setNumber(key: "current" | "max" | "temp", event: Event): void {
    const value = Number.parseInt((event.target as HTMLInputElement).value, 10);
    if (Number.isNaN(value)) return;
    const next = { ...hp.value, [key]: Math.max(key === "max" ? 1 : 0, value) };
    if (key === "max" && next.current > next.max) next.current = next.max;
    saveHp(props.shape, props.block, next);
}

const showToPlayers = computed({
    get: () => health.value?.show ?? true,
    set: (value: boolean) => void setHealthShown(props.shape, value),
});

// Rolls go through the app's dice roller; without dice enabled for the room the buttons are hidden
const canRoll = computed(() => diceEnabled());
function roll(expression: string, label: string): void {
    void rollFor(expression, label, props.shape);
}

const lastInitiative = ref<number | undefined>();
function doInitiative(): void {
    lastInitiative.value = rollInitiative(props.shape, data.value.stats);
}

const editing = ref(false);
function saveEdit(stats: StatBlock): void {
    // A changed HP in the editor becomes this token's new maximum
    const old = data.value.hp;
    const next =
        stats.hp === data.value.stats.hp ? old : { ...old, max: stats.hp, current: Math.min(old.current, stats.hp) };
    saveNpc(props.shape, props.block, { ...data.value, stats, hp: next });
    editing.value = false;
}

const saved = ref(false);
async function saveToMine(): Promise<void> {
    await saveToLibrary(data.value.stats);
    saved.value = true;
    window.setTimeout(() => (saved.value = false), 2000);
}

// Notes are saved when you leave the box
const notes = ref(data.value.notes ?? "");
watch(
    () => data.value.notes,
    (value) => (notes.value = value ?? ""),
);
function saveNotes(): void {
    if ((data.value.notes ?? "") === notes.value) return;
    saveNpc(props.shape, props.block, { ...data.value, notes: notes.value });
}
</script>

<template>
    <div class="npc-panel">
        <div class="np-hp">
            <div class="np-hp-head">
                <span class="sb-heading">
                    {{ t("game.ui.npc.hit_points") }}
                    <span class="np-role" :class="`np-role-${data.role ?? 'enemy'}`">
                        {{ data.role === "friendly" ? t("game.ui.npc.kind_npc") : t("game.ui.npc.kind_enemy") }}
                    </span>
                </span>
                <HealthChip v-if="health" :state="health.state" />
            </div>
            <div class="np-hp-numbers">
                <input
                    class="np-current"
                    type="number"
                    min="0"
                    :value="hp.current"
                    :aria-label="t('game.ui.npc.current_hp')"
                    @change="setNumber('current', $event)"
                />
                <span class="np-slash">/</span>
                <input
                    class="np-max"
                    type="number"
                    min="1"
                    :value="hp.max"
                    :aria-label="t('game.ui.npc.max_hp')"
                    @change="setNumber('max', $event)"
                />
                <label class="np-temp">
                    {{ t("game.ui.npc.temp") }}
                    <input type="number" min="0" :value="hp.temp" @change="setNumber('temp', $event)" />
                </label>
            </div>
            <div class="np-bar">
                <div
                    class="np-bar-fill"
                    :class="`np-${health?.state ?? 'healthy'}`"
                    :style="{ width: `${hpPercent}%` }"
                ></div>
            </div>
            <div class="np-adjust">
                <input
                    v-model.number="amount"
                    type="number"
                    min="1"
                    :placeholder="t('game.ui.npc.amount')"
                    @keydown.enter="damage()"
                />
                <button class="np-damage" :disabled="!amount" @click="damage()">
                    {{ t("game.ui.npc.damage") }}
                </button>
                <button class="np-heal" :disabled="!amount" @click="heal()">{{ t("game.ui.npc.heal") }}</button>
            </div>
            <label class="sb-check">
                <input v-model="showToPlayers" type="checkbox" />
                {{ t("game.ui.npc.show_health") }}
            </label>
        </div>
        <div class="np-actions">
            <button class="sb-button" :title="t('game.ui.npc.initiative_hint')" @click="doInitiative">
                🎲 {{ t("game.ui.npc.roll_initiative") }} ({{ signed(initiativeBonus(data.stats)) }})
                <span v-if="lastInitiative !== undefined" class="np-result">{{ lastInitiative }}</span>
            </button>
            <button class="sb-button" @click="editing = !editing">
                {{ editing ? t("game.ui.npc.stop_editing") : t("game.ui.npc.edit") }}
            </button>
            <button class="sb-button" :title="t('game.ui.npc.save_mine_hint')" @click="saveToMine">
                {{ saved ? t("game.ui.npc.saved_mine") : t("game.ui.npc.save_mine") }}
            </button>
        </div>
        <label v-if="canRoll" class="np-share">
            {{ t("game.ui.npc.rolls_seen_by") }}
            <select v-model="npcRollSettings.share">
                <option value="none">{{ t("game.ui.npc.rolls_me") }}</option>
                <option value="all">{{ t("game.ui.npc.rolls_all") }}</option>
            </select>
        </label>
        <StatBlockEditor v-if="editing" :stats="data.stats" @save="saveEdit" @cancel="editing = false" />
        <StatBlockView v-else :stats="data.stats" hide-hp :roll="canRoll ? roll : undefined" />
        <label class="np-notes">
            <span class="sb-heading">{{ t("game.ui.npc.notes") }}</span>
            <textarea v-model="notes" rows="3" :placeholder="t('game.ui.npc.notes_hint')" @blur="saveNotes"></textarea>
        </label>
    </div>
</template>

<style scoped lang="scss">
.npc-panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.np-hp {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px;
    border: solid 1px var(--pa-border);
    border-radius: 10px;
    background-color: var(--pa-panel-2);
}

.np-hp-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
}

.np-role {
    margin-left: 6px;
    padding: 1px 6px;
    border-radius: 999px;
    font-size: 10px;
    letter-spacing: 0.02em;
    text-transform: none;
}

.np-role-enemy {
    background-color: rgba(168, 56, 79, 0.22);
    color: #e48a9c;
}

.np-role-friendly {
    background-color: rgba(44, 154, 142, 0.22);
    color: #7fd6cb;
}

.np-hp-numbers {
    display: flex;
    align-items: baseline;
    gap: 4px;

    input {
        width: 3.6em;
        padding: 2px 4px;
        border: solid 1px transparent;
        border-radius: 6px;
        background: transparent;
        color: var(--pa-text);
        font: inherit;
        text-align: center;

        &:hover,
        &:focus {
            border-color: var(--pa-border);
            background-color: var(--pa-panel);
        }
    }
}

.np-current {
    font-size: 24px;
    font-weight: 700;
}

.np-slash,
.np-max {
    color: var(--pa-muted);
    font-size: 16px;
}

.np-temp {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: auto;
    color: var(--pa-muted);
    font-size: 12px;

    input {
        width: 3em;
        font-size: 13px;
    }
}

.np-bar {
    height: 6px;
    border-radius: 3px;
    background-color: var(--pa-panel);
    overflow: hidden;
}

.np-bar-fill {
    height: 100%;
    background-color: #4aaa6e;
    transition: width 200ms ease;

    &.np-hurt {
        background-color: #d6b84a;
    }

    &.np-bloodied {
        background-color: #e0803c;
    }

    &.np-critical,
    &.np-down {
        background-color: #dc4646;
    }
}

.np-adjust {
    display: grid;
    grid-template-columns: 1fr auto auto;
    gap: 6px;

    input {
        min-width: 0;
        padding: 6px 8px;
        border: solid 1px var(--pa-border);
        border-radius: 8px;
        background-color: var(--pa-panel);
        color: var(--pa-text);
        font: inherit;
    }

    button {
        padding: 0 12px;
        border: none;
        border-radius: 8px;
        color: #fff;
        font: inherit;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;

        &:disabled {
            opacity: 0.45;
            cursor: default;
        }
    }
}

.np-damage {
    background-color: #b5413f;
}

.np-heal {
    background-color: #3f8f5c;
}

.np-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;

    > :first-child {
        grid-column: 1 / -1;
    }
}

.np-result {
    margin-left: 4px;
    padding: 0 7px;
    border-radius: 999px;
    background-color: var(--pa-primary);
    color: var(--pa-on-primary);
}

.np-share {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    color: var(--pa-muted);
    font-size: 12px;

    select {
        padding: 3px 6px;
        border: solid 1px var(--pa-border);
        border-radius: 6px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
    }
}

.np-notes {
    display: flex;
    flex-direction: column;
    gap: 4px;

    textarea {
        padding: 8px;
        border: solid 1px var(--pa-border);
        border-radius: 8px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
        font-size: 13px;
        resize: vertical;
    }
}
</style>
