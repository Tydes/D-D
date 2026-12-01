<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";

declare global {
    interface ArrayConstructor {
        // eslint-disable-next-line @typescript-eslint/method-signature-style, @typescript-eslint/no-redundant-type-constituents
        isArray(arg: ReadonlyArray<any> | any): arg is ReadonlyArray<any>;
    }
}

import ContextMenuSection from "./ContextMenuSection.vue";
import type { Section } from "./types";

defineEmits<(e: "cm:close") => void>();
const props = defineProps<{
    left: number;
    top: number;
    sections: readonly Section[];
    visible: boolean;
}>();

const menu = ref<HTMLDivElement | null>(null);

const deltaLeft = ref(0);
const deltaTop = ref(0);

// Ensure the content is visible when we are at the bottom or right hand side
watch(
    () => props.visible,
    async (visible) => {
        if (visible) {
            await nextTick(() => {
                const el = menu.value!;
                deltaLeft.value = 0;
                if (props.left + el.clientWidth > window.innerWidth) {
                    deltaLeft.value = el.clientWidth;
                }
                deltaTop.value = 0;
                if (props.top + el.clientHeight > window.innerHeight) {
                    deltaTop.value = el.clientHeight;
                }
                el.focus();
            });
        }
    },
);

function isVisible(section: Section): boolean {
    if (Array.isArray(section)) return section.some((item) => isVisible(item));
    else if ("subitems" in section) return section.subitems.some((s) => isVisible(s));
    return !(section.disabled ?? false);
}

const visibleSections = computed(() => props.sections.filter((section) => isVisible(section)));
</script>

<template>
    <div
        v-show="visible"
        ref="menu"
        class="ContextMenu"
        tabindex="-1"
        :style="{ left: `${left - deltaLeft}px`, top: `${top - deltaTop}px` }"
        @blur="$emit('cm:close')"
        @contextmenu.stop.prevent
    >
        <ul>
            <ContextMenuSection :sections="visibleSections" @cm:close="$emit('cm:close')" />
        </ul>
    </div>
</template>

<style lang="scss">
@layer base-context {
    .ContextMenu {
        position: fixed;
        pointer-events: auto;

        &:focus-visible {
            outline: none;
        }

        ul {
            border: solid 1px var(--pa-border);
            border-radius: 10px;
            background: var(--pa-panel);
            color: var(--pa-text);
            list-style: none;
            padding: 6px;
            margin: 0;
            width: max-content;
            font-size: 14px;

            box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);

            li {
                padding: 7px 14px;
                border-radius: 6px;
                cursor: pointer;

                display: grid;
                grid-template-columns: 1fr auto;
                align-items: center;

                &.selected {
                    background-color: var(--pa-selected);
                    color: var(--pa-primary);
                }

                &:not(.divider):hover {
                    background-color: var(--pa-panel-2);
                }

                &.divider {
                    border-radius: 0;
                    border-bottom: 1px solid var(--pa-border);
                    padding-top: 0.25rem;
                    padding-bottom: 0;
                    margin-bottom: 0.25rem;
                }

                > span:has(+ svg) {
                    min-width: 5rem;
                }
            }
        }

        ul > li {
            clear: left;
            position: relative;

            ul {
                display: none;
                position: absolute;
                left: 100%;
                top: -1px;
            }

            &:hover > ul {
                display: flex;
                flex-direction: column;
            }
        }
    }
}
</style>
