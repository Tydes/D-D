<script setup lang="ts">
import { computed, type DeepReadonly, watch } from "vue";
import { useI18n } from "vue-i18n";

import { getImageSrcFromHash } from "../../../assets/utils";
import { getShape } from "../../id";
import type { IAsset } from "../../interfaces/shapes/asset";
import { shownHealth, watchHealth } from "../../npc/store";
import { accessSystem } from "../../systems/access";
import { gameState } from "../../systems/game/state";
import { initiativeSystem } from "../../systems/initiative";
import type { InitiativeData } from "../../systems/initiative/models";
import { initiativeState } from "../../systems/initiative/state";
import { openInitiativeDialog } from "../../systems/initiative/ui";
import { getProperties } from "../../systems/properties/state";
import HealthChip from "../npc/HealthChip.vue";

import { tokenName } from "./characterSheet";
import ShellIcon from "./ShellIcon.vue";

type Actor = DeepReadonly<InitiativeData>;

const { t } = useI18n();

const entries = computed(() =>
    initiativeState.reactive.editLock === undefined
        ? initiativeState.reactive.locationData
        : initiativeState.reactive.newData,
);

const visible = computed(() => initiativeState.reactive.isActive && entries.value.length > 0);
const turn = computed(() => initiativeState.reactive.turnCounter);
const round = computed(() => initiativeState.reactive.roundCounter);

// Same rules as the initiative window: hidden entries only show for the DM and the token's owners
function canSee(actor: Actor): boolean {
    if (gameState.reactive.isDm || actor.isVisible) return true;
    if (actor.localId === undefined) return false;
    return accessSystem.hasAccessToReactive(actor.localId, "edit");
}

function nameOf(actor: Actor): string {
    if (actor.localId === undefined) return "?";
    // The full store: the reactive copy only has selected tokens
    const props = getProperties(actor.localId);
    if (props === undefined) return "?";
    if (props.nameVisible || accessSystem.hasAccessToReactive(actor.localId, "edit")) {
        return tokenName(actor.localId) ?? t("game.ui.shell.CharacterCard.unnamed");
    }
    return "?";
}

function imageOf(actor: Actor): string | undefined {
    if (actor.localId === undefined) return undefined;
    const shape = getShape(actor.localId);
    if (shape?.type !== "assetrect") return undefined;
    const hash = (shape as IAsset).assetHash.value;
    return hash ? getImageSrcFromHash(hash) : undefined;
}

function initials(name: string): string {
    const parts = name
        .trim()
        .split(/\s+/)
        .filter((p) => p !== "");
    if (parts.length === 0 || name === "?") return "?";
    return parts
        .slice(0, 2)
        .map((p) => p[0]!.toUpperCase())
        .join("");
}

const shown = computed(() =>
    entries.value
        .map((actor, index) => ({ actor, index }))
        .filter(({ actor }) => canSee(actor))
        .map(({ actor, index }) => {
            const name = nameOf(actor);
            return {
                key: actor.globalId,
                name,
                initials: initials(name),
                image: imageOf(actor),
                initiative: actor.initiative,
                current: index === turn.value,
                mine: actor.localId !== undefined && accessSystem.hasAccessToReactive(actor.localId, "edit"),
            };
        }),
);

// NPCs in the order: follow their health word (shown beside the name when it's their turn)
watch(
    () => entries.value.map((a) => a.localId),
    (ids) => {
        for (const id of ids) if (id !== undefined) void watchHealth(id);
    },
    { immediate: true },
);
const currentHealth = computed(() => {
    const actor = entries.value[turn.value];
    if (actor?.localId === undefined || !canSee(actor)) return undefined;
    return shownHealth(actor.localId);
});

const currentName = computed(() => {
    const actor = entries.value[turn.value];
    if (actor === undefined) return "";
    return canSee(actor) ? nameOf(actor) : t("game.ui.shell.TurnOrderBar.hidden");
});

// The DM, or whoever controls the creature whose turn it is, can end the turn
const canAdvance = computed(() => initiativeSystem.owns());
const isMyTurn = computed(() => !gameState.reactive.isDm && canAdvance.value);
</script>

<template>
    <section v-if="visible" class="turn-order" :aria-label="t('game.ui.shell.TurnOrderBar.title')">
        <div class="to-round" :title="t('game.ui.shell.TurnOrderBar.round_hint')">
            <span class="to-label">{{ t("game.ui.shell.TurnOrderBar.round") }}</span>
            <span class="to-round-number">{{ round }}</span>
        </div>
        <ol class="to-list">
            <li
                v-for="entry of shown"
                :key="entry.key"
                class="to-entry"
                :class="{ 'to-current': entry.current, 'to-mine': entry.mine }"
                :title="entry.initiative === undefined ? entry.name : `${entry.name} (${entry.initiative})`"
            >
                <span class="to-avatar">
                    <img v-if="entry.image" :src="entry.image" alt="" />
                    <span v-else>{{ entry.initials }}</span>
                </span>
            </li>
        </ol>
        <div class="to-now">
            <span class="to-label">
                {{ isMyTurn ? t("game.ui.shell.TurnOrderBar.your_turn") : t("game.ui.shell.TurnOrderBar.now") }}
            </span>
            <span class="to-now-name">
                {{ currentName }}
                <HealthChip v-if="currentHealth" :state="currentHealth.state" />
            </span>
        </div>
        <button
            v-if="gameState.reactive.isDm"
            class="to-icon"
            :title="t('game.ui.shell.TurnOrderBar.previous')"
            :aria-label="t('game.ui.shell.TurnOrderBar.previous')"
            @click="initiativeSystem.previousTurn()"
        >
            <ShellIcon name="back" :size="15" />
        </button>
        <button v-if="canAdvance" class="to-next" @click="initiativeSystem.nextTurn()">
            {{ isMyTurn ? t("game.ui.shell.TurnOrderBar.end_turn") : t("game.ui.shell.TurnOrderBar.next") }}
        </button>
        <button
            class="to-icon"
            :title="t('game.ui.shell.TurnOrderBar.open_list')"
            :aria-label="t('game.ui.shell.TurnOrderBar.open_list')"
            @click="openInitiativeDialog(true)"
        >
            <ShellIcon name="initiative" :size="15" />
        </button>
    </section>
</template>

<style scoped lang="scss">
.turn-order {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: calc(100% - 2rem);
    padding: 6px 8px 6px 12px;
    box-sizing: border-box;

    border: solid 1px var(--pa-border);
    border-radius: 999px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
    font-size: 13px;
}

button {
    font: inherit;
    cursor: pointer;

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: 1px;
    }
}

.to-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--pa-muted);
}

.to-round {
    display: flex;
    flex-direction: column;
    align-items: center;
    flex: none;
    line-height: 1.1;
}

.to-round-number {
    font-size: 16px;
    font-weight: 700;
}

.to-list {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    margin: 0;
    padding: 0;
    overflow-x: auto;
    list-style: none;
}

.to-entry {
    flex: none;
    opacity: 0.65;

    &.to-current {
        opacity: 1;

        .to-avatar {
            width: 36px;
            height: 36px;
            border-color: var(--pa-primary);
            box-shadow: 0 0 0 2px var(--pa-selected);
        }
    }

    &.to-mine .to-avatar {
        border-style: solid;
        border-color: var(--pa-accent);
    }
}

.to-avatar {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: solid 2px var(--pa-border);
    border-radius: 50%;
    background-color: var(--pa-panel-2);
    font-size: 11px;
    font-weight: 700;
    overflow: hidden;
    transition:
        width 0.15s ease,
        height 0.15s ease;

    img {
        width: 100%;
        height: 100%;
        object-fit: cover;
    }
}

.to-now {
    display: flex;
    flex-direction: column;
    flex: none;
    max-width: 10rem;
    line-height: 1.2;
}

.to-now-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 700;
}

.to-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: var(--pa-muted);

    &:hover {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
    }
}

.to-next {
    flex: none;
    height: 30px;
    padding: 0 14px;
    border: none;
    border-radius: 999px;
    background-color: var(--pa-primary);
    color: var(--pa-on-primary);
    font-weight: 600;

    &:hover {
        background-color: var(--pa-primary-hover);
    }
}
</style>
