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

describe("pass 54-57 vst windows, arrangement, logic, smart tempo", () => {
    it("plugin window kind + presets per instrument", () => {
        expect(TabletBehaviour.pluginWindowKind("Surge XT")).toBe("wclap")
        expect(TabletBehaviour.pluginWindowKind("Salamander Piano")).toBe("sampled")
        expect(TabletBehaviour.presetsFor("Steinway Piano")).toContain("Concert")
        expect(TabletBehaviour.presetsFor("808 Kit")).toHaveLength(4)
        expect(TabletBehaviour.windowControls).toEqual(["Tone", "Space", "Pedal", "Velocity"])
        expect(TabletBehaviour.sendTargets).toContain("Reverb Bus")
    })
    it("arrangement swap moves sections and shifts regions", () => {
        const sections = [{label: "Verse", from: 0, to: 3840}, {label: "Chorus", from: 3840, to: 7680}]
        const swapped = TabletBehaviour.swapSections(sections, 0)
        expect(swapped.map(s => s.label)).toEqual(["Chorus", "Verse"])
        expect(TabletBehaviour.sectionShift(sections, 0, 100)).toBe(3840)
        expect(TabletBehaviour.sectionShift(sections, 0, 4000)).toBe(-3840)
        expect(TabletBehaviour.swapSections(sections, 5)).toBe(sections)
    })
    it("logic import/export file kinds preserved", () => {
        expect(TabletBehaviour.logicFileKind("Piano.wav")).toBe("audio")
        expect(TabletBehaviour.logicFileKind("Keys.MIDI")).toBe("midi")
        expect(TabletBehaviour.logicFileKind("notes.txt")).toBe("ignore")
    })
    it("smart tempo: filename wins, median detected, half/double folded", () => {
        expect(TabletBehaviour.smartBpm(["Song 120 BPM Piano.wav"], [90])).toBe(120)
        expect(TabletBehaviour.smartBpm(["Piano.wav", "Drums.wav"], [72, 74, 73])).toBe(73)
        expect(TabletBehaviour.smartBpm(["Piano.wav"], [240])).toBe(120)
        expect(TabletBehaviour.smartBpm(["Piano.wav"], [])).toBe(0)
        expect(TabletBehaviour.keyFromName("Worship G major Piano.wav")?.label).toBe("G major")
        expect(TabletBehaviour.keyFromName("Beat Am Drums.wav")?.root).toBe(9)
        expect(TabletBehaviour.keyFromName("Piano.wav")).toBeUndefined()
    })
})

describe("deep-test bug fixes", () => {
    it("zoom in/out opposite signs", () => {
        expect(TabletBehaviour.zoomDelta("in")).toBeLessThan(0)
        expect(TabletBehaviour.zoomDelta("out")).toBeGreaterThan(0)
    })
    it("volume lane dB scaling round-trips", () => {
        expect(TabletBehaviour.volumeLaneToDb(0)).toBe(-30)
        expect(TabletBehaviour.volumeLaneToDb(1)).toBe(6)
        expect(TabletBehaviour.volumeDbToLane(0)).toBeCloseTo(30 / 36)
        expect(TabletBehaviour.volumeDbToLane(TabletBehaviour.volumeLaneToDb(0.5))).toBeCloseTo(0.5)
    })
})
