<script setup lang="ts">
// Guided level-up: first a preview of exactly what the next level brings, then a short checklist of only the
// things that need a decision (health, subclass, ability score improvement, new spells and other picks).
import type { CharacterClass, CompendiumId, Subclass } from "@planarally/system-dnd-5e-srd";
import { computed, ref } from "vue";

import { api, openedCharacterSheet } from "../context";

import {
    isPending,
    setOpenedChoice,
    setOpenedClassLevel,
    setOpenedHitPointBonus,
    setOpenedSubclass,
    type SheetChoice,
    type SheetStats,
} from "./data";
import { firstSentence } from "./guide";
import { signed, spellLevelName, type Character } from "./sheet";

export interface LevelSession {
    classId: CompendiumId<"class">;
    from: number;
    to: number;
    // To undo the level up
    hitPointBonusBefore: number;
    gained: number;
}

const props = defineProps<{ modelValue: Character; stats: SheetStats | undefined; session: LevelSession | null }>();
const emit = defineEmits<{
    (e: "update:session", session: LevelSession | null): void;
    (e: "done" | "cancel"): void;
    (e: "guide", step: number): void;
}>();

const character = props.modelValue;
const SYSTEM = "dnd-5e";

const cls = computed(() => {
    const classes = props.stats?.classes ?? [];
    return (props.session ? classes.find((c) => c.id === props.session?.classId) : undefined) ?? classes[0];
});
const classData = computed(() =>
    api.compendium.getEntries<CharacterClass>(SYSTEM, "class").find((c) => c.id === cls.value?.id)?.schema.data,
);
const subclassEntries = computed(() => api.compendium.getEntries<Subclass>(SYSTEM, "subclass"));

const fromLevel = computed(() => props.session?.from ?? cls.value?.level ?? 0);
const toLevel = computed(() => props.session?.to ?? fromLevel.value + 1);
const totalTo = computed(() => (props.stats?.level ?? 0) + (props.session ? 0 : 1));

const conMod = computed(() => {
    const con = props.stats?.abilities.find((a) => a.id === "constitution")?.modifier;
    return con?.kind === "number" ? con.value : 0;
});
const hitDie = computed(() => classData.value?.hitDie ?? 8);
const average = computed(() => hitDie.value / 2 + 1);

function proficiencyAt(level: number): number {
    return Math.ceil(level / 4) + 1;
}

// WHAT CHANGES (from the class tables, so it can be shown before anything is saved)

const preview = computed(() => {
    const data = classData.value;
    const to = toLevel.value;
    const from = fromLevel.value;
    if (data === undefined) return undefined;
    const subclassId = cls.value?.subclass.id;
    const subclassLevels = subclassEntries.value.find((s) => s.id === subclassId)?.schema.data?.levels ?? [];
    const features = [
        ...(data.levels.find((l) => l.level === to)?.features ?? []),
        ...(subclassLevels.find((l) => l.level === to)?.features ?? []),
    ];
    const casting = data.spellcasting;
    const rows: { label: string; from: string; to: string }[] = [];
    const total = props.stats?.level ?? 0;
    const profFrom = proficiencyAt(total - (props.session ? 1 : 0));
    const profTo = proficiencyAt(totalTo.value);
    rows.push({ label: "Proficiency bonus", from: signed(profFrom), to: signed(profTo) });
    if (casting) {
        const at = (table: number[] | undefined, level: number) => table?.[level - 1] ?? 0;
        const pairs: [string, number[] | undefined][] = [
            ["Cantrips", casting.cantripsKnown],
            [casting.preparation === "spellbook" ? "Spellbook" : "Spells known", casting.preparation === "prepared" ? undefined : casting.spellsKnown],
            ["Prepared spells", casting.preparedSpells],
        ];
        for (const [label, table] of pairs) {
            if (table === undefined) continue;
            rows.push({ label, from: String(at(table, from)), to: String(at(table, to)) });
        }
        const slotsFrom = casting.slots?.[from - 1] ?? [];
        const slotsTo = casting.slots?.[to - 1] ?? [];
        slotsTo.forEach((count, index) => {
            const before = slotsFrom[index] ?? 0;
            if (count > 0 || before > 0) {
                rows.push({ label: `${spellLevelName(index + 1)}-level slots`, from: String(before), to: String(count) });
            }
        });
    }
    return {
        features: features.map((f) => ({ name: f.name, summary: firstSentence(f.description, 160) })),
        rows,
        subclass: data.subclassLevel === to ? data.subclassTitle : undefined,
        asi: data.levels.find((l) => l.level === to)?.grants?.abilityIncreases !== undefined,
    };
});

// APPLYING

const hpMode = ref<"average" | "roll">("average");
const busy = ref(false);

async function levelUp(): Promise<void> {
    const current = cls.value;
    const stats = props.stats;
    if (current === undefined || stats === undefined || busy.value) return;
    busy.value = true;
    const before = stats.hitPointBonus;
    let gained = average.value + conMod.value;
    if (hpMode.value === "roll") {
        const shape = openedCharacterSheet.value;
        try {
            const outcome = await api.dice.roll(`1d${hitDie.value}`, {
                label: `Level ${toLevel.value} health roll`,
                ...(shape === null ? {} : { shape }),
            });
            setOpenedHitPointBonus(before + (outcome.total - average.value));
            gained = outcome.total + conMod.value;
        } catch {
            // The host already showed what went wrong; fall back to the average
        }
    }
    setOpenedClassLevel(current.id, toLevel.value);
    character.hp.current += Math.max(1, gained);
    emit("update:session", { classId: current.id, from: fromLevel.value, to: toLevel.value, hitPointBonusBefore: before, gained });
    busy.value = false;
}

function undo(): void {
    const session = props.session;
    if (session === null) return;
    // A subclass picked at this level goes too
    if (cls.value?.subclassLevel === session.to) setOpenedSubclass(session.classId, "");
    setOpenedClassLevel(session.classId, session.from);
    setOpenedHitPointBonus(session.hitPointBonusBefore);
    character.hp.current = Math.max(0, character.hp.current - Math.max(1, session.gained));
    emit("update:session", null);
    emit("cancel");
}

// CHECKLIST (after levelling up)

const subclassOptions = computed(() =>
    (cls.value?.subclasses ?? []).map((option) => {
        const body = subclassEntries.value.find((s) => s.id === option.id)?.body ?? "";
        return { ...option, desc: firstSentence(body.replace(/^\*([^*]+)\*\s*/, "$1. "), 160), on: cls.value?.subclass.id === option.id };
    }),
);

const levelChoices = computed(() =>
    (props.stats?.choices ?? []).filter(
        (choice) => (choice.source.kind === "class" || choice.source.kind === "subclass") && isPending(choice),
    ),
);
// The improvement of this level stays listed once picked, so the player sees the result
const asiChoices = computed(() =>
    (props.stats?.choices ?? []).filter(
        (choice) =>
            choice.kind === "ability" &&
            choice.source.kind === "class" &&
            (isPending(choice) || (props.session !== null && choice.id === `asi-${props.session.to}`)),
    ),
);
const otherLevelChoices = computed(() => levelChoices.value.filter((choice) => choice.kind !== "ability" && choice.kind !== "spell"));

// An Ability Score Improvement: +2 to one ability or +1 to two, as two picks where one ability can be picked twice
const asiPicks = ref<Record<string, [string, string]>>({});

function asiValue(choice: SheetChoice, slot: 0 | 1): string {
    const key = `${choice.source.id}-${choice.id}`;
    return asiPicks.value[key]?.[slot] ?? choice.picked[slot]?.id ?? "";
}

function setAsi(choice: SheetChoice, slot: 0 | 1, value: string): void {
    const key = `${choice.source.id}-${choice.id}`;
    const current: [string, string] = asiPicks.value[key] ?? [choice.picked[0]?.id ?? "", choice.picked[1]?.id ?? ""];
    current[slot] = value;
    asiPicks.value = { ...asiPicks.value, [key]: current };
    if (current[0] && current[1]) setOpenedChoice(choice, current);
}

function abilityScore(id: string): number {
    const ability = props.stats?.abilities.find((a) => a.id === id);
    return ability === undefined ? 0 : ability.score + ability.increase;
}

const spellTodo = computed(() =>
    (props.stats?.spellcasting ?? []).flatMap((caster) =>
        (["cantrips", "known", "prepared"] as const).flatMap((list) => {
            const limit = caster.limits[list];
            const picked = caster.spells[list].length;
            if (limit === undefined || picked >= limit) return [];
            const more = limit - picked;
            const plural = more === 1 ? "" : "s";
            const label =
                list === "cantrips"
                    ? `cantrip${plural}`
                    : list === "known"
                      ? caster.preparation === "spellbook"
                          ? `spellbook spell${plural}`
                          : `known spell${plural}`
                      : `prepared spell${plural}`;
            return [`${more} more ${label} (${picked} of ${limit})`];
        }),
    ),
);

const tasksLeft = computed(
    () =>
        (cls.value?.subclassPending ? 1 : 0) +
        asiChoices.value.filter(isPending).length +
        otherLevelChoices.value.length +
        (spellTodo.value.length > 0 ? 1 : 0),
);

function finish(): void {
    emit("update:session", null);
    emit("done");
}
</script>

<template>
    <div class="levelup">
        <div v-if="stats === undefined || cls === undefined" class="loading">Loading character…</div>
        <template v-else>
            <header class="head">
                <div class="badge">{{ toLevel }}</div>
                <div>
                    <h1 v-if="session === null">Ready for level {{ toLevel }}?</h1>
                    <h1 v-else>{{ character.name || "Your character" }} reached level {{ toLevel }}!</h1>
                    <p class="lead">
                        {{ cls.name }} {{ fromLevel }} → {{ toLevel }}.
                        {{ session === null ? "Here's everything that changes. Nothing is saved until you press Level up." : "Only the things that need a decision are listed below." }}
                    </p>
                </div>
            </header>

            <div class="body">
                <!-- PREVIEW -->
                <template v-if="session === null && preview">
                    <div class="cols">
                        <div class="main">
                            <section class="card pink">
                                <h2>More health</h2>
                                <p>
                                    Take the average <b>{{ average }} + {{ conMod }} (Constitution) = +{{ average + conMod }}</b>,
                                    or roll a d{{ hitDie }} + {{ conMod }}.
                                </p>
                                <div class="radios">
                                    <label><input v-model="hpMode" type="radio" value="average" /> Take {{ average + conMod }} (safe)</label>
                                    <label><input v-model="hpMode" type="radio" value="roll" /> Roll 1d{{ hitDie }} + {{ conMod }} (gamble)</label>
                                </div>
                                <p class="hint">Health {{ stats.hitPointMax ?? "?" }} → {{ hpMode === "average" ? (stats.hitPointMax ?? 0) + average + conMod : "rolled" }}</p>
                            </section>
                            <section v-if="preview.subclass" class="card lilac">
                                <h2>Choose your {{ preview.subclass.toLowerCase() }}</h2>
                                <p>At this level you pick a specialty for the rest of the game. You'll choose it on the next screen.</p>
                            </section>
                            <section v-if="preview.asi" class="card yellow">
                                <h2>Ability Score Improvement</h2>
                                <p>+2 to one ability, or +1 to two. You'll choose on the next screen.</p>
                            </section>
                            <section v-if="preview.features.length > 0" class="card">
                                <h2>New features</h2>
                                <p v-for="feature in preview.features" :key="feature.name"><b>{{ feature.name }}</b> — {{ feature.summary }}</p>
                            </section>
                        </div>
                        <aside class="summary">
                            <h2>What changes</h2>
                            <div class="row"><span>Level</span><b>{{ fromLevel }} → {{ toLevel }}</b></div>
                            <div v-for="row in preview.rows" :key="row.label" class="row">
                                <span>{{ row.label }}</span>
                                <b>{{ row.from === row.to ? `${row.to} (same)` : `${row.from} → ${row.to}` }}</b>
                            </div>
                        </aside>
                    </div>
                </template>

                <!-- CHECKLIST -->
                <template v-else-if="session !== null">
                    <section class="card pink">
                        <div class="task-head"><h2>More health</h2><span class="ok">Done ✓</span></div>
                        <p>You gained <b>{{ Math.max(1, session.gained) }}</b> health. Maximum is now <b>{{ stats.hitPointMax ?? "?" }}</b>.</p>
                    </section>

                    <section v-if="cls.subclassPending || (session.to === cls.subclassLevel && cls.subclass.id)" class="card lilac">
                        <div class="task-head">
                            <h2>Choose your {{ cls.subclassTitle.toLowerCase() }}</h2>
                            <span :class="cls.subclassPending ? 'todo' : 'ok'">{{ cls.subclassPending ? "To do" : "Done ✓" }}</span>
                        </div>
                        <div class="cards">
                            <button
                                v-for="option in subclassOptions"
                                :key="option.id"
                                type="button"
                                class="option"
                                :class="{ on: option.on }"
                                :aria-pressed="option.on"
                                @click="setOpenedSubclass(cls.id, option.id)"
                            >
                                <span class="option-title">{{ option.name }}</span>
                                <span class="option-desc">{{ option.desc }}</span>
                            </button>
                        </div>
                        <p v-if="subclassOptions.length <= 1" class="hint">Other choices come from books your DM can add.</p>
                    </section>

                    <section v-for="choice in asiChoices" :key="`${choice.source.id}-${choice.id}`" class="card yellow">
                        <div class="task-head">
                            <h2>Ability Score Improvement</h2>
                            <span :class="isPending(choice) ? 'todo' : 'ok'">{{ isPending(choice) ? "To do" : "Done ✓" }}</span>
                        </div>
                        <p>Pick twice: the same ability for +2, or two abilities for +1 each. Scores can't go above 20.</p>
                        <div class="asi">
                            <label v-for="slot in [0, 1] as const" :key="slot">
                                +1 to
                                <select :value="asiValue(choice, slot)" @change="setAsi(choice, slot, ($event.target as HTMLSelectElement).value)">
                                    <option value="" disabled>Choose…</option>
                                    <option v-for="option in choice.options" :key="option.id" :value="option.id" :disabled="abilityScore(option.id) >= 20">
                                        {{ option.name }} ({{ abilityScore(option.id) }})
                                    </option>
                                </select>
                            </label>
                        </div>
                    </section>

                    <section v-if="otherLevelChoices.length > 0" class="card">
                        <div class="task-head"><h2>New picks</h2><span class="todo">{{ otherLevelChoices.length }} to do</span></div>
                        <p>{{ otherLevelChoices.map((c) => `${c.name ?? c.kind} (${c.picked.length} of ${c.count})`).join(" · ") }}</p>
                        <button type="button" class="btn" @click="emit('guide', 4)">Choose them</button>
                    </section>

                    <section class="card lilac">
                        <div class="task-head">
                            <h2>Spells</h2>
                            <span :class="spellTodo.length > 0 ? 'todo' : 'ok'">{{ spellTodo.length > 0 ? "To do" : stats.spellcasting.length > 0 ? "Done ✓" : "No spells" }}</span>
                        </div>
                        <p v-if="spellTodo.length > 0">You can now pick {{ spellTodo.join(", ") }}.</p>
                        <p v-else-if="stats.spellcasting.length > 0">Your spell lists are full.</p>
                        <p v-else>Your class doesn't cast spells.</p>
                        <button v-if="spellTodo.length > 0" type="button" class="btn" @click="emit('guide', 5)">Choose spells</button>
                    </section>
                </template>
            </div>

            <footer class="foot">
                <template v-if="session === null">
                    <button type="button" class="btn" @click="emit('cancel')">Cancel</button>
                    <button type="button" class="btn dark" :disabled="busy" @click="levelUp">Level up to {{ toLevel }} →</button>
                </template>
                <template v-else>
                    <button type="button" class="btn" @click="undo">Undo level up</button>
                    <span class="hint">{{ tasksLeft === 0 ? "All done!" : `${tasksLeft} left` }}</span>
                    <button type="button" class="btn dark" :disabled="tasksLeft > 0" @click="finish">
                        {{ tasksLeft === 0 ? "Finish level up ✓" : `Finish level up (${tasksLeft} left)` }}
                    </button>
                </template>
            </footer>
        </template>
    </div>
</template>

<style scoped>
.levelup {
    --ink: #2b2733;
    --muted: #5b5566;
    background: #fdfbf6;
    color: var(--ink);
    font-family: Nunito, "Segoe UI", system-ui, sans-serif;
    display: flex;
    flex-direction: column;
    min-height: 0;
}

.loading {
    padding: 40px;
    text-align: center;
    color: var(--muted);
}

h1,
h2,
.badge,
.option-title {
    font-family: Fredoka, Nunito, "Segoe UI", system-ui, sans-serif;
    font-weight: 600;
    margin: 0;
}

h1 {
    font-size: 28px;
}

h2 {
    font-size: 19px;
}

p {
    margin: 4px 0;
    font-size: 15px;
    line-height: 1.45;
}

.lead {
    color: var(--muted);
}

.hint {
    font-size: 13px;
    color: var(--muted);
}

.head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 16px 22px 0;
}

.badge {
    width: 58px;
    height: 58px;
    flex: none;
    border-radius: 50%;
    background: #ffe8a3;
    border: 3px solid var(--ink);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 26px;
}

.body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 14px 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.cols {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    align-items: flex-start;
}

.main {
    flex: 1 1 420px;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.summary {
    flex: 0 1 280px;
    background: #fff4c2;
    border: 2px solid var(--ink);
    border-radius: 14px;
    padding: 12px 16px;
}

.row {
    display: flex;
    justify-content: space-between;
    gap: 10px;
    font-size: 15px;
    padding: 3px 0;
}

.card {
    background: #fff;
    border: 2px solid var(--ink);
    border-radius: 14px;
    padding: 12px 16px;
}

.card.pink {
    background: #fde3e7;
}

.card.lilac {
    background: #efe8fd;
}

.card.yellow {
    background: #fff4c2;
}

.task-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 10px;
}

.ok {
    color: #2f7a46;
    font-weight: 800;
}

.todo {
    color: #4a3f8f;
    font-weight: 800;
}

.radios {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    margin: 6px 0;
    font-size: 15px;
}

.cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 8px;
    margin-top: 8px;
}

.option {
    font: inherit;
    text-align: left;
    color: var(--ink);
    background: #fff;
    border: 2px solid var(--ink);
    border-radius: 12px;
    padding: 10px 12px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.option.on {
    border: 3px solid #4a3f8f;
    padding: 9px 11px;
    background: #f7f3ff;
}

.option-title {
    font-size: 17px;
}

.option-desc {
    font-size: 14px;
    line-height: 1.35;
}

.asi {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    margin-top: 6px;
}

select {
    font: inherit;
    font-weight: 700;
    border: 2px solid var(--ink);
    border-radius: 10px;
    padding: 5px 8px;
    min-height: 38px;
    background: #fff;
    color: var(--ink);
}

.btn {
    font: inherit;
    font-weight: 800;
    font-size: 15px;
    border: 2px solid var(--ink);
    border-radius: 12px;
    padding: 8px 16px;
    min-height: 42px;
    background: #fff;
    color: var(--ink);
    cursor: pointer;
    margin-top: 6px;
}

.btn:disabled {
    background: #c9c3d0;
    border-color: #c9c3d0;
    color: #fff;
    cursor: not-allowed;
}

.btn.dark:not(:disabled) {
    background: var(--ink);
    color: #fff;
}

.foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 22px 16px;
    border-top: 2px solid #eee8f2;
}
</style>
