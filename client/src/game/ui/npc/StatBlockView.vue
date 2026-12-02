<script setup lang="ts">
// A monster-manual style stat block (2024 layout), compact enough for the sidebar.
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import { withBonus } from "../../npc/combat";
import { abilityMod, ABILITY_KEYS, signed } from "../../npc/types";
import type { StatBlock, StatEntry } from "../../npc/types";

// With `roll`, abilities and attacks become buttons that roll (ability check, to hit, damage)
const props = defineProps<{ stats: StatBlock; hideHp?: boolean; roll?: (expression: string, label: string) => void }>();
const { t } = useI18n();

const subtitle = computed(
    () =>
        [props.stats.size, props.stats.type].filter(Boolean).join(" ") +
        (props.stats.alignment ? `, ${props.stats.alignment}` : ""),
);

const lines = computed(() => {
    const s = props.stats;
    return [
        { label: t("game.ui.npc.skills"), value: s.skills },
        { label: t("game.ui.npc.saves"), value: s.saves },
        { label: t("game.ui.npc.vulnerabilities"), value: s.vulnerabilities },
        { label: t("game.ui.npc.resistances"), value: s.resistances },
        { label: t("game.ui.npc.immunities"), value: s.immunities },
        { label: t("game.ui.npc.senses"), value: s.senses },
        { label: t("game.ui.npc.languages"), value: s.languages },
    ].filter((l) => l.value !== undefined && l.value !== "");
});

const sections = computed(() =>
    (
        [
            { title: t("game.ui.npc.traits"), entries: props.stats.traits },
            { title: t("game.ui.npc.actions"), entries: props.stats.actions },
            { title: t("game.ui.npc.bonus_actions"), entries: props.stats.bonusActions },
            { title: t("game.ui.npc.reactions"), entries: props.stats.reactions },
            { title: t("game.ui.npc.legendary"), entries: props.stats.legendary },
        ] as { title: string; entries: StatEntry[] | undefined }[]
    ).filter((s) => (s.entries?.length ?? 0) > 0),
);
</script>

<template>
    <div class="stat-block">
        <div class="sb-name">{{ stats.name }}</div>
        <div class="sb-sub">{{ subtitle }}</div>
        <div v-if="stats.basedOn" class="sb-based">{{ t("game.ui.npc.based_on", { name: stats.basedOn }) }}</div>
        <div class="sb-core">
            <div><span class="sb-k">{{ t("game.ui.npc.ac") }}</span> {{ stats.ac }}</div>
            <div v-if="!hideHp">
                <span class="sb-k">{{ t("game.ui.npc.hp") }}</span> {{ stats.hp }}
                <span v-if="stats.hpRoll" class="sb-muted">({{ stats.hpRoll }})</span>
            </div>
            <div v-if="stats.speed"><span class="sb-k">{{ t("game.ui.npc.speed") }}</span> {{ stats.speed }}</div>
            <div v-if="stats.cr">
                <span class="sb-k">{{ t("game.ui.npc.cr") }}</span> {{ stats.cr }}
                <span v-if="stats.xp" class="sb-muted">({{ stats.xp }} XP)</span>
            </div>
        </div>
        <div class="sb-abilities">
            <component
                :is="roll ? 'button' : 'div'"
                v-for="(score, i) of stats.abilities"
                :key="i"
                class="sb-ability"
                :title="
                    roll
                        ? t('game.ui.npc.roll_check', { ability: t(`game.ui.npc.ability_${ABILITY_KEYS[i]}`) })
                        : undefined
                "
                @click="
                    roll?.(
                        withBonus(abilityMod(score)),
                        `${stats.name}: ${t(`game.ui.npc.ability_${ABILITY_KEYS[i]}`)} ${t('game.ui.npc.check')}`,
                    )
                "
            >
                <span class="sb-k">{{ t(`game.ui.npc.ability_${ABILITY_KEYS[i]}`) }}</span>
                <span class="sb-score">{{ score }}</span>
                <span class="sb-muted">{{ signed(abilityMod(score)) }}</span>
            </component>
        </div>
        <div v-for="line of lines" :key="line.label" class="sb-line">
            <span class="sb-k">{{ line.label }}</span> {{ line.value }}
        </div>
        <section v-for="section of sections" :key="section.title" class="sb-section">
            <div class="sb-section-title">{{ section.title }}</div>
            <p v-for="entry of section.entries" :key="entry.name" class="sb-entry">
                <span class="sb-entry-name">{{ entry.name }}.</span>
                <template v-if="roll && (entry.hit !== undefined || entry.dmg)">
                    <button
                        v-if="entry.hit !== undefined"
                        class="sb-roll"
                        :title="t('game.ui.npc.roll_hit')"
                        @click="roll(withBonus(entry.hit), `${stats.name}: ${entry.name} ${t('game.ui.npc.to_hit')}`)"
                    >
                        🎲 {{ signed(entry.hit) }}
                    </button>
                    <button
                        v-if="entry.dmg"
                        class="sb-roll sb-roll-dmg"
                        :title="t('game.ui.npc.roll_damage')"
                        @click="
                            roll(entry.dmg.join('+'), `${stats.name}: ${entry.name} ${t('game.ui.npc.damage_roll')}`)
                        "
                    >
                        🎲 {{ entry.dmg.join(" + ") }}
                    </button>
                </template>
                {{ entry.desc }}
            </p>
        </section>
    </div>
</template>

<style scoped lang="scss">
.stat-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    line-height: 1.45;
}

.sb-name {
    color: var(--pa-text);
    font-size: 17px;
    font-weight: 700;
}

.sb-sub {
    margin-top: -6px;
    color: var(--pa-muted);
    font-style: italic;
}

.sb-based {
    margin-top: -4px;
    color: var(--pa-muted);
    font-size: 11px;
}

.sb-core {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 12px;
    padding: 6px 0;
    border-top: solid 1px var(--pa-border);
}

.sb-k {
    color: var(--pa-primary);
    font-weight: 700;
}

.sb-muted {
    color: var(--pa-muted);
}

.sb-abilities {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
    padding: 6px 0;
    border-top: solid 1px var(--pa-border);
    border-bottom: solid 1px var(--pa-border);
}

.sb-ability {
    border: solid 1px transparent;
    color: var(--pa-text);
    font: inherit;
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 4px 0;
    border-radius: 6px;
    background-color: var(--pa-panel-2);
    font-size: 12px;

    .sb-k {
        font-size: 10px;
        letter-spacing: 0.05em;
    }
}

button.sb-ability {
    cursor: pointer;

    &:hover {
        border-color: var(--pa-primary);
    }
}

.sb-roll {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    margin: 0 3px 0 2px;
    padding: 0 7px;
    border: solid 1px var(--pa-primary);
    border-radius: 999px;
    background-color: var(--pa-selected);
    color: var(--pa-primary);
    font: inherit;
    font-size: 12px;
    font-weight: 700;
    vertical-align: 1px;
    cursor: pointer;

    &:hover {
        background-color: var(--pa-primary);
        color: var(--pa-on-primary);
    }
}

.sb-roll-dmg {
    border-color: #c0605d;
    background-color: rgba(192, 96, 93, 0.15);
    color: #e08a87;

    &:hover {
        background-color: #c0605d;
        color: #fff;
    }
}

.sb-score {
    font-size: 14px;
    font-weight: 700;
}

.sb-section-title {
    margin-top: 6px;
    padding-bottom: 2px;
    border-bottom: solid 1px var(--pa-primary);
    color: var(--pa-primary);
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
}

.sb-entry {
    margin: 4px 0;
}

.sb-entry-name {
    font-weight: 700;
    font-style: italic;
}
</style>
