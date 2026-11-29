<script setup lang="ts">
// Step-by-step character creation for beginners: one decision per screen, plain-English help, and the rules'
// limits spelled out ("2 of 3 cantrips"). It edits the same character as the sheets through the SRD character
// service, so a player can stop at any time and carry on later, or finish in the Advanced view.
import type { Background, CharacterClass, CompendiumId, Race, SpellList } from "@planarally/system-dnd-5e-srd";
import { computed, reactive, ref, watch } from "vue";

import { api } from "../context";

import {
    addOpenedStartingEquipment,
    isPending,
    setOpenedAbilityScore,
    setOpenedBackground,
    setOpenedChoice,
    setOpenedClassLevel,
    setOpenedRace,
    setOpenedSkillProficiency,
    setOpenedSpells,
    setOpenedSubrace,
    updateOpenedItem,
    type SheetChoice,
    type SheetStats,
} from "./data";
import {
    ABILITY_HINTS,
    ABILITY_ORDER,
    CLASS_GUIDE,
    firstSentence,
    KIND_TITLES,
    SPECIES_GUIDE,
    spellSummary,
    STANDARD_ARRAY,
} from "./guide";
import { signed, type Character } from "./sheet";

const props = defineProps<{ modelValue: Character; stats: SheetStats | undefined; startStep?: number }>();
const emit = defineEmits<(e: "done" | "advanced") => void>();

const character = props.modelValue;
const SYSTEM = "dnd-5e";

const STEPS = ["Species", "Class", "Background", "Abilities", "Skills", "Spells", "Equipment"] as const;
const step = ref(Math.min(props.startStep ?? 0, STEPS.length - 1));

const isDm = computed(() => api.systemsState.game.reactive.isDm);
// DM only: lift the spell limits, e.g. for a homebrew feature that grants extra spells
const override = ref(false);

// COMPENDIUM DATA

const raceData = computed(() => new Map(api.compendium.getEntries<Race>(SYSTEM, "race").map((r) => [r.id, r.schema.data])));
const classData = computed(
    () => new Map(api.compendium.getEntries<CharacterClass>(SYSTEM, "class").map((c) => [c.id, c.schema.data])),
);
const backgroundData = computed(
    () => new Map(api.compendium.getEntries<Background>(SYSTEM, "background").map((b) => [b.id, b.schema.data])),
);
const subraceBodies = computed(
    () => new Map(api.compendium.getEntries(SYSTEM, "subrace").map((s) => [s.id, s.body ?? ""])),
);

function titleCase(id: string): string {
    return id.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

// 1 · SPECIES

const species = computed(() =>
    (props.stats?.races ?? []).map((race) => {
        const data = raceData.value.get(race.id);
        return {
            ...race,
            desc: SPECIES_GUIDE[race.id] ?? firstSentence(data?.traits?.[0]?.description ?? ""),
            facts: [
                data?.speed ? `Speed ${data.speed} ft` : "",
                data?.size ?? "",
                data?.darkvision ? `Darkvision ${data.darkvision} ft` : "",
            ].filter((fact) => fact !== ""),
            selected: props.stats?.race.id === race.id,
        };
    }),
);

const lineages = computed(() =>
    (props.stats?.race.subraces ?? []).map((sub) => ({
        ...sub,
        short: sub.name.replace(/^.*?:\s*/, ""),
        desc: firstSentence(subraceBodies.value.get(sub.id)?.replace(/\*\*[^*]+\*\*\s*/, "") ?? "", 120),
        selected: props.stats?.race.subraceId === sub.id,
    })),
);

const lineageTitle = computed(() => {
    const first = props.stats?.race.subraces[0]?.name ?? "";
    return first.includes(":") ? first.split(":")[0] : "Lineage";
});

function pickSpecies(id: string): void {
    if (props.stats?.race.id !== id) setOpenedRace(id);
}

// 2 · CLASS

const currentClass = computed(() => props.stats?.classes[0]);

const classes = computed(() =>
    (props.stats?.allClasses ?? []).map((option) => ({
        ...option,
        desc: CLASS_GUIDE[option.id]?.desc ?? "",
        tag: CLASS_GUIDE[option.id]?.tag ?? "",
        selected: currentClass.value?.id === option.id,
    })),
);

const classInfo = computed(() => {
    const current = currentClass.value;
    if (current === undefined) return undefined;
    const data = classData.value.get(current.id);
    if (data === undefined) return undefined;
    const casting = data.spellcasting;
    const spells: string[] = [];
    if (casting) {
        const cantrips = casting.cantripsKnown?.[0] ?? 0;
        if (cantrips) spells.push(`${cantrips} cantrips`);
        if (casting.preparation === "spellbook") spells.push(`${casting.spellsKnown?.[0] ?? 0} spells in your spellbook`);
        if (casting.preparedSpells) spells.push(`${casting.preparedSpells[0] ?? 0} prepared spells`);
    }
    const slots = casting?.slots?.[0]?.[0] ?? 0;
    return {
        name: data.name,
        hitDie: data.hitDie,
        saves: (data.savingThrows ?? []).map(titleCase).join(", "),
        main: titleCase(CLASS_GUIDE[current.id]?.abilities[0] ?? ""),
        spells: spells.join(", "),
        slots,
    };
});

function pickClass(id: CompendiumId<"class">): void {
    const current = currentClass.value;
    if (current?.id === id) return;
    if (current !== undefined) setOpenedClassLevel(current.id, 0);
    setOpenedClassLevel(id, 1);
}

// 3 · BACKGROUND

const backgrounds = computed(() =>
    (props.stats?.backgrounds ?? []).map((option) => {
        const data = backgroundData.value.get(option.id);
        const increase = data?.abilityIncreases?.[0];
        const from = increase && "from" in increase ? (increase.from ?? []) : [];
        return {
            ...option,
            abilities: from.map(titleCase).join(", "),
            skills: (data?.skills ?? []).map((s) => (typeof s === "string" ? titleCase(s) : "")).filter(Boolean).join(", "),
            feat: data?.feature?.name.replace(/^Origin feat:\s*/, "") ?? "",
            selected: props.stats?.background.id === option.id,
        };
    }),
);

const bonusChoice = computed(() =>
    props.stats?.choices.find((choice) => choice.kind === "ability" && choice.source.kind === "background"),
);

// +2 to one ability and +1 to another, or +1 to all three. Stored as three +1 picks.
const bonusMode = ref<"two-one" | "three">("two-one");
const plusTwo = ref("");
const plusOne = ref("");

watch(
    () => bonusChoice.value?.picked.map((p) => p.id).join(","),
    () => {
        const picked = bonusChoice.value?.picked.map((p) => p.id) ?? [];
        if (picked.length === 3 && new Set(picked).size === 3) {
            bonusMode.value = "three";
        } else if (picked.length > 0) {
            const twice = picked.find((id, i) => picked.indexOf(id) !== i);
            bonusMode.value = "two-one";
            plusTwo.value = twice ?? picked[0] ?? "";
            plusOne.value = picked.find((id) => id !== plusTwo.value) ?? "";
        }
    },
    { immediate: true },
);

function saveBonus(): void {
    const choice = bonusChoice.value;
    if (choice === undefined) return;
    if (bonusMode.value === "three") {
        setOpenedChoice(choice, choice.options.map((o) => o.id));
    } else if (plusTwo.value && plusOne.value && plusTwo.value !== plusOne.value) {
        setOpenedChoice(choice, [plusTwo.value, plusTwo.value, plusOne.value]);
    } else if (plusTwo.value) {
        setOpenedChoice(choice, [plusTwo.value, plusTwo.value]);
    }
}

function pickBackground(id: string): void {
    if (props.stats?.background.id !== id) setOpenedBackground(id);
}

// 4 · ABILITIES

const assigned = reactive<Record<string, number | null>>({});

watch(
    () => props.stats?.abilities.map((a) => `${a.id}:${a.score}`).join(","),
    () => {
        const scores = props.stats?.abilities ?? [];
        const values = scores.map((a) => a.score).sort((a, b) => b - a);
        const isArray = values.length === 6 && values.every((v, i) => v === STANDARD_ARRAY[i]);
        for (const ability of scores) assigned[ability.id] = isArray ? ability.score : (assigned[ability.id] ?? null);
    },
    { immediate: true },
);

const abilityRows = computed(() =>
    [...(props.stats?.abilities ?? [])]
        .sort((a, b) => ABILITY_ORDER.indexOf(a.id) - ABILITY_ORDER.indexOf(b.id))
        .map((ability) => {
            const base = assigned[ability.id] ?? null;
            const total = base === null ? null : base + ability.increase;
            return {
                id: ability.id,
                name: ability.name,
                hint: ABILITY_HINTS[ability.id] ?? "",
                base,
                bonus: ability.increase,
                total,
                mod: total === null ? "—" : signed(Math.floor((total - 10) / 2)),
                star: CLASS_GUIDE[currentClass.value?.id ?? ""]?.abilities[0] === ability.id,
            };
        }),
);

const pool = computed(() => {
    const used = Object.values(assigned).filter((v): v is number => v !== null);
    const remaining = [...used];
    return STANDARD_ARRAY.map((n) => {
        const index = remaining.indexOf(n);
        if (index >= 0) remaining.splice(index, 1);
        return { n, used: index >= 0 };
    });
});

function assign(abilityId: string, raw: string): void {
    const value = raw === "" ? null : Number(raw);
    const previous = assigned[abilityId] ?? null;
    // Swap with the ability that had this number, so every number stays used once
    const other = Object.keys(assigned).find((id) => id !== abilityId && assigned[id] === value);
    if (other !== undefined && value !== null) {
        assigned[other] = previous;
        if (previous !== null) setOpenedAbilityScore(other, previous);
    }
    assigned[abilityId] = value;
    if (value !== null) setOpenedAbilityScore(abilityId, value);
}

function recommended(): void {
    const order = CLASS_GUIDE[currentClass.value?.id ?? ""]?.abilities ?? ABILITY_ORDER;
    order.forEach((id, index) => {
        const value = STANDARD_ARRAY[index] ?? 10;
        assigned[id] = value;
        setOpenedAbilityScore(id, value);
    });
}

// 5 · SKILLS, LANGUAGES, TOOLS, OPTIONS

function sameSource(a: { kind: string; id: string }, b: { kind: string; id: string }): boolean {
    return a.kind === b.kind && a.id === b.id;
}

// Skills granted by another source (e.g. the background): picking them again would waste the choice.
// Goes by the grant sources, not the proficiency, so a skill this choice picked and then dropped stays pickable.
function alreadyTrained(choice: SheetChoice): Set<string> {
    if (choice.kind !== "skill") return new Set();
    return new Set(
        (props.stats?.skills ?? [])
            .filter((skill) => skill.sources.some((source) => !sameSource(source, choice.source)))
            .map((skill) => skill.id),
    );
}

const otherChoices = computed(() =>
    (props.stats?.choices ?? [])
        .filter((choice) => choice.kind !== "ability" && choice.kind !== "spell")
        .map((choice) => ({
            choice,
            title: choice.name ?? KIND_TITLES[choice.kind] ?? choice.kind,
            pickedIds: new Set(choice.picked.map((p) => p.id)),
            trained: alreadyTrained(choice),
            full: choice.picked.length >= Math.min(choice.count, choice.options.length),
        })),
);

function toggleChoice(choice: SheetChoice, id: string): void {
    const picked = choice.picked.map((p) => p.id);
    if (picked.includes(id)) {
        setOpenedChoice(choice, picked.filter((p) => p !== id));
        // Picking raised the skill to trained; dropping it should undo that unless something else grants it
        const skill = props.stats?.skills.find((entry) => entry.id === id);
        if (skill !== undefined) {
            if (choice.kind === "skill" && !skill.sources.some((source) => !sameSource(source, choice.source))) {
                setOpenedSkillProficiency(skill.id, 0);
            } else if (choice.kind === "expertise" && !skill.expertiseSources.some((source) => !sameSource(source, choice.source))) {
                setOpenedSkillProficiency(skill.id, Math.min(skill.proficiency, 1));
            }
        }
    } else if (picked.length < choice.count) {
        setOpenedChoice(choice, [...picked, id]);
    }
}

// 6 · SPELLS

const spellChoices = computed(() =>
    (props.stats?.choices ?? [])
        .filter((choice) => choice.kind === "spell")
        .map((choice) => ({
            choice,
            pickedIds: new Set(choice.picked.map((p) => p.id)),
            full: choice.picked.length >= Math.min(choice.count, choice.options.length),
        })),
);

function spellInfo(id: CompendiumId<"spell">): { name: string; summary: string; level: number } {
    const spell = props.stats?.spells.get(id);
    return { name: spell?.name ?? id, summary: spell ? spellSummary(spell.body) : "", level: spell?.data.level ?? 0 };
}

interface SpellBox {
    key: string;
    classId: CompendiumId<"class">;
    list: SpellList;
    title: string;
    help: string;
    picked: CompendiumId<"spell">[];
    limit: number | undefined;
    options: { id: CompendiumId<"spell">; name: string; summary: string; on: boolean; disabled: boolean }[];
    star?: boolean;
}

const spellBoxes = computed<SpellBox[]>(() => {
    const boxes: SpellBox[] = [];
    for (const caster of props.stats?.spellcasting ?? []) {
        const cantrips = caster.available.filter((id) => spellInfo(id).level === 0);
        const levelled = caster.available.filter((id) => spellInfo(id).level > 0);
        const make = (list: SpellList, title: string, help: string, options: CompendiumId<"spell">[]): void => {
            const picked = caster.spells[list];
            const limit = caster.limits[list];
            if (limit === 0 && picked.length === 0) return;
            const full = !override.value && limit !== undefined && picked.length >= limit;
            boxes.push({
                key: `${caster.classId}-${list}`,
                classId: caster.classId,
                list,
                title,
                help,
                picked,
                limit,
                options: options.map((id) => {
                    const on = picked.includes(id);
                    return { id, ...spellInfo(id), on, disabled: !on && full };
                }),
            });
        };
        make("cantrips", "Cantrips", "Free spells you can cast as often as you like.", cantrips);
        if (caster.preparation === "spellbook") {
            make("known", "Spellbook", "Spells written in your book. You prepare some of them each day.", levelled);
            make("prepared", "Prepared today", "Pick which spellbook spells are ready today. Each cast uses a slot.", caster.spells.known);
        } else if (caster.preparation === "known") {
            make("known", "Spells known", "Spells you always know. Each cast uses a slot.", levelled);
        } else {
            make("prepared", "Prepared spells", "Spells ready to cast. You can change them after a long rest.", levelled);
        }
    }
    return boxes;
});

function toggleSpell(box: SpellBox, id: CompendiumId<"spell">): void {
    const has = box.picked.includes(id);
    if (!has && !override.value && box.limit !== undefined && box.picked.length >= box.limit) return;
    const next = has ? box.picked.filter((s) => s !== id) : [...box.picked, id];
    setOpenedSpells(box.classId, box.list, next);
    // A spell taken out of the spellbook can't stay prepared
    if (has && box.list === "known") {
        const caster = props.stats?.spellcasting.find((c) => c.classId === box.classId);
        if (caster?.preparation === "spellbook" && caster.spells.prepared.includes(id)) {
            setOpenedSpells(box.classId, "prepared", caster.spells.prepared.filter((s) => s !== id));
        }
    }
}

// 7 · EQUIPMENT

const equipmentPicks = reactive<Record<string, { option: number; from: string[] }[]>>({});

const kits = computed(() =>
    (props.stats?.startingEquipment ?? []).map((kit) => {
        const key = `${kit.source.kind}/${kit.source.id}`;
        if (equipmentPicks[key]?.length !== kit.lines.length) {
            equipmentPicks[key] = kit.lines.map(() => ({ option: 0, from: [] }));
        }
        return { kit, key };
    }),
);

function grantText(grant: SheetStats["startingEquipment"][number]["lines"][number]["options"][number][number]): string {
    if (grant.kind === "coins") return `${grant.amount} ${grant.unit.toUpperCase()}`;
    const quantity = grant.quantity > 1 ? `${grant.quantity} × ` : "";
    if (grant.kind === "from") return `${quantity}one of your choice`;
    return `${quantity}${grant.name}`;
}

function kitComplete(key: string, kit: SheetStats["startingEquipment"][number]): boolean {
    return kit.lines.every((line, index) => {
        const pick = equipmentPicks[key]?.[index];
        const option = line.options[pick?.option ?? 0] ?? [];
        return option.filter((g) => g.kind === "from").every((_, slot) => (pick?.from[slot] ?? "") !== "");
    });
}

// Items in the inventory before a kit was taken: the new ones get equipped when they arrive
let itemsBeforeKit: Set<string> | undefined;

function takeKit(key: string, kit: SheetStats["startingEquipment"][number]): void {
    if (!kitComplete(key, kit)) return;
    itemsBeforeKit = new Set((props.stats?.items ?? []).map((item) => item.id));
    addOpenedStartingEquipment(kit.source, equipmentPicks[key] ?? []);
}

// Beginners shouldn't have to find the "equipped" box: weapons they can use go straight to their attacks,
// and the best armour and a shield they're trained with are worn
watch(
    () => props.stats?.items.map((item) => item.id).join(","),
    () => {
        const before = itemsBeforeKit;
        const items = props.stats?.items ?? [];
        if (before === undefined) return;
        const added = items.filter((item) => !before.has(item.id));
        if (added.length === 0) return;
        itemsBeforeKit = undefined;
        const wearing = items.some((item) => item.equipped && item.data?.type === "armor" && item.data.category !== "shield");
        const shielded = items.some((item) => item.equipped && item.data?.type === "armor" && item.data.category === "shield");
        // One of each weapon is enough for the attack list, e.g. a quarterstaff from both class and background
        const equippedWeapons = new Set(items.filter((item) => item.equipped && item.item).map((item) => item.item));
        for (const item of added) {
            if (item.data?.type !== "weapon" || item.proficient === false || equippedWeapons.has(item.item)) continue;
            equippedWeapons.add(item.item);
            updateOpenedItem(item.id, { equipped: true });
        }
        const armour = added
            .filter((item) => item.data?.type === "armor" && item.data.category !== "shield" && item.proficient !== false)
            .sort((a, b) => (b.data?.type === "armor" ? b.data.armorClass : 0) - (a.data?.type === "armor" ? a.data.armorClass : 0));
        if (!wearing && armour[0]) updateOpenedItem(armour[0].id, { equipped: true });
        const shield = added.find((item) => item.data?.type === "armor" && item.data.category === "shield" && item.proficient !== false);
        if (!shielded && shield) updateOpenedItem(shield.id, { equipped: true });
    },
);

const bag = computed(() =>
    (props.stats?.items ?? []).map((item) => `${item.quantity > 1 ? `${item.quantity} × ` : ""}${item.name}${item.equipped ? " (equipped)" : ""}`),
);

// PROGRESS

const done = computed(() => {
    const stats = props.stats;
    if (stats === undefined) return STEPS.map(() => false);
    const speciesDone = stats.race.id !== undefined && !stats.race.subracePending;
    const classDone = stats.classes.length > 0;
    // Later steps depend on the first three, so they can't be done before those are picked
    const basics = stats.race.id !== undefined && classDone && stats.background.id !== undefined;
    const backgroundDone = stats.background.id !== undefined && (bonusChoice.value === undefined || !isPending(bonusChoice.value));
    const abilitiesDone = abilityRows.value.every((row) => row.base !== null);
    const skillsDone = otherChoices.value.every((entry) => entry.full);
    const spellsDone =
        spellBoxes.value.every((box) => box.limit === undefined || box.picked.length >= Math.min(box.limit, box.options.length)) &&
        spellChoices.value.every((entry) => entry.full);
    const equipmentDone = stats.startingEquipment.every((kit) => kit.added);
    return [
        speciesDone,
        classDone,
        backgroundDone,
        abilitiesDone,
        basics && skillsDone,
        basics && spellsDone,
        basics && equipmentDone,
    ];
});

const remaining = computed(() => done.value.filter((d) => !d).length);

// Without a start step, open at the first step that still needs something, once the character has loaded
if (props.startStep === undefined) {
    const stop = watch(
        () => props.stats !== undefined,
        (loaded) => {
            if (!loaded) return;
            const first = done.value.indexOf(false);
            step.value = first === -1 ? 0 : first;
            queueMicrotask(() => stop());
        },
        { immediate: true },
    );
}

function finish(): void {
    const max = props.stats?.hitPointMax;
    if (max !== undefined && character.hp.current === 0) character.hp.current = max;
    emit("done");
}
</script>

<template>
    <div class="guide">
        <div v-if="stats === undefined" class="loading">Loading character…</div>
        <template v-else>
            <nav class="steps" aria-label="Steps">
                <button
                    v-for="(name, index) in STEPS"
                    :key="name"
                    type="button"
                    class="step"
                    :class="{ current: index === step, done: done[index] && index !== step }"
                    :aria-current="index === step ? 'step' : undefined"
                    @click="step = index"
                >
                    {{ done[index] ? "✓" : index + 1 }} {{ name }}
                </button>
            </nav>

            <div class="body">
                <!-- 1 · SPECIES -->
                <section v-if="step === 0">
                    <div class="name-row">
                        <label for="guide-name">What's your character called?</label>
                        <input id="guide-name" v-model="character.name" placeholder="e.g. Elara" />
                    </div>
                    <h1>Choose your species</h1>
                    <p class="lead">Your species is what kind of people you come from. It gives you a few special traits.</p>
                    <div class="cards three">
                        <button
                            v-for="option in species"
                            :key="option.id"
                            type="button"
                            class="card"
                            :class="{ selected: option.selected }"
                            :aria-pressed="option.selected"
                            @click="pickSpecies(option.id)"
                        >
                            <span class="card-title">{{ option.name }}</span>
                            <span class="card-desc">{{ option.desc }}</span>
                            <span class="card-tag">{{ option.facts.join(" · ") }}</span>
                        </button>
                    </div>
                    <template v-if="lineages.length > 0">
                        <h2>Choose your {{ lineageTitle.toLowerCase() }}</h2>
                        <div class="cards three">
                            <button
                                v-for="option in lineages"
                                :key="option.id"
                                type="button"
                                class="card"
                                :class="{ selected: option.selected }"
                                :aria-pressed="option.selected"
                                @click="setOpenedSubrace(option.id)"
                            >
                                <span class="card-title">{{ option.short }}</span>
                                <span class="card-desc">{{ option.desc }}</span>
                            </button>
                        </div>
                    </template>
                </section>

                <!-- 2 · CLASS -->
                <section v-else-if="step === 1">
                    <h1>What kind of adventurer are you?</h1>
                    <p class="lead">Your class is your job in the party. Not sure? Fighter and Rogue are the easiest to start with.</p>
                    <div class="cards four">
                        <button
                            v-for="option in classes"
                            :key="option.id"
                            type="button"
                            class="card"
                            :class="{ selected: option.selected }"
                            :aria-pressed="option.selected"
                            @click="pickClass(option.id)"
                        >
                            <span class="card-title">{{ option.name }}</span>
                            <span class="card-desc">{{ option.desc }}</span>
                            <span class="card-tag">{{ option.tag }}</span>
                        </button>
                    </div>
                    <div v-if="classInfo" class="info lilac">
                        <div>
                            <h2>{{ classInfo.name }} at level 1</h2>
                            {{ CLASS_GUIDE[currentClass?.id ?? ""]?.desc }}
                        </div>
                        <div>
                            <b>Health:</b> {{ classInfo.hitDie }} + Constitution<br />
                            <b>Main ability:</b> {{ classInfo.main }}<br />
                            <b>Saving throws:</b> {{ classInfo.saves }}
                        </div>
                        <div v-if="classInfo.spells">
                            <b>Spells:</b> {{ classInfo.spells }}<br />
                            <b>Spell slots:</b> {{ classInfo.slots }} (level 1)
                        </div>
                        <div v-else><b>No spells</b> — fights with weapons and skills.</div>
                    </div>
                </section>

                <!-- 3 · BACKGROUND -->
                <section v-else-if="step === 2">
                    <h1>Choose your background</h1>
                    <p class="lead">What did you do before adventuring? It gives you skills, a bonus to some abilities and a special feat.</p>
                    <div class="cards two">
                        <button
                            v-for="option in backgrounds"
                            :key="option.id"
                            type="button"
                            class="card"
                            :class="{ selected: option.selected }"
                            :aria-pressed="option.selected"
                            @click="pickBackground(option.id)"
                        >
                            <span class="card-title">{{ option.name }}</span>
                            <span class="card-desc"><b>Skills:</b> {{ option.skills }} · <b>Feat:</b> {{ option.feat }}</span>
                            <span class="card-tag">Ability bonus: {{ option.abilities }}</span>
                        </button>
                    </div>
                    <div v-if="bonusChoice" class="info green">
                        <div class="grow">
                            <h2>Ability bonus from {{ stats.background.name }}</h2>
                            <div class="radios">
                                <label><input v-model="bonusMode" type="radio" value="two-one" @change="saveBonus" /> +2 to one, +1 to another</label>
                                <label><input v-model="bonusMode" type="radio" value="three" @change="saveBonus" /> +1 to all three</label>
                            </div>
                            <div v-if="bonusMode === 'two-one'" class="bonus-row">
                                <label>
                                    +2 to
                                    <select v-model="plusTwo" @change="saveBonus">
                                        <option value="" disabled>Choose…</option>
                                        <option v-for="option in bonusChoice.options" :key="option.id" :value="option.id">{{ option.name }}</option>
                                    </select>
                                </label>
                                <label>
                                    +1 to
                                    <select v-model="plusOne" @change="saveBonus">
                                        <option value="" disabled>Choose…</option>
                                        <option
                                            v-for="option in bonusChoice.options"
                                            :key="option.id"
                                            :value="option.id"
                                            :disabled="option.id === plusTwo"
                                        >
                                            {{ option.name }}
                                        </option>
                                    </select>
                                </label>
                            </div>
                            <p class="hint">Tip: put the +2 on your class's main ability.</p>
                        </div>
                    </div>
                </section>

                <!-- 4 · ABILITIES -->
                <section v-else-if="step === 3">
                    <div class="row-end">
                        <div class="grow">
                            <h1>Set your ability scores</h1>
                            <p class="lead">Give each number to one ability. Higher is better. Use each number once.</p>
                        </div>
                        <button v-if="currentClass" type="button" class="btn yellow" @click="recommended">
                            Use recommended for {{ currentClass.name }}
                        </button>
                    </div>
                    <div class="pool">
                        <span class="pool-label">Numbers to give out:</span>
                        <span v-for="(chip, index) in pool" :key="index" class="chip" :class="{ used: chip.used }">{{ chip.n }}</span>
                        <span v-if="pool.every((c) => c.used)" class="ok">All 6 used ✓</span>
                    </div>
                    <table class="abilities">
                        <thead>
                            <tr><th>Ability</th><th>Number</th><th>Background bonus</th><th>Final score</th><th>Modifier</th></tr>
                        </thead>
                        <tbody>
                            <tr v-for="row in abilityRows" :key="row.id">
                                <td>
                                    <b>{{ row.name }}</b> <span v-if="row.star" class="star">★ main</span>
                                    <div class="hint">{{ row.hint }}</div>
                                </td>
                                <td>
                                    <select :value="row.base ?? ''" :aria-label="`Number for ${row.name}`" @change="assign(row.id, ($event.target as HTMLSelectElement).value)">
                                        <option value="" disabled>—</option>
                                        <option v-for="n in STANDARD_ARRAY" :key="n" :value="n">{{ n }}</option>
                                    </select>
                                </td>
                                <td class="plus">{{ row.bonus ? `+${row.bonus}` : "—" }}</td>
                                <td class="num">{{ row.total ?? "—" }}</td>
                                <td class="num">{{ row.mod }}</td>
                            </tr>
                        </tbody>
                    </table>
                </section>

                <!-- 5 · SKILLS -->
                <section v-else-if="step === 4">
                    <h1>Skills, languages and other picks</h1>
                    <p class="lead">Your species, class and background each let you choose a few things. Tap to pick.</p>
                    <p v-if="otherChoices.length === 0" class="info green">Nothing to pick here — all done!</p>
                    <div v-for="entry in otherChoices" :key="`${entry.choice.source.id}-${entry.choice.id}`" class="choice">
                        <div class="choice-head">
                            <h2>{{ entry.title }} <span class="from">· from {{ entry.choice.source.name }}</span></h2>
                            <span class="counter" :class="{ ok: entry.full }">
                                {{ entry.choice.picked.length }} of {{ entry.choice.count }} {{ entry.full ? "✓" : "" }}
                            </span>
                        </div>
                        <div class="chips">
                            <button
                                v-for="option in entry.choice.options"
                                :key="option.id"
                                type="button"
                                class="pick"
                                :class="{ on: entry.pickedIds.has(option.id) }"
                                :disabled="!entry.pickedIds.has(option.id) && (entry.full || entry.trained.has(option.id))"
                                :aria-pressed="entry.pickedIds.has(option.id)"
                                :title="entry.trained.has(option.id) ? 'You already have this skill' : option.description"
                                @click="toggleChoice(entry.choice, option.id)"
                            >
                                {{ entry.pickedIds.has(option.id) ? "✓" : "+" }} {{ option.name }}
                                <span v-if="entry.trained.has(option.id)" class="have">(already have)</span>
                            </button>
                        </div>
                    </div>
                </section>

                <!-- 6 · SPELLS -->
                <section v-else-if="step === 5">
                    <div class="row-end">
                        <div class="grow">
                            <h1>Pick your spells</h1>
                            <p class="lead">The numbers show how many you can have. When a list is full, the rest grey out.</p>
                        </div>
                        <label v-if="isDm" class="override">
                            <input v-model="override" type="checkbox" /> DM only: allow extra picks
                        </label>
                    </div>
                    <p v-if="spellBoxes.length === 0 && spellChoices.length === 0" class="info green">
                        Your character doesn't cast spells — nothing to pick here.
                    </p>
                    <div v-for="box in spellBoxes" :key="box.key" class="spell-box" :class="box.list">
                        <div class="choice-head">
                            <h2>{{ box.title }}</h2>
                            <span
                                class="counter"
                                :class="{ ok: box.limit !== undefined && box.picked.length === box.limit, over: box.limit !== undefined && box.picked.length > box.limit }"
                            >
                                {{ box.picked.length }}{{ box.limit !== undefined ? ` of ${box.limit}` : "" }}
                                {{ box.limit !== undefined && box.picked.length === box.limit ? "✓ done" : box.limit !== undefined && box.picked.length > box.limit ? "(DM allowed extra)" : "" }}
                            </span>
                        </div>
                        <p class="hint">{{ box.help }}</p>
                        <p v-if="box.options.length === 0" class="hint">Add spells to your spellbook first.</p>
                        <div class="spell-grid">
                            <button
                                v-for="option in box.options"
                                :key="option.id"
                                type="button"
                                class="spell"
                                :class="{ on: option.on }"
                                :disabled="option.disabled"
                                :aria-pressed="option.on"
                                @click="toggleSpell(box, option.id)"
                            >
                                <span class="spell-name">{{ option.on ? "✓" : "+" }} {{ option.name }}</span>
                                <span class="spell-desc">{{ option.summary }}</span>
                            </button>
                        </div>
                    </div>
                    <div v-for="entry in spellChoices" :key="`${entry.choice.source.id}-${entry.choice.id}`" class="spell-box bonus">
                        <div class="choice-head">
                            <h2>Bonus spells <span class="from">· from {{ entry.choice.source.name }}</span></h2>
                            <span class="counter" :class="{ ok: entry.full }">{{ entry.choice.picked.length }} of {{ entry.choice.count }}</span>
                        </div>
                        <div class="spell-grid">
                            <button
                                v-for="option in entry.choice.options"
                                :key="option.id"
                                type="button"
                                class="spell"
                                :class="{ on: entry.pickedIds.has(option.id) }"
                                :disabled="!entry.pickedIds.has(option.id) && entry.full"
                                :aria-pressed="entry.pickedIds.has(option.id)"
                                @click="toggleChoice(entry.choice, option.id)"
                            >
                                <span class="spell-name">{{ entry.pickedIds.has(option.id) ? "✓" : "+" }} {{ option.name }}</span>
                                <span class="spell-desc">{{ spellInfo(option.id).summary }}</span>
                            </button>
                        </div>
                    </div>
                </section>

                <!-- 7 · EQUIPMENT -->
                <section v-else>
                    <h1>Starting equipment</h1>
                    <p class="lead">Take a ready-made kit, or the gold to buy your own later. Kit A is the easy choice.</p>
                    <p v-if="kits.length === 0" class="info green">Pick a class and background first.</p>
                    <div v-for="{ kit, key } in kits" :key="key" class="kit">
                        <div class="choice-head">
                            <h2>From your {{ kit.source.kind === "class" ? "class" : "background" }}: {{ kit.source.name }}</h2>
                            <span v-if="kit.added" class="counter ok">Added ✓</span>
                        </div>
                        <template v-if="!kit.added">
                            <div v-for="(line, index) in kit.lines" :key="index" class="kit-line">
                                <label v-for="(option, optionIndex) in line.options" :key="optionIndex" class="kit-option">
                                    <input
                                        v-model="equipmentPicks[key]![index]!.option"
                                        type="radio"
                                        :name="`${key}-${index}`"
                                        :value="optionIndex"
                                        @change="equipmentPicks[key]![index]!.from = []"
                                    />
                                    <span><b>{{ String.fromCharCode(65 + optionIndex) }}:</b> {{ option.map(grantText).join(", ") }}</span>
                                </label>
                                <template v-for="(grant, slot) in (line.options[equipmentPicks[key]?.[index]?.option ?? 0] ?? []).filter((g) => g.kind === 'from')" :key="slot">
                                    <select v-if="grant.kind === 'from'" v-model="equipmentPicks[key]![index]!.from[slot]" aria-label="Pick an item">
                                        <option :value="undefined" disabled>Pick one…</option>
                                        <option v-for="choice in grant.options" :key="choice.id" :value="choice.id">{{ choice.name }}</option>
                                    </select>
                                </template>
                            </div>
                            <button type="button" class="btn dark" :disabled="!kitComplete(key, kit)" @click="takeKit(key, kit)">Take this</button>
                        </template>
                    </div>
                    <div v-if="bag.length > 0" class="info green">
                        <div>
                            <h2>In your bag</h2>
                            {{ bag.join(" · ") }}
                            <p class="hint">Weapons are ready to use and your armour is worn. You can change this in Advanced view → Equipment.</p>
                        </div>
                    </div>
                </section>
            </div>

            <footer class="foot">
                <button type="button" class="btn" :disabled="step === 0" @click="step -= 1">← Back</button>
                <span class="hint">{{ remaining === 0 ? "Everything's done!" : `${remaining} ${remaining === 1 ? "step" : "steps"} still to finish` }}</span>
                <button v-if="step < STEPS.length - 1" type="button" class="btn dark" @click="step += 1">Next: {{ STEPS[step + 1] }} →</button>
                <button v-else type="button" class="btn dark" @click="finish">{{ remaining === 0 ? "Finish ✓" : "Finish for now" }}</button>
            </footer>
        </template>
    </div>
</template>

<style scoped>
.guide {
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
.card-title {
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

.lead {
    margin: 2px 0 14px;
    color: var(--muted);
    font-size: 15px;
}

.hint {
    font-size: 13px;
    color: var(--muted);
}

.steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding: 14px 22px 0;
}

.step {
    font: inherit;
    font-size: 14px;
    font-weight: 800;
    border: 2px solid var(--ink);
    border-radius: 999px;
    padding: 5px 13px;
    background: #fff;
    color: var(--ink);
    cursor: pointer;
}

.step.current {
    background: #ffe8a3;
}

.step.done {
    background: #e3f1e6;
}

.body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 14px 22px;
}

.name-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 14px;
    font-weight: 800;
}

.name-row input {
    font: inherit;
    font-size: 18px;
    font-weight: 700;
    border: 2px solid var(--ink);
    border-radius: 10px;
    padding: 6px 10px;
    min-width: 240px;
}

.cards {
    display: grid;
    gap: 10px;
    margin-bottom: 14px;
}

.cards.two {
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
}

.cards.three {
    grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
}

.cards.four {
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
}

.card {
    font: inherit;
    color: var(--ink);
    text-align: left;
    background: #fff;
    border: 2px solid var(--ink);
    border-radius: 14px;
    padding: 10px 12px;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.card.selected {
    background: #efe8fd;
    border: 3px solid #4a3f8f;
    padding: 9px 11px;
}

.card-title {
    font-size: 18px;
}

.card-desc {
    font-size: 14px;
    line-height: 1.35;
}

.card-tag {
    font-size: 12px;
    font-weight: 800;
    color: var(--muted);
}

.info {
    display: flex;
    flex-wrap: wrap;
    gap: 14px 28px;
    border: 2px solid var(--ink);
    border-radius: 14px;
    padding: 12px 16px;
    font-size: 15px;
    line-height: 1.5;
}

.info > div {
    flex: 1 1 200px;
}

.info.lilac {
    background: #efe8fd;
}

.info.green {
    background: #e3f1e6;
}

.grow {
    flex: 1;
}

.radios {
    display: flex;
    gap: 18px;
    flex-wrap: wrap;
    margin: 6px 0;
}

.bonus-row {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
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

.row-end {
    display: flex;
    align-items: flex-end;
    gap: 16px;
    flex-wrap: wrap;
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
}

.btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.btn.dark {
    background: var(--ink);
    color: #fff;
}

.btn.yellow {
    background: #ffe8a3;
    margin-bottom: 14px;
}

.pool {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    border: 2px dashed var(--ink);
    border-radius: 12px;
    padding: 8px 12px;
    margin-bottom: 12px;
    background: #fff;
}

.pool-label {
    font-weight: 800;
    font-size: 14px;
}

.chip {
    width: 40px;
    height: 40px;
    border: 2px solid var(--ink);
    border-radius: 10px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-family: Fredoka, Nunito, sans-serif;
    font-weight: 600;
    font-size: 18px;
    background: #fff4c2;
}

.chip.used {
    background: #f1ecf5;
    color: #8a8494;
    text-decoration: line-through;
}

.ok {
    color: #2f7a46;
    font-weight: 800;
}

.abilities {
    width: 100%;
    border-collapse: collapse;
    background: #fff;
    border: 2px solid var(--ink);
    border-radius: 14px;
}

.abilities th {
    text-align: left;
    font-size: 12px;
    color: var(--muted);
    padding: 8px 12px;
    border-bottom: 2px solid #eee8f2;
}

.abilities td {
    padding: 7px 12px;
    border-bottom: 1px solid #f1ecf5;
    font-size: 15px;
}

.star {
    font-size: 12px;
    color: #4a3f8f;
    font-weight: 800;
}

.plus {
    color: #2f7a46;
    font-weight: 800;
}

.num {
    font-family: Fredoka, Nunito, sans-serif;
    font-size: 20px;
    font-weight: 600;
}

.choice,
.spell-box,
.kit {
    border: 2px solid var(--ink);
    border-radius: 14px;
    padding: 10px 14px;
    margin-bottom: 12px;
    background: #fff;
}

.spell-box.cantrips {
    background: #fde9dd;
}

.spell-box.known,
.spell-box.prepared {
    background: #efe8fd;
}

.spell-box.bonus {
    background: #fff4c2;
}

.choice-head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    flex-wrap: wrap;
}

.from {
    font-family: Nunito, sans-serif;
    font-size: 14px;
    color: var(--muted);
    font-weight: 600;
}

.counter {
    font-weight: 800;
    font-size: 15px;
    color: #b5462a;
}

.counter.ok {
    color: #2f7a46;
}

.counter.over {
    color: #9a5b00;
}

.chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
}

.pick,
.spell {
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    border: 2px solid var(--ink);
    border-radius: 12px;
    padding: 7px 12px;
    background: #fff;
    color: var(--ink);
    cursor: pointer;
    text-align: left;
    min-height: 40px;
}

.pick.on,
.spell.on {
    background: var(--ink);
    color: #fff;
}

.pick:disabled,
.spell:disabled {
    background: #f4f2f6;
    color: #9b95a3;
    border-style: dashed;
    border-color: #c9c3d0;
    cursor: not-allowed;
}

.have {
    font-size: 11px;
    font-weight: 600;
}

.spell-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
    gap: 6px;
    margin-top: 8px;
}

.spell-name {
    display: block;
}

.spell-desc {
    display: block;
    font-size: 12px;
    font-weight: 600;
    opacity: 0.8;
}

.override {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 800;
    background: #fff4c2;
    border: 2px solid var(--ink);
    border-radius: 12px;
    padding: 8px 12px;
    margin-bottom: 14px;
    cursor: pointer;
}

.kit-line {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin: 8px 0;
}

.kit-option {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    font-size: 15px;
    line-height: 1.4;
    cursor: pointer;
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
