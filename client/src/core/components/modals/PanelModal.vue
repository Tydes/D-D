<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import type { PanelTab } from "../../../game/systems/ui/types";

import Modal from "./Modal.vue";

const { tabs } = defineProps<{
    visible: boolean;
    tabs: (PanelTab & { props?: object; group?: string })[];
}>();

const emit = defineEmits<{
    (e: "update:visible", visible: boolean): void;
    (e: "close"): void;
}>();

const selection = defineModel<string | undefined>("selection", { required: true });

const { t } = useI18n();

const activeTab = computed(() => {
    const tab = tabs.find((tab) => tab.id === selection.value);
    if (tab === undefined) return undefined;
    return {
        ...tab,
        props: { ...tab.props, tabSelected: computed(() => tab.id === selection.value) },
    };
});

// A group heading is drawn above the first tab of each group
function startsGroup(index: number): boolean {
    const group = tabs[index]?.group;
    return group !== undefined && group !== tabs[index - 1]?.group;
}

function setSelection(id: string): void {
    selection.value = id;
}

function hideModal(): void {
    emit("update:visible", false);
    emit("close");
}
</script>

<template>
    <Modal :visible="visible" :colour="'var(--pa-panel)'" :mask="false">
        <template #header="m">
            <div class="modal-header" draggable="true" @dragstart="m.dragStart" @dragend="m.dragEnd">
                <div><slot name="title"></slot></div>
                <button class="header-close" type="button" :title="t('common.close')" @click.stop="hideModal">
                    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                        <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                </button>
            </div>
        </template>
        <div class="modal-body">
            <div id="categories">
                <template v-for="(tab, index) of tabs" :key="tab.id">
                    <div v-if="startsGroup(index)" class="category-group">{{ tab.group }}</div>
                    <div
                        class="category"
                        :class="{ selected: tab.id === selection }"
                        role="tab"
                        :aria-selected="tab.id === selection"
                        tabindex="0"
                        @click="setSelection(tab.id)"
                        @keydown.enter="setSelection(tab.id)"
                    >
                        {{ tab.label }}
                    </div>
                </template>
            </div>
            <div style="display: flex; flex-direction: column">
                <template v-if="activeTab">
                    <KeepAlive>
                        <component :is="activeTab.component" v-bind="activeTab.props" @close="hideModal" />
                    </KeepAlive>
                </template>
            </div>
        </div>
    </Modal>
</template>

<style scoped lang="scss">
.modal-header {
    position: relative;
    padding: 12px 48px 12px 16px;
    border-bottom: solid 1px var(--pa-border);
    background-color: var(--pa-panel);
    color: var(--pa-text);
    font-size: 17px;
    font-weight: 700;
    cursor: move;
}

.header-close {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    padding: 0;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--pa-muted);
    cursor: pointer;

    svg {
        fill: none;
        stroke: currentColor;
        stroke-width: 2;
        stroke-linecap: round;
    }

    &:hover {
        background-color: var(--pa-panel-2);
        color: var(--pa-text);
    }
}

.modal-body {
    display: flex;
    flex-direction: row;
    // Tall panels scroll instead of running off the screen
    max-height: calc(100vh - 140px);
    overflow-y: auto;
    color: var(--pa-text);
    color-scheme: var(--pa-color-scheme);
}

* {
    box-sizing: border-box;
}

#categories {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 9.5em;
    padding: 8px;
    border-right: solid 1px var(--pa-border);
    background-color: var(--pa-panel);
}

.category-group {
    margin: 10px 8px 4px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: var(--pa-muted);

    &:first-child {
        margin-top: 4px;
    }
}

.category {
    padding: 7px 10px;
    border-radius: 6px;
    color: var(--pa-text);
    cursor: pointer;
    white-space: nowrap;

    &:hover {
        background-color: var(--pa-panel-2);
    }

    &:focus-visible {
        outline: solid 2px var(--pa-accent);
        outline-offset: -2px;
    }
}

.selected,
.selected:hover {
    background-color: var(--pa-selected);
    color: var(--pa-primary);
    font-weight: 600;
}

:deep() {
    @layer base-modals {
        .panel {
            background-color: var(--pa-panel);
            color: var(--pa-text);
            padding: 1em;
            display: grid;
            grid-template-columns: [setting] 1fr [value] 1fr [end];
            /* align-items: center; */
            align-content: start;
            min-height: 10em;

            button {
                padding: 6px 12px;
                border: 1px solid var(--pa-border);
                border-radius: 6px;
                background-color: var(--pa-panel-2);
                color: var(--pa-text);
                cursor: pointer;

                &:hover:not(:disabled) {
                    border-color: var(--pa-primary);
                }
            }

            input[type="number"],
            input[type="text"] {
                width: 100%;
            }

            input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"]),
            select,
            textarea {
                padding: 4px 6px;
                border: 1px solid var(--pa-border);
                border-radius: 6px;
                background-color: var(--pa-panel-2);
                color: var(--pa-text);
            }

            input[type="checkbox"],
            input[type="radio"],
            input[type="range"] {
                accent-color: var(--pa-primary);
            }
        }

        .row {
            display: contents;

            &:first-of-type > * {
                margin-top: 0.5em;
            }

            &:last-of-type > * {
                margin-bottom: 0.5em;
            }

            &:hover > * {
                cursor: pointer;
                text-shadow: 0px 0px 1px currentColor;
            }
        }

        .row > *,
        .panel > *:not(.row) {
            display: flex;
            /* justify-content: center; */
            align-items: center;
            margin: 0.4em 0;
        }

        .smallrow > * {
            padding: 0.2em;
        }

        .header {
            line-height: 0.1em;
            margin: 20px 0 15px;
            font-style: normal;
            font-weight: 700;
            color: var(--pa-muted);
            overflow: hidden;
            padding: 0.5em;

            &:after {
                position: relative;
                width: 100%;
                border-bottom: 1px solid var(--pa-border);
                content: "";
                margin-right: -100%;
                margin-left: 10px;
                display: inline-block;
            }
        }

        .danger {
            color: #ff7052;

            &:hover {
                text-shadow: 0px 0px 1px #ff7052;
                cursor: pointer;
            }
        }

        .spanrow {
            grid-column: 1 / end;
            justify-self: normal;
            font-weight: bold;
        }

        input[type="checkbox"] {
            width: 16px;
            height: 23px;
            margin: 0;
            white-space: nowrap;
            display: inline-block;
        }

        .color-picker {
            margin: 0.5em 0 !important;
        }
    }
}
</style>
