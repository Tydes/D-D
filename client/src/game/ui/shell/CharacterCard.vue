<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

import { getImageSrcFromHash } from "../../../assets/utils";
import type { LocalId } from "../../../core/id";
import { getShape } from "../../id";
import type { IAsset } from "../../interfaces/shapes/asset";
import { accessState } from "../../systems/access/state";
import { gameState } from "../../systems/game/state";
import { selectedState } from "../../systems/selected/state";

import { canOpenCharacterSheet, getCharacterService, openCharacterSheet, tokenName } from "./characterSheet";
import CharacterStats from "./CharacterStats.vue";
import ShellIcon from "./ShellIcon.vue";

const { t } = useI18n();

// The tokens this player controls
const owned = computed<LocalId[]>(() => [...(accessState.reactive.ownedTokens.get("edit") ?? [])]);

// The selected token if it's theirs, otherwise their first token
const shape = computed<LocalId | undefined>(() => {
    const focus = selectedState.reactive.focus;
    if (focus !== undefined && owned.value.includes(focus)) return focus;
    for (const id of selectedState.reactive.selected) if (owned.value.includes(id)) return id;
    return owned.value[0];
});

// Players only; the DM runs many tokens
const visible = computed(() => !gameState.reactive.isDm && shape.value !== undefined);

// Token names aren't reactive for unselected tokens, so check again now and then
const tick = ref(0);
let timer: number | undefined;
onMounted(() => (timer = window.setInterval(() => tick.value++, 2000)));
onUnmounted(() => window.clearInterval(timer));

// The name from the character sheet wins; otherwise the token's own name
const sheetName = ref<string | undefined>();
watch(shape, () => (sheetName.value = undefined));

const name = computed(() => {
    void tick.value;
    if (shape.value === undefined) return "";
    return sheetName.value ?? tokenName(shape.value) ?? "";
});

const portrait = computed(() => {
    if (shape.value === undefined) return undefined;
    const s = getShape(shape.value);
    if (s?.type !== "assetrect") return undefined;
    const hash = (s as IAsset).assetHash.value;
    return hash ? getImageSrcFromHash(hash) : undefined;
});

const hasService = computed(() => getCharacterService() !== undefined);
const canOpen = computed(() => shape.value !== undefined && canOpenCharacterSheet(shape.value));

function open(): void {
    if (shape.value !== undefined) openCharacterSheet(shape.value);
}
</script>

<template>
    <section
        v-if="visible && shape !== undefined"
        class="character-card"
        :aria-label="t('game.ui.shell.CharacterCard.title')"
    >
        <div class="cc-head">
            <div class="cc-portrait">
                <img v-if="portrait" :src="portrait" alt="" />
                <ShellIcon v-else name="token" :size="22" />
            </div>
            <div class="cc-name" :title="name">{{ name || t("game.ui.shell.CharacterCard.unnamed") }}</div>
            <button
                v-if="owned.length > 1"
                class="cc-small"
                :title="t('game.ui.shell.CharacterCard.switch_hint')"
                :aria-label="t('game.ui.shell.CharacterCard.switch_hint')"
                disabled
            >
                {{ owned.indexOf(shape) + 1 }}/{{ owned.length }}
            </button>
        </div>
        <CharacterStats v-if="hasService" :key="shape" :shape="shape" @name="sheetName = $event" />
        <button v-if="canOpen" class="cc-open" @click="open">
            <ShellIcon name="note" :size="15" />
            {{ t("game.ui.shell.CharacterCard.open_sheet") }}
        </button>
    </section>
</template>

<style scoped lang="scss">
.character-card {
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 15rem;
    padding: 10px;
    box-sizing: border-box;

    border: solid 1px var(--pa-border);
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    font-size: 13px;
}

.cc-head {
    display: flex;
    align-items: center;
    gap: 10px;
}

.cc-portrait {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 40px;
    height: 40px;
    border: solid 2px var(--pa-primary);
    border-radius: 50%;
    background-color: var(--pa-panel-2);
    color: var(--pa-muted);
    overflow: hidden;

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
}

.cc-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
    font-weight: 700;
}

.cc-small {
    flex: none;
    padding: 2px 6px;
    border: none;
    border-radius: 999px;
    background-color: var(--pa-panel-2);
    color: var(--pa-muted);
    font: inherit;
    font-size: 11px;
}

.cc-open {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 30px;
    border: solid 1px var(--pa-border);
    border-radius: 8px;
    background-color: var(--pa-panel-2);
    color: var(--pa-text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;

    &:hover {
        border-color: var(--pa-primary);
    }
}
</style>
