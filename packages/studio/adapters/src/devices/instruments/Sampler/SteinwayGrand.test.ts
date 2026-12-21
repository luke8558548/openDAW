import {describe, expect, it} from "vitest"
import {SteinwayGrand} from "./SteinwayGrand"

const manifest = (): SteinwayGrand.Manifest => {
    const files: Array<SteinwayGrand.TierFile> = []
    for (let root = 22; root <= 104; root += 2) {
        for (const layer of [2, 3, 4]) {
            files.push({kind: "note", root, layer, file: `n${root}v${layer}.opus`, bytes: 100})
        }
        if (root <= 86) {files.push({kind: "release", root, layer: 0, file: `rel${root}.opus`, bytes: 10})}
    }
    return {name: SteinwayGrand.Name, credit: SteinwayGrand.Credit, license: "CC0",
        totalBytes: files.reduce((sum, file) => sum + file.bytes, 0), files}
}

describe("SteinwayGrand", () => {
    it("loads the medium layer first, middle-out, so the keyboard plays early", () => {
        const ordered = SteinwayGrand.loadOrder(manifest())
        expect(ordered.slice(0, 42).every(file => file.kind === "note" && file.layer === 3)).toBe(true)
        expect(Math.abs(ordered[0].root - 60)).toBeLessThanOrEqual(2)
        expect(ordered.at(-1)?.kind).toBe("release")
    })
    it("covers every piano key at every velocity with three layers", () => {
        const tier = manifest()
        const instrument = SteinwayGrand.instrument(tier, new Set(tier.files.map(file => file.file)))
        const notes = instrument.zones.filter(zone => zone.group === 0)
        for (let key = 21; key <= 108; key++) {
            for (const velocity of [1, 42, 43, 90, 91, 127]) {
                const hits = notes.filter(zone => key >= zone.keyLow && key <= zone.keyHigh
                    && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)
                expect(hits.length, `key ${key} velocity ${velocity}`).toBe(1)
            }
        }
    })
    it("rebuilds dynamics the normalized source flattened, soft layer quietest", () => {
        const tier = manifest()
        const instrument = SteinwayGrand.instrument(tier, new Set(tier.files.map(file => file.file)))
        const gainAt = (velocity: number): number => instrument.zones
            .find(zone => zone.group === 0 && zone.rootKey === 60
                && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)?.gain ?? 99
        expect(gainAt(20)).toBeLessThan(gainAt(60))
        expect(gainAt(60)).toBeLessThan(gainAt(110))
    })
    it("puts key releases on the release trigger, lifted from their faint source level", () => {
        const tier = manifest()
        const instrument = SteinwayGrand.instrument(tier, new Set(tier.files.map(file => file.file)))
        expect(instrument.groups[1].trigger).toBe(1)
        const releases = instrument.zones.filter(zone => zone.group === 1)
        expect(releases.length).toBe(33)
        expect(releases.every(zone => zone.oneShot && zone.gain > 0)).toBe(true)
    })
    it("a partial load (medium layer only) still zones the whole keyboard", () => {
        const tier = manifest()
        const loaded = new Set(tier.files.filter(file => file.layer === 3).map(file => file.file))
        const instrument = SteinwayGrand.instrument(tier, loaded)
        expect(instrument.zones.length).toBe(42)
        expect(Math.min(...instrument.zones.map(zone => zone.keyLow))).toBe(21)
        expect(Math.max(...instrument.zones.map(zone => zone.keyHigh))).toBe(108)
        expect(instrument.zones.every(zone => zone.velocityLow === 1 && zone.velocityHigh === 127)).toBe(true)
    })
})
