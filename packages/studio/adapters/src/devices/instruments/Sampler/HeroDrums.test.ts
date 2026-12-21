import {describe, expect, it} from "vitest"
import {HeroDrums} from "./HeroDrums"

const Pieces: ReadonlyArray<readonly [string, number]> = [
    ["kick", 36], ["sidestick", 37], ["snare", 38], ["closed-hat", 42], ["pedal-hat", 44],
    ["low-tom", 45], ["open-hat", 46], ["mid-tom", 47], ["crash", 49], ["high-tom", 50],
    ["ride", 51], ["ride-bell", 53]
]
const manifest = (): HeroDrums.Manifest => {
    const files: Array<HeroDrums.TierFile> = []
    for (const [piece, note] of Pieces) {
        for (let layer = 0; layer < 3; layer++) {
            for (let rr = 1; rr <= 2; rr++) {
                files.push({piece, note, layer, rr, file: `${piece}-l${layer}-rr${rr}.opus`, bytes: 100})
            }
        }
    }
    return {name: HeroDrums.Name, credit: HeroDrums.Credit, license: "CC0",
        totalBytes: files.reduce((sum, file) => sum + file.bytes, 0), files}
}

describe("HeroDrums", () => {
    it("loads kick, snare and hats first", () => {
        const ordered = HeroDrums.loadOrder(manifest())
        expect(ordered.slice(0, 24).every(file =>
            ["kick", "snare", "closed-hat", "open-hat"].includes(file.piece))).toBe(true)
    })
    it("zones every pad note at every velocity, one-shot, no key tracking", () => {
        const tier = manifest()
        const instrument = HeroDrums.instrument(tier, new Set(tier.files.map(file => file.file)))
        for (const [, note] of Pieces) {
            for (const velocity of [1, 46, 47, 94, 95, 127]) {
                const hits = instrument.zones.filter(zone => zone.keyLow === note
                    && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)
                expect(hits.length, `note ${note} velocity ${velocity}`).toBe(2)
            }
        }
        expect(instrument.zones.every(zone => zone.oneShot && zone.keyTrack === 0)).toBe(true)
    })
    it("round-robins every piece and chokes the hats together", () => {
        const tier = manifest()
        const instrument = HeroDrums.instrument(tier, new Set(tier.files.map(file => file.file)))
        expect(instrument.groups.every(group => group.roundRobin === 1)).toBe(true)
        const chokeOf = (piece: string): number =>
            instrument.groups.find(group => group.label === piece)?.choke ?? -1
        expect(chokeOf("closed-hat")).toBe(1)
        expect(chokeOf("open-hat")).toBe(1)
        expect(chokeOf("kick")).toBe(0)
    })
})
