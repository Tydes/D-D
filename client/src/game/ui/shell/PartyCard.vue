<script setup lang="ts">
// The DM's view of the party: every token a player controls, with HP and AC,
// plus a card for a selected NPC that has a character sheet.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";

import type { LocalId } from "../../../core/id";
import { getShape } from "../../id";
import { Role } from "../../models/role";
import { setCenterPosition } from "../../position";
import { accessSystem } from "../../systems/access";
import { accessState } from "../../systems/access/state";
import { floorSystem } from "../../systems/floors";
import { floorState } from "../../systems/floors/state";
import { gameState } from "../../systems/game/state";
import { playerState } from "../../systems/players/state";
import { selectedSystem } from "../../systems/selected";
import { selectedState } from "../../systems/selected/state";

import { canOpenCharacterSheet, getCharacterService, openCharacterSheet, tokenName } from "./characterSheet";
import CharacterStats from "./CharacterStats.vue";
import ShellIcon from "./ShellIcon.vue";

const { t } = useI18n();

// Token ownership isn't reactive in the app, so look again every couple of seconds
const tick = ref(0);
let timer: number | undefined;
onMounted(() => (timer = window.setInterval(() => tick.value++, 2000)));
onUnmounted(() => window.clearInterval(timer));

const visible = computed(() => gameState.reactive.isDm);

const playerNames = computed(
    () => new Set([...playerState.reactive.players.values()].filter((p) => p.role === Role.Player).map((p) => p.name)),
);

interface Member {
    id: LocalId;
    name: string;
    owners: string[];
}

const party = computed<Member[]>(() => {
    void tick.value;
    if (!visible.value) return [];
    const members: Member[] = [];
    for (const id of accessState.mutable.access.keys()) {
        if (getShape(id) === undefined) continue;
        const owners = [...accessSystem.getOwners(id)].filter(
            (user) => playerNames.value.has(user) && accessSystem.getAccess(id, user)?.edit === true,
        );
        if (owners.length === 0) continue;
        members.push({ id, name: displayName(id), owners });
    }
    return members.toSorted((a, b) => a.owners[0]!.localeCompare(b.owners[0]!) || a.name.localeCompare(b.name));
});

// Names from the character sheets, filled in by each row's stats
const sheetNames = ref(new Map<LocalId, string>());

function setSheetName(id: LocalId, name: string | undefined): void {
    const next = new Map(sheetNames.value);
    if (name === undefined) next.delete(id);
    else next.set(id, name);
    sheetNames.value = next;
}

function displayName(id: LocalId): string {
    return sheetNames.value.get(id) ?? tokenName(id) ?? t("game.ui.shell.CharacterCard.unnamed");
}

const hasService = computed(() => getCharacterService() !== undefined);

// A selected token outside the party that has a character sheet (an NPC, say)
const npc = computed<LocalId | undefined>(() => {
    void tick.value;
    const focus = selectedState.reactive.focus;
    if (focus === undefined || party.value.some((m) => m.id === focus)) return undefined;
    const read = getCharacterService()?.read;
    if (read === undefined) return undefined;
    return read(focus) === undefined ? undefined : focus;
});

const collapsed = ref(false);

function focusToken(id: LocalId): void {
    const shape = getShape(id);
    if (shape === undefined) return;
    const floor = shape.floor;
    if (floor !== undefined && floor.id !== floorState.currentFloor.value?.id) {
        floorSystem.selectFloor({ id: floor.id }, true);
    }
    const layer = shape.layer;
    if (layer !== undefined && layer.name !== floorState.currentLayer.value?.name) floorSystem.selectLayer(layer.name);
    selectedSystem.set(id);
    setCenterPosition(shape.center);
}

function open(id: LocalId): void {
    openCharacterSheet(id);
}
</script>

<template>
    <div v-if="visible && (party.length > 0 || npc !== undefined)" class="party-stack">
        <section v-if="npc !== undefined" class="party-card" :aria-label="t('game.ui.shell.PartyCard.selected')">
            <header class="pc-header">
                <span class="pc-title">{{ displayName(npc) }}</span>
                <span class="pc-tag">{{ t("game.ui.shell.PartyCard.selected") }}</span>
            </header>
            <CharacterStats v-if="hasService" :key="npc" :shape="npc" @name="setSheetName(npc, $event)" />
            <button v-if="canOpenCharacterSheet(npc)" class="pc-open" @click="open(npc)">
                <ShellIcon name="note" :size="15" />
                {{ t("game.ui.shell.CharacterCard.open_sheet") }}
            </button>
        </section>

        <section v-if="party.length > 0" class="party-card" :aria-label="t('game.ui.shell.PartyCard.title')">
            <button class="pc-header pc-toggle" :aria-expanded="!collapsed" @click="collapsed = !collapsed">
                <ShellIcon :name="collapsed ? 'chevronRight' : 'chevronDown'" :size="14" />
                <span class="pc-title">{{ t("game.ui.shell.PartyCard.title") }}</span>
                <span class="pc-tag">{{ party.length }}</span>
            </button>
            <ul v-if="!collapsed" class="pc-list">
                <li v-for="member of party" :key="member.id" class="pc-member">
                    <button
                        class="pc-name"
                        :title="t('game.ui.shell.PartyCard.focus_hint', { player: member.owners.join(', ') })"
                        @click="focusToken(member.id)"
                    >
                        <span class="pc-name-text">{{ member.name }}</span>
                        <span class="pc-owner">{{ member.owners.join(", ") }}</span>
                    </button>
                    <CharacterStats
                        v-if="hasService"
                        :key="member.id"
                        :shape="member.id"
                        compact
                        @name="setSheetName(member.id, $event)"
                    />
                    <button
                        v-if="canOpenCharacterSheet(member.id)"
                        class="pc-icon"
                        :title="t('game.ui.shell.CharacterCard.open_sheet')"
                        :aria-label="t('game.ui.shell.CharacterCard.open_sheet')"
                        @click="open(member.id)"
                    >
                        <ShellIcon name="note" :size="15" />
                    </button>
                </li>
            </ul>
        </section>
    </div>
</template>

<style scoped lang="scss">
.party-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.party-card {
    pointer-events: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 19rem;
    max-height: 45vh;
    padding: 8px 10px 10px;
    box-sizing: border-box;
    overflow-y: auto;

    border: solid 1px var(--pa-border);
    border-radius: 12px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    font-size: 13px;
}

button {
    font: inherit;
    color: inherit;
    cursor: pointer;

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: 1px;
    }
}

.pc-header {
    display: flex;
    align-items: center;
    gap: 6px;
}

.pc-toggle {
    width: 100%;
    padding: 2px 0;
    border: none;
    background: transparent;
    text-align: left;
}

.pc-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
}

.pc-tag {
    flex: none;
    padding: 1px 7px;
    border-radius: 999px;
    background-color: var(--pa-panel-2);
    color: var(--pa-muted);
    font-size: 11px;
}

.pc-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.pc-member {
    display: grid;
    grid-template-columns: 6.5rem 1fr auto;
    align-items: center;
    gap: 8px;
}

.pc-name {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 2px 4px;
    border: none;
    border-radius: 6px;
    background: transparent;
    text-align: left;

    &:hover {
        background-color: var(--pa-panel-2);
    }
}

.pc-name-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
}

.pc-owner {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--pa-muted);
}

.pc-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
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

.pc-open {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 30px;
    border: solid 1px var(--pa-border);
    border-radius: 8px;
    background-color: var(--pa-panel-2);
    font-weight: 600;

    &:hover {
        border-color: var(--pa-primary);
    }
}
</style>
