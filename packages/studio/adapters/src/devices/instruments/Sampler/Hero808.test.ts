import {describe, expect, it} from "vitest"
import {Hero808} from "./Hero808"

// kit pieces as the tier renders them: noise voices get 2 round-robins, tonal 1
const Kit: ReadonlyArray<readonly [string, number, number]> = [
    ["kick-punch", 35, 1], ["kick", 36, 1], ["rimshot", 37, 1], ["snare", 38, 2],
    ["clap", 39, 2], ["snare-electric", 40, 2], ["closed-hat", 42, 2], ["pedal-hat", 44, 2],
    ["low-tom", 45, 2], ["open-hat", 46, 2], ["mid-tom", 47, 2], ["crash", 49, 2],
    ["high-tom", 50, 2], ["ride", 51, 2], ["cowbell", 56, 1], ["conga-high", 62, 1],
    ["conga-mid", 63, 1], ["conga-low", 64, 1], ["maracas", 70, 2], ["claves", 75, 1]
]
const manifest = (): Hero808.Manifest => {
    const files: Array<Hero808.TierFile> = []
    for (const [piece, note, roundRobins] of Kit) {
        for (let layer = 0; layer < 3; layer++) {
            for (let rr = 1; rr <= roundRobins; rr++) {
                files.push({kind: "kit", piece, note, layer, rr, flavour: "kit", decay: "kit",
                    file: `kit-${piece}-l${layer}-rr${rr}.opus`, bytes: 100})
            }
        }
    }
    for (let note = 29; note <= 53; note++) {
        for (const decay of ["short", "long"]) {
            for (const flavour of ["clean", "saturated"]) {
                files.push({kind: "bass", piece: "808-bass", note, layer: 1, rr: 1, flavour, decay,
                    file: `bass-${note}-${decay}-${flavour}.opus`, bytes: 100})
            }
        }
    }
    return {name: "Hero 808", credit: Hero808.Credit, license: "CC0",
        totalBytes: files.length * 100, files}
}
const allLoaded = (tier: Hero808.Manifest, kind: Hero808.Kind): Set<string> =>
    new Set(Hero808.loadOrder(tier, kind).map(file => file.file))

describe("Hero808", () => {
    it("loads core pads at the middle layer first", () => {
        const ordered = Hero808.loadOrder(manifest(), "kit")
        expect(ordered.slice(0, 7).every(file => file.layer === 1 && file.rr === 1)).toBe(true)
        expect(ordered.slice(0, 7).map(file => file.piece)).toContain("kick")
        expect(ordered.slice(0, 7).map(file => file.piece)).toContain("snare")
    })
    it("zones every GM pad at every velocity, one-shot, no key tracking", () => {
        const tier = manifest()
        const instrument = Hero808.instrument(tier, allLoaded(tier, "kit"), "kit")
        for (const [, note, roundRobins] of Kit) {
            for (const velocity of [1, 52, 53, 96, 97, 127]) {
                const hits = instrument.zones.filter(zone => zone.keyLow === note
                    && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)
                expect(hits.length, `note ${note} velocity ${velocity}`).toBe(roundRobins)
            }
        }
        expect(instrument.zones.every(zone => zone.oneShot && zone.keyTrack === 0)).toBe(true)
    })
    it("chokes the hats together and round-robins the kit", () => {
        const tier = manifest()
        const instrument = Hero808.instrument(tier, allLoaded(tier, "kit"), "kit")
        const chokeOf = (piece: string): number =>
            instrument.groups.find(group => group.label === piece)?.choke ?? -1
        expect(chokeOf("closed-hat")).toBe(1)
        expect(chokeOf("open-hat")).toBe(1)
        expect(chokeOf("pedal-hat")).toBe(1)
        expect(chokeOf("kick")).toBe(0)
        expect(instrument.groups.every(group => group.roundRobin === 1)).toBe(true)
    })
    it("bass is chromatic 29-53, saturated long only, mono choke, gated release", () => {
        const tier = manifest()
        const ordered = Hero808.loadOrder(tier, "bass")
        expect(ordered.length).toBe(25)
        expect(ordered.every(file => file.flavour === "saturated" && file.decay === "long")).toBe(true)
        const instrument = Hero808.instrument(tier, allLoaded(tier, "bass"), "bass")
        expect(instrument.zones.map(zone => zone.keyLow))
            .toEqual(Array.from({length: 25}, (_, index) => 29 + index))
        expect(instrument.zones.every(zone => !zone.oneShot && zone.keyTrack === 0
            && zone.velocityLow === 1 && zone.velocityHigh === 127)).toBe(true)
        expect(instrument.groups).toEqual([{label: "808-bass", roundRobin: 0, choke: 1, trigger: 0}])
        expect(instrument.envelope?.release).toBe(0.06)
    })
    it("a partly loaded kit still covers every velocity on loaded pads", () => {
        const tier = manifest()
        const core = new Set(Hero808.loadOrder(tier, "kit").slice(0, 7).map(file => file.file))
        const instrument = Hero808.instrument(tier, core, "kit")
        expect(instrument.zones.length).toBe(7)
        expect(instrument.zones.every(zone => zone.velocityLow === 1 && zone.velocityHigh === 127)).toBe(true)
    })
})
