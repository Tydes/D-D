<script setup lang="ts">
import { ICONS, type IconName } from "./icons";

defineProps<{ name: IconName; size?: number }>();
</script>

<template>
    <svg
        class="shell-icon"
        viewBox="0 0 24 24"
        :width="size ?? 18"
        :height="size ?? 18"
        aria-hidden="true"
        focusable="false"
    >
        <path v-for="(d, i) of ICONS[name]" :key="i" :d="d" />
    </svg>
</template>

<style scoped>
.shell-icon {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
}
</style>
