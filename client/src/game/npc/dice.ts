// Small dice helpers for NPCs (rolling hit points; the full dice roller is a separate system).

/** Rolls an expression like "3d6", "2d10+4" or "4d8 - 2". Returns undefined when it can't be read. */
export function rollFormula(formula: string): number | undefined {
    const clean = formula.replaceAll(" ", "");
    const m = /^(\d+)d(\d+)([+-]\d+)?$/i.exec(clean);
    if (m === null) return undefined;
    const count = Number(m[1]);
    const sides = Number(m[2]);
    if (count < 1 || count > 100 || sides < 1 || sides > 1000) return undefined;
    let total = Number(m[3] ?? 0);
    for (let i = 0; i < count; i++) total += 1 + Math.floor(Math.random() * sides);
    return Math.max(1, total);
}
