import {describe, expect, it} from "vitest"
import {SalamanderGrand} from "./SalamanderGrand"

const manifest = (): SalamanderGrand.Manifest => {
    const files: Array<SalamanderGrand.TierFile> = []
    for (let root = 21; root <= 108; root += 3) {
        for (const layer of [2, 5, 8, 11, 14, 16]) {
            files.push({kind: "note", root, layer, file: `n${root}v${layer}.opus`, bytes: 100})
        }
        if (root <= 87) {files.push({kind: "release", root, layer: 0, file: `rel${root}.opus`, bytes: 10})}
        if (root <= 87) {files.push({kind: "resonance", root, layer: 0, file: `harm${root}.opus`, bytes: 10})}
    }
    return {name: SalamanderGrand.Name, credit: SalamanderGrand.Credit, license: "CC BY 3.0",
        totalBytes: files.reduce((sum, file) => sum + file.bytes, 0), files}
}

describe("SalamanderGrand", () => {
    it("loads the medium layer first, middle-out, so the keyboard plays early", () => {
        const ordered = SalamanderGrand.loadOrder(manifest())
        expect(ordered.slice(0, 30).every(file => file.kind === "note" && file.layer === 8)).toBe(true)
        expect(Math.abs(ordered[0].root - 60)).toBeLessThanOrEqual(3)
        expect(ordered.at(-1)?.kind).toBe("resonance")
    })
    it("covers every piano key at every velocity with six layers", () => {
        const tier = manifest()
        const instrument = SalamanderGrand.instrument(tier, new Set(tier.files.map(file => file.file)))
        const notes = instrument.zones.filter(zone => zone.group === 0)
        for (let key = 21; key <= 108; key++) {
            for (const velocity of [1, 21, 22, 42, 43, 63, 64, 84, 85, 106, 107, 127]) {
                const hits = notes.filter(zone => key >= zone.keyLow && key <= zone.keyHigh
                    && velocity >= zone.velocityLow && velocity <= zone.velocityHigh)
                expect(hits.length, `key ${key} velocity ${velocity}`).toBe(1)
            }
        }
    })
    it("puts hammer noise and resonance on the release trigger, quiet", () => {
        const tier = manifest()
        const instrument = SalamanderGrand.instrument(tier, new Set(tier.files.map(file => file.file)))
        expect(instrument.groups[1].trigger).toBe(1)
        const releases = instrument.zones.filter(zone => zone.group === 1)
        expect(releases.length).toBe(46)
        expect(releases.every(zone => zone.oneShot)).toBe(true)
        expect(Math.min(...releases.map(zone => zone.gain))).toBe(-18.0)
    })
    it("a partial load (medium layer only) still zones the whole keyboard", () => {
        const tier = manifest()
        const loaded = new Set(tier.files.filter(file => file.layer === 8).map(file => file.file))
        const instrument = SalamanderGrand.instrument(tier, loaded)
        expect(instrument.zones.length).toBe(30)
        expect(Math.min(...instrument.zones.map(zone => zone.keyLow))).toBe(21)
        expect(Math.max(...instrument.zones.map(zone => zone.keyHigh))).toBe(108)
        expect(instrument.zones.every(zone => zone.velocityLow === 1 && zone.velocityHigh === 127)).toBe(true)
    })
    it("rings long: sustain full, damper release over a second", () => {
        const tier = manifest()
        const {envelope} = SalamanderGrand.instrument(tier, new Set())
        expect(envelope?.sustain).toBe(1.0)
        expect(envelope?.release).toBeGreaterThan(1.0)
    })
})
