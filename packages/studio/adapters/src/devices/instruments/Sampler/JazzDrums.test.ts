import {describe, expect, it} from "vitest"
import {JazzDrums} from "./JazzDrums"

// layers per piece as the tier records them: some pieces have only 3 bands,
// the tambourine shakes have no velocity bands at all
const Pieces: ReadonlyArray<readonly [string, number, ReadonlyArray<number>]> = [
    ["kick", 36, [0, 1, 2, 3]], ["sidestick", 37, [0, 1, 2, 3]], ["snare", 38, [0, 1, 2, 3]],
    ["rimshot", 40, [0, 1, 2, 3]], ["closed-hat", 42, [0, 1, 2, 3]], ["pedal-hat", 44, [0, 1, 3]],
    ["low-tom", 45, [0, 1, 2, 3]], ["open-hat", 46, [0, 1, 2, 3]], ["mid-tom", 47, [0, 1, 2, 3]],
    ["crash", 49, [0, 1, 3]], ["high-tom", 50, [0, 1, 2, 3]], ["ride", 51, [0, 1, 3]],
    ["ride-bell", 53, [0, 1, 3]], ["tambourine", 54, [0]], ["splash", 55, [0, 1, 2, 3]],
    ["cowbell", 56, [0, 1, 3]], ["sizzle-crash", 57, [0, 1, 3]], ["flat-ride", 59, [0, 1, 3]]
]
const manifest = (): JazzDrums.Manifest => {
    const files: Array<JazzDrums.TierFile> = []
    for (const [piece, note, layers] of Pieces) {
        for (const layer of layers) {
            for (let rr = 1; rr <= 2; rr++) {
                files.push({piece, note, layer, rr, file: `${piece}-l${layer}-rr${rr}.opus`, bytes: 100})
            }
        }
    }
    return {name: JazzDrums.Name, credit: JazzDrums.Credit, license: "CC0",
        totalBytes: files.reduce((sum, file) => sum + file.bytes, 0), files}
}

describe("JazzDrums", () => {
    it("loads kick, snare, hats and ride first", () => {
        const ordered = JazzDrums.loadOrder(manifest())
        const core = ordered.filter(file =>
            ["kick", "snare", "closed-hat", "open-hat", "ride"].includes(file.piece)).length
        expect(ordered.slice(0, core).every(file =>
            ["kick", "snare", "closed-hat", "open-hat", "ride"].includes(file.piece))).toBe(true)
    })
    it("zones every pad note at every velocity, one-shot, no key tracking", () => {
        const tier = manifest()
        const instrument = JazzDrums.instrument(tier, new Set(tier.files.map(file => file.file)))
        for (const [, note] of Pieces) {
            for (const velocity of [1, 31, 32, 63, 64, 95, 96, 127]) {
                const hits = instrument.zones.filter(zone => zone.keyLow === note
                    && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)
                expect(hits.length, `note ${note} velocity ${velocity}`).toBe(2)
            }
        }
        expect(instrument.zones.every(zone => zone.oneShot && zone.keyTrack === 0)).toBe(true)
    })
    it("round-robins every piece and chokes the hats together", () => {
        const tier = manifest()
        const instrument = JazzDrums.instrument(tier, new Set(tier.files.map(file => file.file)))
        expect(instrument.groups.every(group => group.roundRobin === 1)).toBe(true)
        const chokeOf = (piece: string): number =>
            instrument.groups.find(group => group.label === piece)?.choke ?? -1
        expect(chokeOf("closed-hat")).toBe(1)
        expect(chokeOf("open-hat")).toBe(1)
        expect(chokeOf("pedal-hat")).toBe(1)
        expect(chokeOf("ride")).toBe(0)
    })
    it("soft layers get gain back so ghost notes still speak", () => {
        const tier = manifest()
        const instrument = JazzDrums.instrument(tier, new Set(tier.files.map(file => file.file)))
        const gainAt = (velocity: number): number => instrument.zones
            .find(zone => zone.keyLow === 38 && zone.sequence === 1
                && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)?.gain ?? -99
        expect(gainAt(16)).toBeGreaterThan(gainAt(112))
    })
})
