<script setup lang="ts">
import { useI18n } from "vue-i18n";

import ColourPicker from "../../../../core/components/ColourPicker.vue";
import LanguageSelect from "../../../../core/components/LanguageSelect.vue";
import { activeThemeId, setTheme, THEMES } from "../../../../core/theme";
import { GridModeLabelFormat } from "../../../systems/settings/players/models";

import OverrideReset from "./OverrideReset.vue";
import { useClientSettings } from "./useClientSettings";

const { t } = useI18n();

const defaultClosedDoorColour = useClientSettings("defaultClosedDoorColour");
const defaultOpenDoorColour = useClientSettings("defaultOpenDoorColour");
const defaultWallColour = useClientSettings("defaultWallColour");
const defaultWindowColour = useClientSettings("defaultWindowColour");
const fowColour = useClientSettings("fowColour");
const gridColour = useClientSettings("gridColour");
const gridModeLabelFormat = useClientSettings("gridModeLabelFormat");
const rulerColour = useClientSettings("rulerColour");
const showTokenDirections = useClientSettings("showTokenDirections");
const useToolIcons = useClientSettings("useToolIcons");
</script>

<template>
    <div class="panel restore-panel">
        <div class="row">
            <label for="languageSelect">{{ t("locale.select") }}</label>
            <div>
                <div><LanguageSelect id="languageSelect" /></div>
            </div>
        </div>
        <div class="spanrow header">{{ t("game.ui.settings.client.AppearanceSettings.theme") }}</div>
        <div class="spanrow theme-hint">{{ t("game.ui.settings.client.AppearanceSettings.theme_hint") }}</div>
        <div class="spanrow theme-grid" role="radiogroup">
            <button
                v-for="theme of THEMES"
                :key="theme.id"
                type="button"
                role="radio"
                class="theme-card"
                :class="{ 'theme-card-active': activeThemeId === theme.id }"
                :aria-checked="activeThemeId === theme.id"
                :title="theme.description"
                @click="setTheme(theme.id)"
            >
                <span class="theme-preview" :style="{ backgroundColor: theme.colours.bg }">
                    <span
                        class="theme-preview-panel"
                        :style="{ backgroundColor: theme.colours.panel, borderColor: theme.colours.border }"
                    >
                        <span class="theme-preview-bar" :style="{ backgroundColor: theme.colours.primary }"></span>
                        <span class="theme-preview-line" :style="{ backgroundColor: theme.colours.muted }"></span>
                        <span class="theme-preview-dot" :style="{ backgroundColor: theme.colours.accent }"></span>
                    </span>
                </span>
                <span class="theme-name">{{ theme.name }}</span>
            </button>
        </div>
        <div class="spanrow header">{{ t("game.ui.settings.client.AppearanceSettings.toolbars") }}</div>
        <div class="row">
            <label for="useToolIcons">{{ t("game.ui.settings.client.AppearanceSettings.use_tool_icons") }}</label>
            <div><input id="useToolIcons" v-model="useToolIcons" type="checkbox" /></div>
            <OverrideReset setting="useToolIcons" />
        </div>
        <div class="spanrow header">{{ t("common.tokens") }}</div>
        <div class="row">
            <label for="showTokenDirections">
                {{ t("game.ui.settings.client.AppearanceSettings.show_token_directions") }}
            </label>
            <div><input id="showTokenDirections" v-model="showTokenDirections" type="checkbox" /></div>
            <OverrideReset setting="showTokenDirections" />
        </div>
        <div class="spanrow header">{{ t("common.grid") }}</div>
        <div class="row">
            <label for="gridColour">{{ t("common.colour") }}</label>
            <div>
                <ColourPicker id="gridColour" v-model:colour="gridColour" />
            </div>
            <OverrideReset setting="gridColour" />
        </div>
        <div class="spanrow header">{{ t("tool.Ruler") }}</div>
        <div class="row">
            <label for="rulerColour">{{ t("common.colour") }}</label>
            <div>
                <ColourPicker id="rulerColour" v-model:colour="rulerColour" />
            </div>
            <OverrideReset setting="rulerColour" />
        </div>
        <div class="row">
            <label for="gridModeLabelFormat">
                {{ t("game.ui.settings.client.AppearanceSettings.grid_mode_label_format") }}
            </label>
            <div>
                <select v-model="gridModeLabelFormat">
                    <option
                        v-for="option in Object.keys(GridModeLabelFormat).length / 2"
                        :key="option"
                        :value="option - 1"
                        :label="t('game.ui.settings.client.AppearanceSettings.grid_mode_label_format_' + (option - 1))"
                        :selected="option - 1 === gridModeLabelFormat"
                    ></option>
                </select>
            </div>
            <OverrideReset setting="gridModeLabelFormat" />
        </div>
        <div class="spanrow header">{{ t("game.ui.settings.client.AppearanceSettings.fog") }}</div>
        <div class="row">
            <label for="fowColour">{{ t("common.colour") }}</label>
            <div>
                <ColourPicker id="fowColour" v-model:colour="fowColour" :disable-alpha="true" />
            </div>
            <OverrideReset setting="fowColour" />
        </div>
        <div class="spanrow header">{{ t("tool.Draw") }}</div>
        <div class="row">
            <label for="defaultWallColour">{{ t("game.ui.settings.client.AppearanceSettings.wall") }}</label>
            <div>
                <ColourPicker id="defaultWallColour" v-model:colour="defaultWallColour" :disable-alpha="true" />
            </div>
            <OverrideReset setting="defaultWallColour" />
        </div>
        <div class="row">
            <label for="defaultWindowColour">{{ t("game.ui.settings.client.AppearanceSettings.window") }}</label>
            <div>
                <ColourPicker id="defaultWindowColour" v-model:colour="defaultWindowColour" :disable-alpha="true" />
            </div>
            <OverrideReset setting="defaultWindowColour" />
        </div>
        <div class="row">
            <label for="defaultClosedDoorColour">
                {{ t("game.ui.settings.client.AppearanceSettings.closed_door") }}
            </label>
            <div>
                <ColourPicker
                    id="defaultClosedDoorColour"
                    v-model:colour="defaultClosedDoorColour"
                    :disable-alpha="true"
                />
            </div>
            <OverrideReset setting="defaultClosedDoorColour" />
        </div>
        <div class="row">
            <label for="defaultOpenDoorColour">{{ t("game.ui.settings.client.AppearanceSettings.open_door") }}</label>
            <div>
                <ColourPicker id="defaultOpenDoorColour" v-model:colour="defaultOpenDoorColour" :disable-alpha="true" />
            </div>
            <OverrideReset setting="defaultOpenDoorColour" />
        </div>
    </div>
</template>

<style scoped lang="scss">
/* Force higher specificity without !important abuse */
.panel.restore-panel {
    min-width: 20vw;
    column-gap: 15px;
    grid-template-columns: [setting] 1fr [value] auto [restore] 30px [sync] 30px [end];
}

label {
    grid-column-start: setting;
}

.overwritten,
.restore-panel .row.overwritten * {
    color: var(--pa-accent-text);
    font-weight: bold;
}

.theme-hint {
    font-size: 0.9em;
    opacity: 0.8;
}

.theme-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
    gap: 0.6rem;
    margin-bottom: 0.5rem;
}

.theme-card {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.4rem;
    border: solid 2px transparent;
    border-radius: 10px;
    background: none;
    color: inherit;
    font: inherit;
    font-size: 0.85em;
    text-align: left;
    cursor: pointer;

    &:hover {
        border-color: var(--pa-border, #ccc);
    }

    &.theme-card-active {
        border-color: var(--pa-primary);
    }
}

.theme-preview {
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    height: 3.6rem;
    padding: 0.4rem;
    border-radius: 6px;
    box-sizing: border-box;
}

.theme-preview-panel {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    width: 65%;
    padding: 0.3rem;
    border: solid 1px;
    border-radius: 4px;
    box-sizing: border-box;
}

.theme-preview-bar {
    height: 0.45rem;
    border-radius: 3px;
}

.theme-preview-line {
    height: 0.25rem;
    width: 70%;
    border-radius: 2px;
    opacity: 0.7;
}

.theme-preview-dot {
    width: 0.45rem;
    height: 0.45rem;
    border-radius: 50%;
}

.theme-name {
    font-weight: 600;
}

.panel input[type="number"] {
    width: 50px;
}
</style>
