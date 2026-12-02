<script setup lang="ts">
// The selected token: its character sheet numbers (if it has a sheet), and the token's own info
// (trackers, auras, notes) from the existing selection panel. NPCs show their stat block and hit points instead.
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import type { LocalId } from "../../../../core/id";
import type { DataBlock } from "../../../dataBlock/db";
import { loadNpc, shownHealth, watchHealth } from "../../../npc/store";
import type { NpcData } from "../../../npc/types";
import { accessSystem } from "../../../systems/access";
import { gameState } from "../../../systems/game/state";
import { selectedState } from "../../../systems/selected/state";
import HealthChip from "../../npc/HealthChip.vue";
import NpcPanel from "../../npc/NpcPanel.vue";
import { openAddToken } from "../../npc/state";
import SelectionInfo from "../../SelectionInfo.vue";
import { canOpenCharacterSheet, getCharacterService, openCharacterSheet, tokenName } from "../characterSheet";
import CharacterStats from "../CharacterStats.vue";
import ShellIcon from "../ShellIcon.vue";

const { t } = useI18n();

// Token names and sheets aren't reactive for every token, so look again now and then
const tick = ref(0);
let timer: number | undefined;
onMounted(() => (timer = window.setInterval(() => tick.value++, 2000)));
onUnmounted(() => window.clearInterval(timer));

const focus = computed<LocalId | undefined>(() => selectedState.reactive.focus);

const sheetName = ref<string | undefined>();
const name = computed(() => {
    void tick.value;
    if (focus.value === undefined) return "";
    return sheetName.value ?? tokenName(focus.value) ?? t("game.ui.shell.CharacterCard.unnamed");
});

// Only read sheet numbers for tokens that have a sheet (reading creates sheet data otherwise)
const hasSheet = computed(() => {
    void tick.value;
    const id = focus.value;
    const service = getCharacterService();
    if (id === undefined || service === undefined) return false;
    if (!gameState.reactive.isDm && !accessSystem.hasAccessTo(id, "edit")) return false;
    return service.read?.(id) !== undefined;
});

// NPC tokens: the DM gets the stat block, everyone gets the health word (if the DM shows it)
const npcBlock = shallowRef<DataBlock<NpcData, NpcData> | undefined>();
const npcFor = ref<LocalId | undefined>();
watch(
    focus,
    async (id) => {
        npcBlock.value = undefined;
        npcFor.value = id;
        if (id === undefined) return;
        void watchHealth(id);
        const block = await loadNpc(id);
        if (npcFor.value === id) npcBlock.value = block;
    },
    { immediate: true },
);
const health = computed(() => (focus.value === undefined ? undefined : shownHealth(focus.value)));
const isNpc = computed(() => npcBlock.value !== undefined || health.value !== undefined);

const canOpen = computed(() => focus.value !== undefined && !isNpc.value && canOpenCharacterSheet(focus.value));
const isDm = computed(() => gameState.reactive.isDm);
</script>

<template>
    <div class="character-panel">
        <template v-if="focus === undefined">
            <p class="sb-hint">{{ t("game.ui.shell.sidebar.character_empty") }}</p>
            <button v-if="isDm" class="sb-button" @click="openAddToken()">
                <ShellIcon name="token" :size="15" />
                {{ t("game.ui.npc.add_token_button") }}
            </button>
        </template>
        <template v-else>
            <div class="char-head">
                <ShellIcon name="token" :size="18" />
                <span class="char-name">{{ name }}</span>
                <HealthChip v-if="health && !npcBlock" :state="health.state" />
            </div>
            <NpcPanel v-if="npcBlock" :key="focus" :shape="focus" :block="npcBlock" />
            <CharacterStats v-else-if="hasSheet && !isNpc" :key="focus" :shape="focus" @name="sheetName = $event" />
            <button v-if="canOpen" class="sb-button" @click="openCharacterSheet(focus)">
                <ShellIcon name="note" :size="15" />
                {{ t("game.ui.shell.CharacterCard.open_sheet") }}
            </button>
        </template>
        <!-- Trackers, auras and notes of the selection (empty when nothing is selected) -->
        <SelectionInfo class="char-selection" />
    </div>
</template>

<style scoped lang="scss">
.character-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.char-head {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--pa-primary);
}

.char-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--pa-text);
    font-size: 16px;
    font-weight: 700;
}

// The selection panel was a floating card; inside the sidebar it sits flat
.char-selection :deep(#selection-menu) {
    min-width: 0;
    opacity: 1;
    border: none;
    border-radius: 8px;
    box-shadow: none;
}
</style>
