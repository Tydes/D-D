<script setup lang="ts">
// The beginner-friendly sheet: the same character as the detailed pages, with big tiles, plain-English hints
// and limits spelled out. Everything it changes is stored the same way, so both views stay in step.
import type { CompendiumId } from "@planarally/system-dnd-5e-srd";
import { computed, ref } from "vue";

import { derivedStats, isPending, type SheetStats } from "./data";
import { roll, rollD20 } from "./rolls";
import { initiative, passivePerception, signed, spellLevelName, type Character } from "./sheet";

const props = defineProps<{ modelValue: Character; stats: SheetStats | undefined }>();
const emit = defineEmits<(e: "advanced" | "create" | "levelup") => void>();

const character = props.modelValue;

const ABILITY_ORDER = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"];
const ABILITY_HINTS: Record<string, string> = {
    strength: "lifting, pushing",
    dexterity: "agility, aim",
    constitution: "toughness",
    intelligence: "memory, reasoning",
    wisdom: "noticing things",
    charisma: "charm, bluff",
};

const derived = computed(() => derivedStats(props.stats));

function value(simplified: { kind: string; value?: number } | undefined): number | undefined {
    return simplified?.kind === "number" ? simplified.value : undefined;
}

function shown(n: number | undefined): string {
    return n === undefined ? "—" : signed(n);
}

const abilities = computed(() =>
    [...(props.stats?.abilities ?? [])]
        .sort((a, b) => ABILITY_ORDER.indexOf(a.id) - ABILITY_ORDER.indexOf(b.id))
        .map((ability) => ({
            ...ability,
            total: ability.score + ability.increase,
            mod: shown(value(ability.modifier)),
            save: shown(value(ability.save)),
            hint: ABILITY_HINTS[ability.id] ?? "",
        })),
);

const skills = computed(() =>
    (props.stats?.skills ?? []).map((skill) => ({
        ...skill,
        trained: skill.proficiency >= 1,
        bonus: shown(value(skill.modifier)),
    })),
);

const subtitle = computed(() => {
    const stats = props.stats;
    if (stats === undefined) return "";
    const classes = stats.classes.map((c) => `${c.name} ${c.level}`).join(" / ") || "No class yet";
    const species = stats.race.name
        ? stats.race.subraceName
            ? `${stats.race.name} (${stats.race.subraceName.replace(/^.*?:\s*/, "")})`
            : stats.race.name
        : "";
    const background = stats.background.name ? `${stats.background.name} background` : "";
    return [`Level ${stats.level} · ${classes}`, species, background].filter((part) => part !== "").join(" · ");
});

const initial = computed(() => (character.name.trim()[0] ?? "?").toUpperCase());

// Things the player still has to pick, e.g. skills or a lineage. They are picked in the detailed view for now.
const pendingCount = computed(() => {
    const stats = props.stats;
    if (stats === undefined) return 0;
    let count = stats.choices.filter(isPending).length;
    if (stats.race.subracePending) count += 1;
    count += stats.classes.filter((c) => c.subclassPending).length;
    // Spell lists with room left, e.g. after a level up
    for (const caster of stats.spellcasting) {
        for (const list of ["cantrips", "known", "prepared"] as const) {
            const limit = caster.limits[list];
            if (limit !== undefined && caster.spells[list].length < limit) count += 1;
        }
    }
    return count;
});

// ARMOR, HEALTH, INITIATIVE, SPEED

const armorClass = computed(() =>
    props.stats?.armorClassBase === undefined ? undefined : props.stats.armorClassBase + character.armorClassBonus,
);
const hpMax = computed(() => props.stats?.hitPointMax);
const initiativeValue = computed(() => initiative(character, derived.value));
const speed = computed(() => (props.stats?.speed?.value ?? 30) + character.speedBonus);
const passive = computed(() => passivePerception(character, derived.value));

const amount = ref(1);

function hurt(): void {
    let left = Math.max(0, Math.trunc(amount.value));
    const fromTemp = Math.min(character.hp.temp, left);
    character.hp.temp -= fromTemp;
    left -= fromTemp;
    character.hp.current = Math.max(0, character.hp.current - left);
}

function heal(): void {
    const max = hpMax.value ?? character.hp.current + amount.value;
    character.hp.current = Math.min(max, character.hp.current + Math.max(0, Math.trunc(amount.value)));
}

function longRest(): void {
    if (hpMax.value !== undefined) character.hp.current = hpMax.value;
    character.hp.temp = 0;
    character.spentSlots = character.spentSlots.map(() => 0);
    character.spentPactSlots = 0;
    character.spentResources = {};
    const totalDice = (props.stats?.hitDice ?? []).reduce((sum, dice) => sum + dice.count, 0);
    character.hitDice.spent = Math.max(0, character.hitDice.spent - Math.max(1, Math.floor(totalDice / 2)));
    character.deathSaves = { successes: [false, false, false], failures: [false, false, false] };
}

// ATTACKS

const attacks = computed(() =>
    (props.stats?.attacks ?? []).map((attack) => ({
        ...attack,
        hit: attack.attackBonus === undefined ? "—" : signed(attack.attackBonus),
        damageText:
            attack.damageDice === undefined
                ? "—"
                : `${attack.damageDice}${attack.damageBonus ? ` ${attack.damageBonus > 0 ? "+" : "−"} ${Math.abs(attack.damageBonus)}` : ""} ${attack.damageType ?? ""}`.trim(),
    })),
);

// SPELLS

function spellName(id: CompendiumId<"spell">): string {
    return props.stats?.spells.get(id)?.name ?? id;
}

const casters = computed(() =>
    (props.stats?.spellcasting ?? []).map((caster) => {
        const lists = [];
        lists.push({ key: "cantrips", label: "Cantrips", note: "Free — cast as often as you like", ids: caster.spells.cantrips, limit: caster.limits.cantrips });
        if (caster.preparation === "spellbook") {
            lists.push({ key: "known", label: "Spellbook", note: "Spells you can prepare from", ids: caster.spells.known, limit: caster.limits.known });
        } else if (caster.preparation === "known") {
            lists.push({ key: "known", label: "Spells known", note: "Each cast uses a slot", ids: caster.spells.known, limit: caster.limits.known });
        }
        if (caster.preparation !== "known") {
            lists.push({ key: "prepared", label: "Prepared", note: "Ready today · each cast uses a slot", ids: caster.spells.prepared, limit: caster.limits.prepared });
        }
        return {
            ...caster,
            dc: value(caster.saveDc),
            attack: shown(value(caster.attackBonus)),
            lists: lists
                .filter((list) => list.limit !== 0 || list.ids.length > 0)
                .map((list) => ({
                    ...list,
                    count: list.limit === undefined ? `${list.ids.length}` : `${list.ids.length} of ${list.limit}`,
                    status:
                        list.limit === undefined
                            ? ""
                            : list.ids.length > list.limit
                              ? "over"
                              : list.ids.length === list.limit
                                ? "done"
                                : "open",
                    names: list.ids.map(spellName),
                })),
        };
    }),
);

const bonusSpells = computed(() =>
    (props.stats?.grantedSpells ?? []).map((spell) => ({ name: spellName(spell.id), from: spell.source.name })),
);

const slotLevels = computed(() =>
    (props.stats?.spellSlots ?? [])
        .map((count, index) => ({ level: index + 1, count }))
        .filter((slot) => slot.count > 0)
        .map((slot) => {
            const spent = character.spentSlots[slot.level - 1] ?? 0;
            return {
                ...slot,
                name: spellLevelName(slot.level),
                left: Math.max(0, slot.count - spent),
                pips: Array.from({ length: slot.count }, (_, i) => ({ index: i, used: i >= slot.count - spent })),
            };
        }),
);

// Clicking a full pip uses a slot, clicking a used pip gets it back
function toggleSlot(level: number, used: boolean): void {
    const spent = character.spentSlots[level - 1] ?? 0;
    const max = props.stats?.spellSlots[level - 1] ?? 0;
    character.spentSlots[level - 1] = used ? Math.max(0, spent - 1) : Math.min(max, spent + 1);
}

function togglePact(used: boolean): void {
    const max = props.stats?.pactSlots?.count ?? 0;
    character.spentPactSlots = used ? Math.max(0, character.spentPactSlots - 1) : Math.min(max, character.spentPactSlots + 1);
}

const pactPips = computed(() => {
    const pact = props.stats?.pactSlots;
    if (pact === undefined) return [];
    return Array.from({ length: pact.count }, (_, i) => ({ index: i, used: i >= pact.count - character.spentPactSlots }));
});

// FEATURES

const features = computed(() =>
    (props.stats?.traits ?? []).map((trait) => {
        const first = trait.description.split(/(?<=\.)\s/)[0] ?? "";
        return { ...trait, summary: first.length > 140 ? `${first.slice(0, 137)}…` : first };
    }),
);
</script>

<template>
    <div class="simple">
        <div v-if="stats === undefined" class="loading">Loading character…</div>
        <template v-else>
            <header class="head">
                <div class="avatar" aria-hidden="true">{{ initial }}</div>
                <div class="who">
                    <label class="name-label" for="simple-name">Character name</label>
                    <input id="simple-name" v-model="character.name" class="name" placeholder="Name your character" />
                    <div class="subtitle">{{ subtitle }}</div>
                </div>
                <button
                    v-if="stats.classes.length > 0 && stats.level < 20"
                    type="button"
                    class="btn yellow"
                    title="Go up a level, with a guide through what changes"
                    @click="emit('levelup')"
                >
                    Level up
                </button>
                <button type="button" class="btn" title="Change species, class, background, abilities, skills or spells" @click="emit('create')">
                    Edit choices
                </button>
                <button type="button" class="btn" title="Health, spell slots and abilities back to full" @click="longRest">
                    Long rest
                </button>
                <button type="button" class="btn" @click="emit('advanced')">Advanced view</button>
            </header>

            <button v-if="pendingCount > 0" type="button" class="pending" @click="emit('create')">
                {{ pendingCount }} {{ pendingCount === 1 ? "choice" : "choices" }} still to make (skills, languages,
                spells…) — tap here to finish your character
            </button>

            <section class="tiles" aria-label="Main stats">
                <div class="tile armor">
                    <svg width="46" height="52" viewBox="0 0 52 58" aria-hidden="true">
                        <path d="M26 3 L48 10 V28 C48 42 38 51 26 55 C14 51 4 42 4 28 V10 Z" fill="#c9b6f5" stroke="#2b2733" stroke-width="3" />
                    </svg>
                    <div>
                        <div class="big">{{ armorClass ?? "—" }}</div>
                        <div class="label">ARMOR</div>
                        <div class="hint">Enemies need {{ armorClass ?? "?" }}+ to hit you</div>
                    </div>
                </div>
                <div class="tile health">
                    <svg width="48" height="44" viewBox="0 0 54 50" aria-hidden="true">
                        <path d="M27 46 C10 34 4 25 4 16 C4 9 9 4 16 4 C21 4 25 7 27 11 C29 7 33 4 38 4 C45 4 50 9 50 16 C50 25 44 34 27 46 Z" fill="#f7a1ad" stroke="#2b2733" stroke-width="3" />
                    </svg>
                    <div class="grow">
                        <div class="big">
                            {{ character.hp.current }}<span class="of"> / {{ hpMax ?? "—" }}</span>
                            <span v-if="character.hp.temp > 0" class="temp">+{{ character.hp.temp }} temp</span>
                        </div>
                        <div class="label">HEALTH</div>
                        <div v-if="character.hp.current === 0 && (hpMax ?? 0) > 0" class="hint">
                            New character? Press Long rest to start at full health.
                        </div>
                        <div class="hp-row">
                            <label class="sr" for="simple-hp-amount">Amount</label>
                            <input id="simple-hp-amount" v-model.number="amount" type="number" min="0" class="amount" />
                            <button type="button" class="btn small" @click="hurt">− Hurt</button>
                            <button type="button" class="btn small" @click="heal">+ Heal</button>
                        </div>
                    </div>
                </div>
                <div class="tile init">
                    <svg width="40" height="40" viewBox="0 0 46 46" aria-hidden="true">
                        <rect x="4" y="4" width="38" height="38" rx="4" fill="#f8dc6a" stroke="#2b2733" stroke-width="3" />
                    </svg>
                    <div>
                        <button
                            type="button"
                            class="big roll"
                            title="Roll initiative"
                            @click="rollD20(stats.initiativeReference ?? '', 'Initiative', $event)"
                        >
                            {{ signed(initiativeValue) }}
                        </button>
                        <div class="label">INITIATIVE</div>
                        <div class="hint">Roll this when a fight starts</div>
                    </div>
                </div>
                <div class="tile speed">
                    <svg width="42" height="42" viewBox="0 0 48 48" aria-hidden="true">
                        <circle cx="24" cy="24" r="20" fill="#93cdf7" stroke="#2b2733" stroke-width="3" />
                    </svg>
                    <div>
                        <div class="big">{{ speed }}<span class="unit"> ft</span></div>
                        <div class="label">SPEED</div>
                        <div class="hint">{{ Math.floor(speed / 5) }} squares per turn</div>
                    </div>
                </div>
                <button
                    type="button"
                    class="tile inspiration"
                    :aria-pressed="character.inspiration"
                    title="Your DM gives you inspiration. Spend it to reroll a d20."
                    @click="character.inspiration = !character.inspiration"
                >
                    <svg width="44" height="42" viewBox="0 0 50 48" aria-hidden="true">
                        <path d="M25 4 L31 18 L46 19 L34 29 L38 44 L25 36 L12 44 L16 29 L4 19 L19 18 Z" :fill="character.inspiration ? '#f8dc6a' : '#fff'" stroke="#2b2733" stroke-width="3" stroke-linejoin="round" />
                    </svg>
                    <span>
                        <span class="big">{{ character.inspiration ? "Yes" : "No" }}</span>
                        <span class="label block">INSPIRATION</span>
                        <span class="hint block">Given by your DM</span>
                    </span>
                </button>
            </section>

            <div class="columns">
                <section class="col abilities" aria-label="Abilities">
                    <h2>Abilities</h2>
                    <div class="ability-grid">
                        <div v-for="ability in abilities" :key="ability.id" class="ability">
                            <div class="ability-name">{{ ability.name.toUpperCase() }}</div>
                            <button
                                type="button"
                                class="roll ability-mod"
                                :title="`Roll a ${ability.name} check`"
                                @click="rollD20(ability.modifierReference, `${ability.name} check`, $event)"
                            >
                                {{ ability.mod }}
                            </button>
                            <div class="hint">score {{ ability.total }} · {{ ability.hint }}</div>
                        </div>
                    </div>
                    <div class="saves">
                        <div class="saves-title">Saving throws <span class="hint">· ● trained</span></div>
                        <div class="save-list">
                            <button
                                v-for="ability in abilities"
                                :key="ability.id"
                                type="button"
                                class="save"
                                :class="{ trained: ability.saveProficiency >= 1 }"
                                :title="`Roll a ${ability.name} saving throw`"
                                @click="rollD20(ability.saveReference, `${ability.name} saving throw`, $event)"
                            >
                                {{ ability.saveProficiency >= 1 ? "●" : "○" }} {{ ability.abbreviation.toUpperCase() }}
                                <b>{{ ability.save }}</b>
                            </button>
                        </div>
                    </div>
                </section>

                <section class="col skills" aria-label="Skills">
                    <div class="row-between">
                        <h2>Skills</h2>
                        <span class="hint">● = trained (+{{ stats.proficiencyBonus }})</span>
                    </div>
                    <ul class="skill-list">
                        <li v-for="skill in skills" :key="skill.id">
                            <span class="dot" aria-hidden="true">{{ skill.trained ? "●" : "○" }}</span>
                            <span class="skill-name" :class="{ trained: skill.trained }">{{ skill.name }}</span>
                            <button
                                type="button"
                                class="roll"
                                :title="`Roll ${skill.name}`"
                                @click="rollD20(skill.modifierReference, `${skill.name} check`, $event)"
                            >
                                {{ skill.bonus }}
                            </button>
                        </li>
                    </ul>
                    <div class="senses">
                        Passive Perception <b>{{ passive }}</b>
                        <template v-if="stats.darkvision"> · Darkvision {{ stats.darkvision.value }} ft</template>
                    </div>
                </section>

                <div class="col right">
                    <section class="card" aria-label="Attacks">
                        <h2>Attacks</h2>
                        <p v-if="attacks.length === 0" class="hint">
                            No weapons equipped yet. Equip one in Advanced view → Equipment.
                        </p>
                        <table v-else class="attacks">
                            <thead>
                                <tr><th>Name</th><th>To hit</th><th>Damage</th></tr>
                            </thead>
                            <tbody>
                                <tr v-for="attack in attacks" :key="attack.id">
                                    <td class="attack-name">{{ attack.name }}</td>
                                    <td>
                                        <button type="button" class="roll" :title="`Roll to hit with ${attack.name}`" @click="rollD20(attack.attack, `${attack.name} attack`, $event)">
                                            {{ attack.hit }}
                                        </button>
                                    </td>
                                    <td>
                                        <button v-if="attack.damage" type="button" class="roll light" :title="`Roll ${attack.name} damage`" @click="roll(attack.damage, `${attack.name} damage`)">
                                            {{ attack.damageText }}
                                        </button>
                                        <span v-else>—</span>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </section>

                    <section v-for="caster in casters" :key="caster.classId" class="card spells" :aria-label="`${caster.className} spells`">
                        <div class="row-wrap">
                            <h2>Spells <span class="small-title">· {{ caster.className }}</span></h2>
                            <span>
                                <button type="button" class="roll" :title="`Roll a ${caster.className} spell attack`" @click="rollD20(caster.attackReference ?? '', `${caster.className} spell attack`, $event)">
                                    Spell attack {{ caster.attack }}
                                </button>
                                · <b>Save DC {{ caster.dc ?? "—" }}</b>
                            </span>
                        </div>
                        <div v-for="slot in slotLevels" :key="slot.level" class="slots">
                            <span class="slots-label">{{ slot.name }}-level slots</span>
                            <button
                                v-for="pip in slot.pips"
                                :key="pip.index"
                                type="button"
                                class="pip"
                                :class="{ used: pip.used }"
                                :aria-label="pip.used ? `Get a ${slot.name}-level slot back` : `Use a ${slot.name}-level slot`"
                                @click="toggleSlot(slot.level, pip.used)"
                            ></button>
                            <span class="hint">{{ slot.left }} of {{ slot.count }} left · refill on a long rest</span>
                        </div>
                        <div v-if="pactPips.length > 0" class="slots">
                            <span class="slots-label">Pact slots ({{ spellLevelName(stats.pactSlots?.level ?? 1) }})</span>
                            <button
                                v-for="pip in pactPips"
                                :key="pip.index"
                                type="button"
                                class="pip"
                                :class="{ used: pip.used }"
                                :aria-label="pip.used ? 'Get a pact slot back' : 'Use a pact slot'"
                                @click="togglePact(pip.used)"
                            ></button>
                            <span class="hint">refill on a short rest</span>
                        </div>
                        <div class="lists">
                            <div v-for="list in caster.lists" :key="list.key" class="list">
                                <div class="list-title" :class="list.status">{{ list.label.toUpperCase() }} · {{ list.count }}</div>
                                <div class="list-names">{{ list.names.join(" · ") || "None picked yet" }}</div>
                                <div class="hint">{{ list.note }}</div>
                            </div>
                        </div>
                        <div v-if="bonusSpells.length > 0" class="bonus">
                            <b>Bonus spells:</b>
                            {{ bonusSpells.map((spell) => `${spell.name} (${spell.from})`).join(" · ") }}
                        </div>
                    </section>

                    <section class="card" aria-label="Features and traits">
                        <h2>Features &amp; traits</h2>
                        <details v-for="feature in features" :key="`${feature.source.id}-${feature.name}`" class="feature">
                            <summary>
                                <b>{{ feature.name }}</b> <span class="from">· {{ feature.source.name }}</span>
                                <span class="summary"> — {{ feature.summary }}</span>
                            </summary>
                            <p class="full">{{ feature.description }}</p>
                        </details>
                    </section>
                </div>
            </div>
            <footer class="foot">Tap any bold number to roll it · Alt = advantage, Ctrl = disadvantage · Changes save automatically</footer>
        </template>
    </div>
</template>

<style scoped>
.simple {
    --ink: #2b2733;
    --muted: #5b5566;
    background: #fdfbf6;
    color: var(--ink);
    font-family: Nunito, "Segoe UI", system-ui, sans-serif;
    padding: 18px 22px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow: auto;
}

h2,
.big,
.name {
    font-family: Fredoka, Nunito, "Segoe UI", system-ui, sans-serif;
    font-weight: 600;
}

h2 {
    margin: 0;
    font-size: 20px;
}

.loading {
    padding: 40px;
    text-align: center;
    color: var(--muted);
}

.hint {
    font-size: 12px;
    color: var(--muted);
}

.block {
    display: block;
}

.sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}

.btn {
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    border: 2px solid var(--ink);
    background: #fff;
    color: var(--ink);
    border-radius: 12px;
    padding: 8px 14px;
    min-height: 40px;
    cursor: pointer;
}

.btn.yellow {
    background: #ffe8a3;
}

.btn.small {
    font-size: 13px;
    padding: 2px 10px;
    min-height: 30px;
}

.roll {
    font: inherit;
    font-weight: 800;
    border: none;
    background: none;
    color: var(--ink);
    cursor: pointer;
    padding: 0;
    text-align: inherit;
}

.roll:hover {
    text-decoration: underline;
}

.roll.light {
    font-weight: 600;
}

.head {
    display: flex;
    align-items: center;
    gap: 14px;
}

.avatar {
    width: 58px;
    height: 58px;
    flex: none;
    border-radius: 50%;
    background: #e7defa;
    border: 3px solid var(--ink);
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: Fredoka, Nunito, sans-serif;
    font-size: 26px;
    font-weight: 600;
}

.who {
    flex: 1;
    min-width: 0;
}

.name-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}

.name {
    font-size: 28px;
    border: none;
    border-bottom: 2px dashed transparent;
    background: transparent;
    color: var(--ink);
    width: 100%;
    padding: 0;
}

.name:hover,
.name:focus {
    border-bottom-color: #c9c3d0;
    outline: none;
}

.subtitle {
    font-size: 15px;
    font-weight: 600;
    color: var(--muted);
}

.pending {
    font: inherit;
    font-weight: 700;
    font-size: 14px;
    text-align: left;
    background: #fff4c2;
    border: 2px solid var(--ink);
    border-radius: 12px;
    padding: 8px 14px;
    cursor: pointer;
    color: var(--ink);
}

.tiles {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
}

.tiles > .tile {
    flex: 1 1 170px;
}

.tiles > .tile.health {
    flex: 1.6 1 250px;
}

.tile {
    border: 2px solid var(--ink);
    border-radius: 16px;
    padding: 10px 12px;
    display: flex;
    align-items: center;
    gap: 12px;
    background: #fff;
    font: inherit;
    color: var(--ink);
    text-align: left;
}

.tile.armor {
    background: #efe8fd;
}

.tile.health {
    background: #fde3e7;
}

.tile.init {
    background: #fff4c2;
}

.tile.speed {
    background: #dcefff;
}

.tile.inspiration {
    cursor: pointer;
}

.grow {
    flex: 1;
    min-width: 0;
}

.big {
    font-size: 30px;
    line-height: 1.05;
}

.of {
    font-size: 18px;
    color: var(--muted);
}

.unit {
    font-size: 16px;
}

.temp {
    font-family: Nunito, sans-serif;
    font-size: 12px;
    font-weight: 800;
    color: #2f6fa8;
    margin-left: 4px;
}

.label {
    font-size: 13px;
    font-weight: 800;
}

.hp-row {
    display: flex;
    gap: 6px;
    margin-top: 4px;
    align-items: center;
}

.amount {
    width: 48px;
    font: inherit;
    font-weight: 700;
    border: 2px solid var(--ink);
    border-radius: 8px;
    padding: 2px 4px;
    min-height: 26px;
}

.columns {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
    align-items: flex-start;
}

.col.abilities {
    flex: 0 1 280px;
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.col.skills {
    flex: 0 1 260px;
    background: #e3f1e6;
    border: 2px solid var(--ink);
    border-radius: 16px;
    padding: 12px 14px;
}

.col.right {
    flex: 1 1 380px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.ability-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
}

.ability {
    background: #fff;
    border: 2px solid var(--ink);
    border-radius: 14px;
    padding: 8px 10px;
    text-align: center;
}

.ability-name {
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 0.5px;
}

.ability-mod {
    font-family: Fredoka, Nunito, sans-serif;
    font-weight: 600;
    font-size: 28px;
    text-align: center;
}

.saves {
    background: #f3f0f8;
    border-radius: 12px;
    padding: 10px 12px;
}

.saves-title {
    font-weight: 800;
    font-size: 14px;
    margin-bottom: 6px;
}

.save-list {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 4px;
}

.save {
    font: inherit;
    font-size: 13px;
    border: none;
    background: none;
    text-align: left;
    color: var(--muted);
    cursor: pointer;
    padding: 2px 0;
}

.save.trained {
    color: var(--ink);
    font-weight: 700;
}

.row-between {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
}

.row-wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 6px 14px;
    font-size: 14px;
}

.small-title {
    font-family: Nunito, sans-serif;
    font-size: 14px;
    color: var(--muted);
}

.skill-list {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
}

.skill-list li {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;
    padding: 1px 0;
}

.dot {
    width: 14px;
    font-size: 12px;
    color: #2f7a46;
}

.skill-name {
    flex: 1;
}

.skill-name.trained {
    font-weight: 800;
}

.senses {
    margin-top: 8px;
    font-size: 13px;
    color: #3f5a46;
}

.card {
    background: #fff;
    border: 2px solid var(--ink);
    border-radius: 16px;
    padding: 12px 14px;
}

.card.spells {
    background: #fde9dd;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.attacks {
    width: 100%;
    border-collapse: collapse;
    font-size: 15px;
    margin-top: 4px;
}

.attacks th {
    text-align: left;
    font-size: 12px;
    color: var(--muted);
    font-weight: 800;
    text-transform: uppercase;
    padding-bottom: 4px;
}

.attacks td {
    padding: 3px 8px 3px 0;
}

.attack-name {
    font-weight: 700;
}

.slots {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 14px;
}

.slots-label {
    font-weight: 700;
}

.pip {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 2px solid var(--ink);
    background: #e8704f;
    cursor: pointer;
    padding: 0;
}

.pip.used {
    background: #fff;
}

.lists {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 10px;
}

.list {
    background: #fff;
    border-radius: 12px;
    padding: 8px 10px;
}

.list-title {
    font-size: 12px;
    font-weight: 800;
    color: #6b4a3d;
}

.list-title.done {
    color: #2f7a46;
}

.list-title.open {
    color: #b5462a;
}

.list-title.over {
    color: #9a5b00;
}

.list-names {
    font-size: 14px;
    line-height: 1.45;
}

.bonus {
    font-size: 13px;
}

.feature {
    font-size: 14px;
    line-height: 1.45;
    padding: 3px 0;
}

.feature summary {
    cursor: pointer;
}

.from {
    color: var(--muted);
    font-size: 12px;
}

.summary {
    color: var(--muted);
}

.feature[open] .summary {
    display: none;
}

.full {
    margin: 4px 0 6px 14px;
    white-space: pre-line;
}

.foot {
    text-align: center;
    font-size: 13px;
    color: var(--muted);
}
</style>
