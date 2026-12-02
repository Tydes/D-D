import { beforeEach, describe, expect, it, vi } from "vitest";

// Only the Map Builder history handler is needed to see what undo/redo does with a group
const applied: string[] = [];
vi.mock("../../../src/game/mapBuilder", () => ({
    mapBuilderSystem: {
        applyHistory: (op: { floor: string }, direction: string) => applied.push(`${direction}:${op.floor}`),
    },
}));

const { addOperation, asOneUndoStep, clearUndoStacks, endUndoGroup, redoOperation, startUndoGroup, undoOperation } =
    await import("../../../src/game/operations/undo");

function op(floor: string): Parameters<typeof addOperation>[0] {
    return { type: "mapbuilder", floor, cells: [], edges: [] };
}

describe("undo groups", () => {
    beforeEach(() => {
        clearUndoStacks();
        applied.length = 0;
    });

    it("undoes a group in one step, in reverse order, and redoes it in order", async () => {
        startUndoGroup();
        addOperation(op("a"));
        addOperation(op("b"));
        endUndoGroup();
        await undoOperation();
        expect(applied).toEqual(["undo:b", "undo:a"]);
        applied.length = 0;
        await redoOperation();
        expect(applied).toEqual(["redo:a", "redo:b"]);
    });

    it("leaves single operations as they are and ignores empty groups", async () => {
        await asOneUndoStep(() => addOperation(op("only")));
        startUndoGroup();
        endUndoGroup();
        await undoOperation();
        expect(applied).toEqual(["undo:only"]);
        applied.length = 0;
        await undoOperation();
        expect(applied).toEqual([]);
    });

    it("nests: only the outermost group becomes a step", async () => {
        await asOneUndoStep(async () => {
            addOperation(op("1"));
            await asOneUndoStep(() => addOperation(op("2")));
        });
        await undoOperation();
        expect(applied).toEqual(["undo:2", "undo:1"]);
    });
});
