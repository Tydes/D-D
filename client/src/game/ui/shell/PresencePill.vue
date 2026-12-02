<script setup lang="ts">
// Connection status and who's online, in the top bar. Click it for the list; the DM can jump to where a player is looking.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";

import { Role } from "../../models/role";
import { setCenterPosition } from "../../position";
import { clientSystem } from "../../systems/client";
import type { ClientId } from "../../systems/client/models";
import { gameState } from "../../systems/game/state";
import { playerSystem } from "../../systems/players";
import { playerState } from "../../systems/players/state";

const { t } = useI18n();

const connected = computed(() => gameState.reactive.isConnected);
const isDm = computed(() => gameState.reactive.isDm);

interface Online {
    id: number;
    name: string;
    initials: string;
    dm: boolean;
    me: boolean;
    client: ClientId | undefined;
}

const online = computed<Online[]>(() => {
    const me = playerSystem.getCurrentPlayer()?.id;
    const list: Online[] = [];
    for (const [id, player] of playerState.reactive.players) {
        const clients = [...clientSystem.getClients(id)];
        if (clients.length === 0 && id !== me) continue;
        list.push({
            id,
            name: player.name,
            initials: player.name.slice(0, 2).toUpperCase(),
            dm: player.role === Role.DM,
            me: id === me,
            client: clients[0],
        });
    }
    // You first, then the DM, then players by name
    return list.toSorted(
        (a, b) => Number(b.me) - Number(a.me) || Number(b.dm) - Number(a.dm) || a.name.localeCompare(b.name),
    );
});
const others = computed(() => online.value.filter((p) => !p.me));
const shown = computed(() => others.value.slice(0, 4));

const label = computed(() => {
    if (!connected.value) return t("game.ui.shell.presence.reconnecting");
    return others.value.length === 0
        ? t("game.ui.shell.presence.only_you")
        : t("game.ui.shell.presence.online", { n: others.value.length });
});

const open = ref(false);
function onDocClick(event: MouseEvent): void {
    if (!(event.target as HTMLElement).closest(".presence")) open.value = false;
}
onMounted(() => window.addEventListener("pointerdown", onDocClick));
onUnmounted(() => window.removeEventListener("pointerdown", onDocClick));

function jumpTo(person: Online): void {
    if (person.client === undefined) return;
    const location = clientSystem.getClientLocation(person.client);
    if (location !== undefined) setCenterPosition(location);
    open.value = false;
}
</script>

<template>
    <div class="presence">
        <button
            class="pr-pill"
            :class="{ 'pr-offline': !connected }"
            :title="label"
            :aria-expanded="open"
            @click="open = !open"
        >
            <span class="pr-dot"></span>
            <span class="pr-avatars">
                <span v-for="p of shown" :key="p.id" class="pr-avatar" :class="{ 'pr-dm': p.dm }">{{
                    p.initials
                }}</span>
                <span v-if="others.length > shown.length" class="pr-avatar pr-more"
                    >+{{ others.length - shown.length }}</span
                >
            </span>
            <span class="pr-label">{{ label }}</span>
        </button>
        <div v-if="open" class="pr-menu" role="dialog">
            <div class="pr-title">
                {{ connected ? t("game.ui.shell.presence.connected") : t("game.ui.shell.presence.reconnecting") }}
            </div>
            <ul>
                <li v-for="p of online" :key="p.id">
                    <span class="pr-avatar" :class="{ 'pr-dm': p.dm }">{{ p.initials }}</span>
                    <span class="pr-name">
                        {{ p.name }}
                        <span class="pr-role">
                            {{
                                p.me
                                    ? t("game.ui.shell.presence.you")
                                    : p.dm
                                      ? t("game.ui.shell.presence.dm")
                                      : t("game.ui.shell.presence.player")
                            }}
                        </span>
                    </span>
                    <button
                        v-if="isDm && !p.me && p.client !== undefined"
                        class="pr-jump"
                        :title="t('game.ui.shell.presence.jump_hint', { name: p.name })"
                        @click="jumpTo(p)"
                    >
                        {{ t("game.ui.shell.presence.jump") }}
                    </button>
                </li>
            </ul>
            <p v-if="others.length === 0" class="pr-empty">{{ t("game.ui.shell.presence.nobody") }}</p>
        </div>
    </div>
</template>

<style scoped lang="scss">
.presence {
    position: relative;
}

.pr-pill {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 10px 0 9px;
    border: solid 1px var(--pa-border);
    border-radius: 999px;
    background-color: var(--pa-panel-2);
    color: var(--pa-muted);
    font: inherit;
    font-size: 13px;
    cursor: pointer;

    &:hover {
        color: var(--pa-text);
    }
}

.pr-dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background-color: #4aaa6e;
    box-shadow: 0 0 0 3px rgba(74, 170, 110, 0.2);

    .pr-offline & {
        background-color: #e0a03c;
        box-shadow: 0 0 0 3px rgba(224, 160, 60, 0.25);
        animation: pr-pulse 1.2s ease-in-out infinite;
    }
}

@keyframes pr-pulse {
    50% {
        opacity: 0.35;
    }
}

.pr-avatars {
    display: flex;

    .pr-avatar + .pr-avatar {
        margin-left: -6px;
    }

    &:empty {
        display: none;
    }
}

.pr-avatar {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 22px;
    height: 22px;
    border: solid 2px var(--pa-panel-2);
    border-radius: 50%;
    background-color: var(--pa-selected);
    color: var(--pa-primary);
    font-size: 9px;
    font-weight: 700;

    &.pr-dm {
        background-color: rgba(214, 184, 74, 0.25);
        color: #e2c35a;
    }

    &.pr-more {
        background-color: var(--pa-panel);
        color: var(--pa-muted);
    }
}

@media (max-width: 1250px) {
    .pr-label {
        display: none;
    }
}

.pr-menu {
    position: fixed;
    z-index: 30;
    min-width: 240px;
    margin-top: 6px;
    padding: 8px;
    border: solid 1px var(--pa-border);
    border-radius: 10px;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    white-space: normal;

    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }

    li {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px;
        border-radius: 6px;

        .pr-avatar {
            border-color: var(--pa-panel);
        }
    }
}

.pr-title {
    padding: 2px 6px 6px;
    color: var(--pa-muted);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
}

.pr-name {
    display: flex;
    flex: 1;
    flex-direction: column;
    font-size: 13px;
    font-weight: 600;
}

.pr-role {
    color: var(--pa-muted);
    font-size: 11px;
    font-weight: 400;
}

.pr-jump {
    padding: 3px 8px;
    border: solid 1px var(--pa-border);
    border-radius: 6px;
    background: transparent;
    color: var(--pa-text);
    font: inherit;
    font-size: 12px;
    cursor: pointer;

    &:hover {
        border-color: var(--pa-primary);
        color: var(--pa-primary);
    }
}

.pr-empty {
    margin: 4px 6px;
    color: var(--pa-muted);
    font-size: 12px;
}
</style>
