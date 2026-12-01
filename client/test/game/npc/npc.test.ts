import { describe, expect, it } from "vitest";

import { rollFormula } from "../../../src/game/npc/dice";
import { abilityMod, healthState, signed } from "../../../src/game/npc/types";

describe("healthState", () => {
    it("names the health bands", () => {
        expect(healthState(10, 10)).toBe("healthy");
        expect(healthState(6, 10)).toBe("hurt");
        expect(healthState(5, 10)).toBe("bloodied");
        expect(healthState(3, 10)).toBe("bloodied");
        expect(healthState(2, 10)).toBe("critical");
        expect(healthState(0, 10)).toBe("down");
    });
});

describe("rollFormula", () => {
    it("stays within the dice range", () => {
        for (let i = 0; i < 200; i++) {
            const v = rollFormula("2d6+3")!;
            expect(v).toBeGreaterThanOrEqual(5);
            expect(v).toBeLessThanOrEqual(15);
        }
    });
    it("reads spaces and negative modifiers, never below 1", () => {
        for (let i = 0; i < 50; i++) expect(rollFormula("1d4 - 3")).toBeGreaterThanOrEqual(1);
    });
    it("rejects things it can't read", () => {
        expect(rollFormula("hello")).toBeUndefined();
        expect(rollFormula("1000d6")).toBeUndefined();
    });
});

describe("ability helpers", () => {
    it("works out modifiers", () => {
        expect(abilityMod(10)).toBe(0);
        expect(abilityMod(15)).toBe(2);
        expect(abilityMod(8)).toBe(-1);
        expect(signed(2)).toBe("+2");
        expect(signed(-1)).toBe("-1");
    });
});
