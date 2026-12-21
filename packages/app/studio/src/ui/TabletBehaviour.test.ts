import {describe, expect, it} from "vitest"
import {TabletBehaviour} from "./TabletBehaviour"

describe("tablet behaviour (Luke pass 53)", () => {
    it("pads are 12, 4 across 3 down, GM drum notes", () => {
        expect(TabletBehaviour.DrumPads).toHaveLength(12)
        expect(TabletBehaviour.DrumPads.length / TabletBehaviour.padColumns).toBe(3)
        expect(Object.fromEntries(TabletBehaviour.DrumPads)).toMatchObject({Kick: 36, Snare: 38, "Closed Hat": 42})
    })
    it("pad routing arms the drum track, not the focused piano", () => {
        expect(TabletBehaviour.padTargetIndex(["Salamander Piano", "Big Rusty Drums"], 0, 0)).toBe(1)
        expect(TabletBehaviour.padTargetIndex(["808 Kit", "Piano"], 1, 1)).toBe(0)
        expect(TabletBehaviour.padTargetIndex(["Piano"], 0, -1)).toBe(0)
        expect(TabletBehaviour.padTargetIndex([], -1, -1)).toBe(-1)
    })
    it("library tap selects only on touch, Add and Sample load", () => {
        expect(TabletBehaviour.libraryAction(true, "tap")).toBe("select")
        expect(TabletBehaviour.libraryAction(true, "add")).toBe("load")
        expect(TabletBehaviour.libraryAction(true, "sample")).toBe("load")
        expect(TabletBehaviour.libraryAction(false, "tap")).toBe("load")
    })
    it("zoom in/out are reciprocal-ish fine steps", () => {
        expect(TabletBehaviour.zoomScale("in")).toBeGreaterThan(1)
        expect(TabletBehaviour.zoomScale("out")).toBeLessThan(1)
        expect(TabletBehaviour.zoomScale("in") * TabletBehaviour.zoomScale("out")).toBeCloseTo(1)
    })
    it("tuner uses whole width, EQ tap opens inspector, strip menu complete", () => {
        expect(TabletBehaviour.tunerFullWidth(1400)).toBe(1368)
        expect(TabletBehaviour.eqOpenAction(true)).toBe("inspector-and-reveal")
        expect(TabletBehaviour.eqOpenAction(false)).toBe("inspector")
        expect(TabletBehaviour.stripMenuOptions).toContain("Studio Channel Strip")
        expect(TabletBehaviour.stripMenuOptions).toHaveLength(10)
    })
})
