<script setup lang="ts">
// The health word for an NPC: Healthy, Hurt, Bloodied, Nearly dead, Down.
import { useI18n } from "vue-i18n";

import type { HealthState } from "../../npc/types";

defineProps<{ state: HealthState }>();
const { t } = useI18n();
</script>

<template>
    <span class="health-chip" :class="`hc-${state}`">{{ t(`game.ui.npc.health_${state}`) }}</span>
</template>

<style scoped lang="scss">
.health-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.02em;
    white-space: nowrap;
}

.hc-healthy {
    background-color: rgba(74, 170, 110, 0.18);
    color: #6fcf97;
}

.hc-hurt {
    background-color: rgba(214, 184, 74, 0.18);
    color: #e2c35a;
}

.hc-bloodied {
    background-color: rgba(224, 128, 60, 0.2);
    color: #f0995a;
}

.hc-critical {
    background-color: rgba(220, 70, 70, 0.2);
    color: #f07070;
}

.hc-down {
    background-color: rgba(140, 140, 140, 0.2);
    color: #b0b0b0;
}
</style>
