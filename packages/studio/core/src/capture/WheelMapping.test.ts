import {describe, expect, it} from "vitest"
import {WheelMapping} from "./WheelMapping"

describe("WheelMapping", () => {
    it("maps the pitch wheel to ±200 cents and clamps", () => {
        expect(WheelMapping.pitchBendCents(1)).toBe(200)
        expect(WheelMapping.pitchBendCents(-1)).toBe(-200)
        expect(WheelMapping.pitchBendCents(0.5)).toBe(100)
        expect(WheelMapping.pitchBendCents(0)).toBe(0)
        expect(WheelMapping.pitchBendCents(4)).toBe(200)
    })
    it("maps CC1 to a unit modulation value", () => {
        expect(WheelMapping.modulationValue(0)).toBe(0)
        expect(WheelMapping.modulationValue(127)).toBe(1)
        expect(WheelMapping.modulationValue(64)).toBeCloseTo(0.504)
    })
    it("packs nested field paths into one override key", () => {
        expect(WheelMapping.packedKey([25])).toBe(25)
        expect(WheelMapping.packedKey([20, 4])).toBe(21 | (5 << 8))
        expect(WheelMapping.packedKey([40, 1, 4])).toBe(41 | (2 << 8) | (5 << 16))
    })
    it("splits a ±200 cent bend across sampler transpose + tune on top of the base", () => {
        const full = WheelMapping.splitBend(0, 0, 200, -12, 12)
        expect(full.transpose * 100 + full.tune).toBe(200)
        const down = WheelMapping.splitBend(0, 0, -200, -12, 12)
        expect(down.transpose * 100 + down.tune).toBe(-200)
        const based = WheelMapping.splitBend(3, 40, 150, -12, 12)
        expect(based.transpose * 100 + based.tune).toBe(3 * 100 + 40 + 150)
        expect(Math.abs(based.tune)).toBeLessThanOrEqual(100)
        const edge = WheelMapping.splitBend(0, 90, 40, -12, 12)
        expect(edge.transpose * 100 + edge.tune).toBe(130)
        const centre = WheelMapping.splitBend(-2, -30, 0, -12, 12)
        expect(centre.transpose * 100 + centre.tune).toBe(-230)
    })
    it("adds bend to a wide tune without exceeding its range", () => {
        expect(WheelMapping.tuneWithBend(10, 200)).toBe(210)
        expect(WheelMapping.tuneWithBend(1150, 200)).toBe(1200)
    })
    it("sweeps the sampler filter audibly with mod", () => {
        const low = WheelMapping.samplerMod(0)
        const high = WheelMapping.samplerMod(1)
        expect(low.filterType).toBe(2)
        expect(low.cutoff).toBeCloseTo(700)
        expect(high.cutoff).toBeCloseTo(19_000)
        expect(high.resonance).toBeGreaterThan(low.resonance)
    })
    it("drives Neon vibrato depth and floors its rate", () => {
        expect(WheelMapping.neonMod(1, 0, 0)).toEqual({depth: 35, rate: 28})
        expect(WheelMapping.neonMod(0.5, 40, 50)).toEqual({depth: 40, rate: 50})
    })
    it("opens the Vaporisateur filter and adds LFO tune with mod", () => {
        const mod = WheelMapping.vaporisateurMod(1, 1000, 0)
        expect(mod.cutoff).toBeGreaterThan(5000)
        expect(mod.lfoTune).toBeCloseTo(0.35)
        expect(WheelMapping.vaporisateurMod(1, 20_000, 0.5).cutoff).toBe(20_000)
    })
    it("drives Tubular pitch-mod depth with mod", () => {
        expect(WheelMapping.tubularMod(1, 0, 0)).toEqual({depth: 55, speed: 35})
        expect(WheelMapping.tubularMod(0, 20, 40)).toEqual({depth: 20, speed: 40})
    })
    it("sweeps Nano pan from the patch position", () => {
        expect(WheelMapping.nanoModPan(0, -0.4)).toBeCloseTo(-0.4)
        expect(WheelMapping.nanoModPan(1, -0.4)).toBeCloseTo(0.8)
    })
})
