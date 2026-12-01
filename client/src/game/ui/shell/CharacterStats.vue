<script setup lang="ts">
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";

import type { LocalId } from "../../../core/id";

import { getCharacterService, numberOf } from "./characterSheet";

// Mounted only once the SRD character service exists, because useCharacter must run during setup
const props = defineProps<{ shape: LocalId; compact?: boolean }>();

const emit = defineEmits<(e: "name", name: string | undefined) => void>();

const { t } = useI18n();

const character = getCharacterService()!.useCharacter(() => props.shape);

// Let the card show the character's name from the sheet
watch(
    () => character.value?.details?.name,
    (name) => emit("name", name !== undefined && name.trim() !== "" ? name.trim() : undefined),
    { immediate: true },
);

const hp = computed(() => character.value?.state?.hitPoints);
// A sheet that hasn't been filled in has 0 max HP: show "–" rather than "0 / 0"
const maxHp = computed(() => {
    const max = numberOf(character.value?.hitPointMax);
    return max === undefined || max <= 0 ? undefined : max;
});
const ac = computed(() => numberOf(character.value?.armorClass));
const hpPercent = computed(() => {
    if (hp.value === undefined || maxHp.value === undefined || maxHp.value <= 0) return 0;
    return Math.max(0, Math.min(100, (hp.value.current / maxHp.value) * 100));
});
const hpLevel = computed(() => (hpPercent.value > 50 ? "ok" : hpPercent.value > 20 ? "low" : "critical"));
</script>

<template>
    <div v-if="character" class="cs-stats" :class="{ 'cs-compact': compact }">
        <div class="cs-hp" :title="t('game.ui.shell.CharacterCard.hp_hint')">
            <div class="cs-hp-text">
                <span class="cs-label">{{ t("game.ui.shell.CharacterCard.hp") }}</span>
                <span class="cs-value">
                    {{ maxHp === undefined ? "–" : (hp?.current ?? "–")
                    }}<span class="cs-max"> / {{ maxHp ?? "–" }}</span>
                </span>
                <span v-if="(hp?.temp ?? 0) > 0" class="cs-temp">
                    +{{ hp?.temp }} {{ t("game.ui.shell.CharacterCard.temp") }}
                </span>
            </div>
            <div class="cs-bar">
                <div class="cs-bar-fill" :class="`cs-${hpLevel}`" :style="{ width: `${hpPercent}%` }"></div>
            </div>
        </div>
        <div class="cs-ac" :title="t('game.ui.shell.CharacterCard.ac_hint')">
            <span class="cs-label">{{ t("game.ui.shell.CharacterCard.ac") }}</span>
            <span class="cs-value">{{ ac ?? "–" }}</span>
        </div>
    </div>
</template>

<style scoped lang="scss">
.cs-stats {
    display: flex;
    align-items: stretch;
    gap: 8px;
}

.cs-hp {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 5px;
}

.cs-hp-text {
    display: flex;
    align-items: baseline;
    gap: 6px;
}

.cs-label {
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--pa-muted);
}

.cs-value {
    font-size: 16px;
    font-weight: 700;
}

.cs-max {
    font-size: 13px;
    font-weight: 500;
    color: var(--pa-muted);
}

.cs-temp {
    font-size: 12px;
    color: var(--pa-accent-text);
}

.cs-bar {
    height: 6px;
    border-radius: 3px;
    background-color: var(--pa-panel-2);
    overflow: hidden;
}

.cs-bar-fill {
    height: 100%;
    border-radius: 3px;
    transition: width 0.3s ease;

    &.cs-ok {
        background-color: #4fbf6a;
    }

    &.cs-low {
        background-color: #e0a33a;
    }

    &.cs-critical {
        background-color: #e5574a;
    }
}

.cs-compact {
    gap: 6px;

    .cs-hp {
        gap: 3px;
    }

    .cs-value {
        font-size: 13px;
    }

    .cs-max {
        font-size: 11px;
    }

    .cs-bar {
        height: 4px;
    }

    .cs-ac {
        min-width: 34px;
        padding: 2px 4px;
        border-radius: 6px 6px 10px 10px;

        .cs-value {
            font-size: 13px;
        }
    }
}

.cs-ac {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    padding: 4px 6px;
    border: solid 1px var(--pa-border);
    border-radius: 8px 8px 14px 14px;
    background-color: var(--pa-panel-2);
}
</style>
