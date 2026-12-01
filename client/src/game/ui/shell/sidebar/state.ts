// The right sidebar: one panel with tabs instead of separate floating windows.
// Which tab is open follows what you're doing (see RightSidebar.vue), but you can always pick one.

import { reactive, watch } from "vue";

export type SidebarTab = "tool" | "character" | "layers" | "rooms" | "markers" | "quick";

const COLLAPSED_KEY = "pa-sidebar-collapsed";

function readCollapsed(): boolean {
    try {
        const stored = localStorage.getItem(COLLAPSED_KEY);
        // Small screens start with the sidebar folded away, to leave room for the map
        if (stored === null) return window.innerWidth < 1100;
        return stored === "1";
    } catch {
        return false;
    }
}

export const sidebarState = reactive({
    tab: "layers" as SidebarTab,
    collapsed: readCollapsed(),
});

watch(
    () => sidebarState.collapsed,
    (collapsed) => {
        try {
            localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
        } catch {
            // storage unavailable
        }
    },
);

export function openSidebarTab(tab: SidebarTab): void {
    sidebarState.tab = tab;
    sidebarState.collapsed = false;
}
