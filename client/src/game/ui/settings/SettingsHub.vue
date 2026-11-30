<script setup lang="ts">
// One settings window for everyone. "My display" is personal (saved for this
// player); the other groups are the DM's room-wide settings. These reuse the
// existing settings panels, just organised under plain-English names.
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";

import PanelModal from "../../../core/components/modals/PanelModal.vue";
import { gameState } from "../../systems/game/state";
import type { ModalIndex } from "../../systems/modals/types";
import { uiSystem } from "../../systems/ui";
import { uiState } from "../../systems/ui/state";

import AppearanceSettings from "./client/AppearanceSettings.vue";
import BehaviourSettings from "./client/BehaviourSettings.vue";
import { ClientSettingCategory } from "./client/categories";
import DisplaySettings from "./client/DisplaySettings.vue";
import InitiativeSettings from "./client/InitiativeSettings.vue";
import PerformanceSettings from "./client/PerformanceSettings.vue";
import AdminSettings from "./dm/AdminSettings.vue";
import { DmSettingCategory } from "./dm/categories";
import FeatureSettings from "./dm/FeatureSettings.vue";
import FloorSettings from "./location/FloorSettings.vue";
import GridSettings from "./location/GridSettings.vue";
import VariaSettings from "./location/VariaSettings.vue";
import VisionSettings from "./location/VisionSettings.vue";
import ModSettings from "./ModSettings.vue";

const emit = defineEmits<(e: "close" | "focus") => void>();
defineProps<{ modalIndex: ModalIndex }>();

const { t } = useI18n();

const visible = computed({
    get: () => uiState.reactive.showClientSettings || uiState.reactive.showDmSettings,
    set(value: boolean) {
        if (value) {
            uiSystem.showClientSettings(true);
        } else {
            uiSystem.showClientSettings(false);
            uiSystem.showDmSettings(false);
        }
    },
});

// Bring the window to the front when it opens, so Escape closes it straight away
watch(visible, (open) => {
    if (open) emit("focus");
});

function close(): void {
    visible.value = false;
    emit("close");
}
defineExpose({ close });

const isDm = computed(() => gameState.isDmOrFake.value);

const g = (key: string): string => t(`game.ui.settings.SettingsHub.${key}`);

// Computed so labels follow the language setting
const tabs = computed(() => {
    const room = [
        {
            id: DmSettingCategory.Admin,
            group: g("group_room"),
            label: g("players"),
            component: AdminSettings,
            props: { global: true },
        },
        {
            id: DmSettingCategory.Features,
            group: g("group_room"),
            label: g("features"),
            component: FeatureSettings,
            props: { global: true },
        },
        {
            id: DmSettingCategory.Grid,
            group: g("group_map"),
            label: g("grid"),
            component: GridSettings,
            props: { global: true },
        },
        {
            id: DmSettingCategory.Floor,
            group: g("group_map"),
            label: g("floors"),
            component: FloorSettings,
            props: { global: true },
        },
        {
            id: DmSettingCategory.Vision,
            group: g("group_vision"),
            label: g("vision"),
            component: VisionSettings,
            props: { global: true },
        },
        {
            id: DmSettingCategory.Varia,
            group: g("group_rules"),
            label: g("varia"),
            component: VariaSettings,
            props: { global: true },
        },
        {
            id: DmSettingCategory.Mods,
            group: g("group_rules"),
            label: g("mods"),
            component: ModSettings,
            props: { global: true },
        },
    ];
    const mine = [
        {
            id: ClientSettingCategory.Appearance,
            group: g("group_mine"),
            label: g("appearance"),
            component: AppearanceSettings,
        },
        {
            id: ClientSettingCategory.Display,
            group: g("group_mine"),
            label: g("display"),
            component: DisplaySettings,
        },
        {
            id: ClientSettingCategory.Behaviour,
            group: g("group_mine"),
            label: g("behaviour"),
            component: BehaviourSettings,
        },
        {
            id: ClientSettingCategory.Initiative,
            group: g("group_mine"),
            label: g("initiative"),
            component: InitiativeSettings,
        },
        {
            id: ClientSettingCategory.Performance,
            group: g("group_mine"),
            label: g("performance"),
            component: PerformanceSettings,
        },
    ];
    return isDm.value ? [...room, ...mine] : mine;
});

// Opening "DM settings" lands on the room settings, "my settings" on My display
watch(
    () => uiState.reactive.showDmSettings,
    (show) => {
        if (show && !isRoomTab(uiState.raw.clientSettingsTab))
            uiState.mutableReactive.clientSettingsTab = DmSettingCategory.Admin;
    },
);

function isRoomTab(id: string): boolean {
    return (Object.values(DmSettingCategory) as string[]).includes(id);
}

// A player can't land on a DM-only tab (e.g. after leaving "View as player")
watch(
    () => tabs.value,
    (list) => {
        if (!list.some((tab) => tab.id === uiState.raw.clientSettingsTab)) {
            uiState.mutableReactive.clientSettingsTab = ClientSettingCategory.Appearance;
        }
    },
    { immediate: true },
);
</script>

<template>
    <PanelModal
        v-model:visible="visible"
        v-model:selection="uiState.reactive.clientSettingsTab"
        :tabs="tabs"
        @focus="emit('focus')"
        @close="close"
    >
        <template #title>{{ g("title") }}</template>
    </PanelModal>
</template>
