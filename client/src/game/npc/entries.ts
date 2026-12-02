// Turning stat block entries to and from plain text (for editing), and picking out attack numbers.
import type { StatEntry } from "./types";

/** Finds the attack bonus and damage dice in an entry's text ("Attack Roll: +4 … Hit: 5 (1d6 + 2)"). */
export function parseAttack(desc: string): Pick<StatEntry, "hit" | "dmg"> {
    const out: Pick<StatEntry, "hit" | "dmg"> = {};
    const hit = /Attack Roll:\s*([+-]\s*\d+)/i.exec(desc) ?? /([+-]\d+)\s+to hit/i.exec(desc);
    if (hit !== null) out.hit = Number(hit[1]!.replaceAll(" ", ""));
    const dmg = [...desc.matchAll(/\((\d+d\d+(?:\s*[+-]\s*\d+)?)\)/gi)].map((m) => m[1]!.replaceAll(" ", ""));
    if (dmg.length > 0) out.dmg = dmg;
    return out;
}

/** "Name. Description" paragraphs, separated by blank lines. */
export function entriesToText(entries: StatEntry[] | undefined): string {
    return (entries ?? []).map((e) => `${e.name}. ${e.desc}`).join("\n\n");
}

export function textToEntries(text: string): StatEntry[] {
    return text
        .split(/\n\s*\n/)
        .map((block) => block.trim())
        .filter((block) => block !== "")
        .map((block) => {
            const dot = block.indexOf(". ");
            const name = dot > 0 && dot < 60 ? block.slice(0, dot) : block.split(/\s+/).slice(0, 3).join(" ");
            const desc = dot > 0 && dot < 60 ? block.slice(dot + 2).trim() : block;
            return { name, desc, ...parseAttack(desc) };
        });
}
