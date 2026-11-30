<script lang="ts" setup>
import { ref } from "vue";

import type { GlobalId } from "../../../core/id";
import { i18n } from "../../../i18n";
import { askDmToOpen, getPickLockModifier, pickLock, setPickLockModifier } from "../../mapBuilder/pickLock";

const emit = defineEmits(["close-toast"]);
const props = defineProps<{ door: GlobalId }>();
// Toasts are rendered outside the main app, so use the global translator rather than useI18n()
const t = i18n.global.t;

const modifier = ref(getPickLockModifier());

function pick(): void {
    const value = Number.isFinite(modifier.value) ? Math.trunc(modifier.value) : 0;
    setPickLockModifier(value);
    pickLock(props.door, value);
    emit("close-toast");
}

function ask(): void {
    askDmToOpen(props.door);
    emit("close-toast");
}
</script>

<template>
    <div class="pick-lock" @click.stop>
        <div class="title">
            <font-awesome-icon icon="lock" />
            {{ t("game.ui.tools.MapBuilderTool.locked_door") }}
        </div>
        <label class="modifier">
            {{ t("game.ui.tools.MapBuilderTool.pick_bonus") }}
            <input v-model.number="modifier" type="number" min="-5" max="20" @keydown.stop />
        </label>
        <div class="actions">
            <button class="primary" @click="pick">
                <font-awesome-icon icon="dice-d20" />
                {{ t("game.ui.tools.MapBuilderTool.pick_lock") }}
            </button>
            <button @click="ask">{{ t("game.ui.tools.MapBuilderTool.ask_dm") }}</button>
        </div>
        <div class="hint">{{ t("game.ui.tools.MapBuilderTool.pick_hint") }}</div>
    </div>
</template>

<style lang="scss" scoped>
.pick-lock {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;

    .title {
        font-weight: bold;
    }

    .modifier {
        display: flex;
        align-items: center;
        gap: 0.4rem;

        input {
            width: 4rem;
            color: black;
        }
    }

    .actions {
        display: flex;
        gap: 0.4rem;
    }

    button {
        border: none;
        border-radius: 6px;
        padding: 0.3rem 0.6rem;
        cursor: pointer;
        background-color: white;
        color: #2a6f97;

        &.primary {
            font-weight: bold;
        }
    }

    .hint {
        font-size: 0.8em;
        opacity: 0.85;
    }
}
</style>
