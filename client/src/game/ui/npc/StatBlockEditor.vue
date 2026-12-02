<script setup lang="ts">
// Edit an NPC's stat block. Traits and actions are plain text: "Name. Description" paragraphs separated by a
// blank line; attack bonuses ("Attack Roll: +4") and damage ("(1d6 + 2)") in the text become roll buttons.
import { reactive } from "vue";
import { useI18n } from "vue-i18n";

import { entriesToText, textToEntries } from "../../npc/entries";
import { ABILITY_KEYS, SIZE_CELLS } from "../../npc/types";
import type { StatBlock } from "../../npc/types";

const props = defineProps<{ stats: StatBlock }>();
const emit = defineEmits<{ save: [stats: StatBlock]; cancel: [] }>();
const { t } = useI18n();

const s = props.stats;
const form = reactive({
    name: s.name,
    size: s.size,
    type: s.type,
    alignment: s.alignment ?? "",
    ac: s.ac,
    hp: s.hp,
    hpRoll: s.hpRoll ?? "",
    speed: s.speed ?? "",
    cr: s.cr ?? "",
    abilities: [...s.abilities],
    saves: s.saves ?? "",
    skills: s.skills ?? "",
    resistances: s.resistances ?? "",
    immunities: s.immunities ?? "",
    vulnerabilities: s.vulnerabilities ?? "",
    senses: s.senses ?? "",
    languages: s.languages ?? "",
    traits: entriesToText(s.traits),
    actions: entriesToText(s.actions),
    bonusActions: entriesToText(s.bonusActions),
    reactions: entriesToText(s.reactions),
    legendary: entriesToText(s.legendary),
});

const TEXT_FIELDS = ["saves", "skills", "resistances", "immunities", "vulnerabilities", "senses", "languages"] as const;
const SECTIONS = ["traits", "actions", "bonusActions", "reactions", "legendary"] as const;
const SECTION_LABELS: Record<(typeof SECTIONS)[number], string> = {
    traits: "traits",
    actions: "actions",
    bonusActions: "bonus_actions",
    reactions: "reactions",
    legendary: "legendary",
};

function opt(value: string): string | undefined {
    return value.trim() === "" ? undefined : value.trim();
}

function save(): void {
    emit("save", {
        ...props.stats,
        name: form.name.trim() || props.stats.name,
        size: form.size,
        type: form.type.trim(),
        alignment: opt(form.alignment),
        ac: Math.max(0, Number(form.ac) || 0),
        hp: Math.max(1, Number(form.hp) || 1),
        hpRoll: opt(form.hpRoll),
        speed: opt(form.speed),
        cr: opt(form.cr),
        abilities: form.abilities.map((a) => Math.max(1, Math.min(30, Number(a) || 10))),
        saves: opt(form.saves),
        skills: opt(form.skills),
        resistances: opt(form.resistances),
        immunities: opt(form.immunities),
        vulnerabilities: opt(form.vulnerabilities),
        senses: opt(form.senses),
        languages: opt(form.languages),
        traits: textToEntries(form.traits),
        actions: textToEntries(form.actions),
        bonusActions: textToEntries(form.bonusActions),
        reactions: textToEntries(form.reactions),
        legendary: textToEntries(form.legendary),
    });
}
</script>

<template>
    <div class="sb-editor">
        <label class="se-wide">
            {{ t("game.ui.npc.name") }}
            <input v-model="form.name" type="text" />
        </label>
        <div class="se-row">
            <label>
                {{ t("game.ui.npc.size") }}
                <select v-model="form.size">
                    <option v-for="size of Object.keys(SIZE_CELLS)" :key="size" :value="size">{{ size }}</option>
                </select>
            </label>
            <label>
                {{ t("game.ui.npc.type") }}
                <input v-model="form.type" type="text" />
            </label>
            <label>
                {{ t("game.ui.npc.alignment") }}
                <input v-model="form.alignment" type="text" />
            </label>
        </div>
        <div class="se-row">
            <label>
                {{ t("game.ui.npc.ac") }}
                <input v-model.number="form.ac" type="number" min="0" />
            </label>
            <label>
                {{ t("game.ui.npc.hp") }}
                <input v-model.number="form.hp" type="number" min="1" />
            </label>
            <label>
                {{ t("game.ui.npc.hp_dice") }}
                <input v-model="form.hpRoll" type="text" placeholder="2d8+2" />
            </label>
        </div>
        <div class="se-row">
            <label>
                {{ t("game.ui.npc.speed") }}
                <input v-model="form.speed" type="text" />
            </label>
            <label>
                {{ t("game.ui.npc.cr") }}
                <input v-model="form.cr" type="text" />
            </label>
        </div>
        <div class="se-abilities">
            <label v-for="(key, i) of ABILITY_KEYS" :key="key">
                {{ t(`game.ui.npc.ability_${key}`) }}
                <input v-model.number="form.abilities[i]" type="number" min="1" max="30" />
            </label>
        </div>
        <label v-for="field of TEXT_FIELDS" :key="field" class="se-wide">
            {{ t(`game.ui.npc.${field}`) }}
            <input v-model="form[field]" type="text" />
        </label>
        <p class="sb-hint">{{ t("game.ui.npc.edit_entries_hint") }}</p>
        <label v-for="section of SECTIONS" :key="section" class="se-wide">
            {{ t(`game.ui.npc.${SECTION_LABELS[section]}`) }}
            <textarea v-model="form[section]" :rows="section === 'actions' ? 6 : 3"></textarea>
        </label>
        <div class="se-buttons">
            <button class="sb-button" @click="emit('cancel')">{{ t("common.cancel") }}</button>
            <button class="sb-button se-save" @click="save">{{ t("common.save") }}</button>
        </div>
    </div>
</template>

<style scoped lang="scss">
.sb-editor {
    display: flex;
    flex-direction: column;
    gap: 8px;

    label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        min-width: 0;
        color: var(--pa-muted);
        font-size: 12px;
    }

    input,
    select,
    textarea {
        min-width: 0;
        padding: 5px 7px;
        border: solid 1px var(--pa-border);
        border-radius: 6px;
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
        font: inherit;
        font-size: 13px;
    }

    textarea {
        resize: vertical;
    }
}

.se-row {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
}

.se-abilities {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;

    input {
        padding: 5px 2px;
        text-align: center;
    }
}

.se-buttons {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

.se-save {
    border-color: var(--pa-primary);
    background-color: var(--pa-primary);
    color: var(--pa-on-primary);
}
</style>
