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
        expect(TabletBehaviour.windowControls).toEqual(["Tone", "Space", "Velocity"])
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
        const manifest = TabletBehaviour.parseLukedawManifest(JSON.stringify({format: "tabletdaw-import/2",
            project: "Demo Song", tempo: 72, revision: "rev-1", tracks: [{id: "piano", name: "Piano",
                kind: "midi", colour: "#7ac74f", volume: 0.708, pan: -0.15, mute: false, solo: false,
                stem: "stems/piano.wav", midi: "midi/piano.mid"}]}))
        expect(manifest?.tracks[0].name).toBe("Piano")
        expect(TabletBehaviour.gainDbFromLinear(0.708)).toBeCloseTo(-3, 0)
        expect(TabletBehaviour.parseLukedawManifest("{}")).toBeUndefined()
        const bad = TabletBehaviour.parseLukedawManifest(JSON.stringify({format: "tabletdaw-import/2",
            tempo: "fast", tracks: [{id: "x", name: "X", volume: "loud", pan: "left", stem: "stems/x.flac"}]}))
        expect(bad?.tempo).toBe(0); expect(bad?.tracks[0].volume).toBe(1); expect(bad?.tracks[0].pan).toBe(0)
        const plan = TabletBehaviour.lukedawImportPlan([
            {id: "a", name: "Piano", kind: "midi", colour: "", volume: 1, pan: 0, mute: false, solo: false,
                stem: "stems/piano.flac", midi: "midi/piano.mid", startBar: 1},
            {id: "b", name: "Piano", kind: "audio", colour: "", volume: 1, pan: 0, mute: false, solo: false,
                stem: "stems/p2.wav", midi: null, startBar: 5}])
        expect(plan[0].stemName).toBe("Piano.flac")
        expect(plan[0].midiName).toBe("Piano (MIDI).mid"); expect(plan[0].midiMuted).toBe(true)
        expect(plan[1].stemName).toBe("Piano 2.wav"); expect(plan[1].midiName).toBeNull()
        const clash = TabletBehaviour.lukedawImportPlan(["Piano", "Piano", "Piano 2", "Piano (MIDI)"]
            .map((name, index) => ({id: String(index), name, kind: "audio", colour: "", volume: 1, pan: 0,
                mute: false, solo: false, stem: "stems/x.wav", midi: index === 0 ? "midi/x.mid" : null, startBar: 1})))
        expect(new Set(clash.map(entry => entry.stemName)).size).toBe(4)
        expect(clash.map(entry => entry.stemName)).not.toContain("Piano (MIDI).wav")
        const rich = TabletBehaviour.parseLukedawManifest(JSON.stringify({format: "tabletdaw-import/2",
            tempo: 72, markers: [{name: "Intro", bar: 1, colour: "#4d8966"}, {label: "Chorus", bar: 17}, {bad: true}],
            tracks: [{id: "v", name: "Vocal", volume: null, pan: "", stem: "stems/take..2.wav",
                midi: null, startBar: 5}]}))
        expect(rich?.markers).toEqual([{label: "Intro", bar: 1, colour: "#4d8966"}, {label: "Chorus", bar: 17, colour: ""}])
        expect(TabletBehaviour.hueFromColour("#7ac74f")).toBe(99)
        expect(TabletBehaviour.hueFromColour("#e0a458")).toBe(34)
        expect(TabletBehaviour.hueFromColour("")).toBeUndefined()
        expect(rich?.tracks[0].volume).toBe(1); expect(rich?.tracks[0].startBar).toBe(5)
        const orderPlan = TabletBehaviour.lukedawImportPlan([
            {id: "p", name: "Piano", kind: "midi", colour: "", volume: 1, pan: 0, mute: false, solo: false,
                stem: "stems/p.wav", midi: "midi/p.mid", startBar: 5},
            {id: "v", name: "Vocal", kind: "audio", colour: "", volume: 1, pan: 0, mute: false, solo: false,
                stem: "stems/v.wav", midi: null, startBar: 1}])
        const created = [{entry: orderPlan[0], midi: false, value: "Piano stem"},
            {entry: orderPlan[1], midi: false, value: "Vocal stem"},
            {entry: orderPlan[0], midi: true, value: "Piano (MIDI)"},
            {entry: undefined, midi: false, value: "Extra"}]
        expect(TabletBehaviour.lukedawOrder(orderPlan, created))
            .toEqual(["Piano stem", "Piano (MIDI)", "Vocal stem", "Extra"])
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

describe("pass 59 fretboard, feel search, chop, stutter, help, motion", () => {
    it("fretboard is standard tuning, high e on top, frets raise pitch", () => {
        expect(TabletBehaviour.FretboardStrings.map(([, pitch]) => pitch))
            .toEqual([64, 59, 55, 50, 45, 40])
        expect(TabletBehaviour.fretPitch(5, 0)).toBe(40)
        expect(TabletBehaviour.fretPitch(5, 12)).toBe(52)
        expect(TabletBehaviour.fretPitch(0, 3)).toBe(67)
        expect(TabletBehaviour.noteName(60)).toBe("C4")
        expect(TabletBehaviour.noteName(40)).toBe("E2")
        expect(TabletBehaviour.fretPitch(99, 99)).toBe(52)
    })
    it("scale dots follow the song key, root is ringed", () => {
        expect(TabletBehaviour.inScale(67, 7, false)).toBe(true)
        expect(TabletBehaviour.inScale(65, 7, false)).toBe(false)
        expect(TabletBehaviour.inScale(69, 9, true)).toBe(true)
        expect(TabletBehaviour.isRootNote(55, 7)).toBe(true)
        expect(TabletBehaviour.isRootNote(56, 7)).toBe(false)
    })
    it("strum goes low to high, skips muted strings, staggers", () => {
        const plan = TabletBehaviour.strumPlan([0, -1, 2, 2, 0, 0])
        expect(plan.map(step => step.pitch)).toEqual([40, 52, 57, 59, 64])
        expect(plan.map(step => step.delayMs)).toEqual([0, 45, 90, 135, 180])
    })
    it("feel words find sounds by vibe, plain words still work", () => {
        expect(TabletBehaviour.FeelChips).toContain("Worship")
        expect(TabletBehaviour.feelMatches("Salamander Grand Piano", "warm")).toBe(true)
        expect(TabletBehaviour.feelMatches("Surge XT pad", "worship")).toBe(true)
        expect(TabletBehaviour.feelMatches("808 Kit", "punchy")).toBe(true)
        expect(TabletBehaviour.feelMatches("Neon synth", "bright")).toBe(true)
        expect(TabletBehaviour.feelMatches("Neon synth", "warm")).toBe(false)
        expect(TabletBehaviour.feelMatches("Anything", "")).toBe(true)
        expect(TabletBehaviour.feelMatches("Warm upright piano", "soft piano")).toBe(true)
        expect(TabletBehaviour.feelScore("warm felt upright", "warm"))
            .toBeGreaterThan(TabletBehaviour.feelScore("warm keys", "warm"))
    })
    it("chop plan slices equally, labels pads in order, refuses tiny regions", () => {
        const plan = TabletBehaviour.chopPlan(960, 3840, 8)
        expect(plan).toHaveLength(8)
        expect(plan[0]).toMatchObject({position: 960, duration: 480, label: "Slice 1"})
        expect(plan[7].position + plan[7].duration).toBe(4800)
        expect(TabletBehaviour.chopPlan(0, 100, 8)).toEqual([])
        expect(TabletBehaviour.chopBoundaries(0, 3840, 99)).toHaveLength(15)
    })
    it("stutter repeats the first 16th across at most one bar, shaped", () => {
        const plan = TabletBehaviour.stutterPlan(3840)
        expect(plan).toHaveLength(16)
        expect(plan[0]).toMatchObject({offset: 0, gainDb: 0, velocityScale: 1})
        expect(plan[15].offset).toBe(3600)
        expect(plan[15].velocityScale).toBeCloseTo(1)
        expect(TabletBehaviour.stutterPlan(7680)).toHaveLength(16)
        expect(TabletBehaviour.stutterPlan(200)).toEqual([])
    })
    it("help is plain and covers the new tools; motion respects reduced motion", () => {
        const titles = TabletBehaviour.helpTopics.map(([title]) => title)
        expect(titles).toEqual(expect.arrayContaining(["Play", "Sounds", "Chop to pads", "Beat breaker", "Fretboard"]))
        expect(TabletBehaviour.motionMs(true, "panel")).toBe(0)
        expect(TabletBehaviour.motionMs(false, "panel")).toBeGreaterThan(TabletBehaviour.motionMs(false, "press"))
    })

    it("pass60 capture label lights up only when something to keep", () => {
        expect(TabletBehaviour.captureLabel(true)).toContain("Keep that")
        expect(TabletBehaviour.captureLabel(false)).toBe("♥ Keep that")
        expect(TabletBehaviour.captureHint(true)).toContain("region")
    })
    it("duplicate-and-vary is deterministic, bounded, lifts last note", () => {
        const notes=[0,1,2,3].map(i=>({position:i*960,pitch:60+i,velocity:0.8,duration:480}))
        const a=TabletBehaviour.varyNotes(notes,3), b=TabletBehaviour.varyNotes(notes,3)
        expect(a).toEqual(b); expect(a[3].pitch).toBe(75)
        a.forEach(n=>{expect(n.velocity).toBeGreaterThanOrEqual(0.08);expect(n.velocity).toBeLessThanOrEqual(1);expect(n.duration).toBeGreaterThanOrEqual(60)})
        expect(TabletBehaviour.varyNotes([],1)).toEqual([])
    })
    it("morph blends A to B and clamps; perf FX restore exact", () => {
        expect(TabletBehaviour.morphMacros(0)).toEqual({...TabletBehaviour.MorphA})
        expect(TabletBehaviour.morphMacros(1).space).toBeCloseTo(0.85)
        expect(TabletBehaviour.morphMacros(2).space).toBeCloseTo(0.85)
        expect(TabletBehaviour.morphMacros(0.5).echo).toBeCloseTo(0.275)
        expect(TabletBehaviour.PerformanceFx).toHaveLength(4)
        expect(TabletBehaviour.perfFxRestore(0.33)).toBe(0.33)
    })
    it("resample source priority and starting cards", () => {
        expect(TabletBehaviour.resampleSource(2,true)).toBe("selected")
        expect(TabletBehaviour.resampleSource(0,true)).toBe("cycle")
        expect(TabletBehaviour.resampleSource(0,false)).toBe("none")
        expect(TabletBehaviour.StartingCards.map(c=>c.name)).toContain("808 Beat")
        expect(TabletBehaviour.StartingCards).toHaveLength(6)
    })
})

describe("pass 61 deep-test fixes + sampler-lite", () => {
    const base = {screen: "default", editorVisible: false, inspectorVisible: false,
        keyboardVisible: false, lastKeyboardKey: "keyboard", tunerOpen: false,
        takesOn: false, captureAvailable: false}
    it("view-bar highlights derive from real state (tuner/takes/capture included)", () => {
        expect(TabletBehaviour.viewBarActive(base).tracks).toBe(true)
        const tuner = TabletBehaviour.viewBarActive({...base, tunerOpen: true, takesOn: true})
        expect(tuner.tuner).toBe(true); expect(tuner.takes).toBe(true)
        expect(TabletBehaviour.viewBarActive({...base, tunerOpen: false}).tuner).toBe(false)
        expect(TabletBehaviour.tunerLabel(true)).toBe("▼ Tuner")
        expect(TabletBehaviour.tunerLabel(false)).toBe("▲ Tuner")
        const pads = TabletBehaviour.viewBarActive({...base, keyboardVisible: true, lastKeyboardKey: "pads"})
        expect(pads.pads).toBe(true); expect(pads.keyboard).toBe(false)
        expect(TabletBehaviour.viewBarActive({...base, screen: "mixer"}).mixer).toBe(true)
        expect(TabletBehaviour.viewBarActive({...base, inspectorVisible: true}).tracks).toBe(false)
        expect(TabletBehaviour.viewBarActive({...base, captureAvailable: true}).capture).toBe(true)
    })
    it("surface has seven primary destinations, every secondary in exactly one row", () => {
        expect(TabletBehaviour.PrimaryDestinations).toHaveLength(7)
        const secondary = [...TabletBehaviour.PlayModes, ...TabletBehaviour.SoundTools]
        expect(new Set(secondary).size).toBe(secondary.length)
        secondary.forEach(key => expect(TabletBehaviour.PrimaryDestinations).not.toContain(key))
        const playing = TabletBehaviour.viewBarActive({...base, keyboardVisible: true, lastKeyboardKey: "pads"})
        expect(playing.play).toBe(true); expect(playing.pads).toBe(true); expect(playing.sound).toBe(false)
        expect(TabletBehaviour.viewBarActive({...base, inspectorVisible: true}).sound).toBe(true)
        const playingOnly = TabletBehaviour.viewBarActive({...base, keyboardVisible: true})
        expect(playingOnly.play).toBe(true); expect(playingOnly.tracks).toBe(false)
        const steps = TabletBehaviour.viewBarActive({...base, stepsOpen: true})
        expect(steps.play).toBe(true); expect(steps.steps).toBe(true); expect(steps.tracks).toBe(false)
        expect(TabletBehaviour.viewBarActive({...base, tunerOpen: true}).sound).toBe(true)
        expect(TabletBehaviour.validPlayMode("pads")).toBe("pads")
        expect(TabletBehaviour.validPlayMode("takes")).toBe("keyboard")
        expect(TabletBehaviour.validPlayMode("")).toBe("keyboard")
    })
    it("tools list closes on choosing a tool, stays for steppers/navigation/more", () => {
        expect(TabletBehaviour.toolsListAction("✂ Chop to pads ×8")).toBe("close")
        expect(TabletBehaviour.toolsListAction("⧉ Duplicate & vary")).toBe("close")
        expect(TabletBehaviour.toolsListAction("✕ Close tools")).toBe("close")
        expect(TabletBehaviour.toolsListAction("▾ More tools…")).toBe("stay")
        expect(TabletBehaviour.toolsListAction("▴ Fewer tools")).toBe("stay")
        expect(TabletBehaviour.toolsListAction("Region gain +")).toBe("stay")
        expect(TabletBehaviour.toolsListAction("Next region ▶")).toBe("stay")
        expect(TabletBehaviour.toolsListAction("Group vol −")).toBe("stay")
    })
    it("inspector height clamps and double-tap toggles tall/default", () => {
        expect(TabletBehaviour.inspectorHeight(100, 1000)).toBe(220)
        expect(TabletBehaviour.inspectorHeight(5000, 1000)).toBe(850)
        expect(TabletBehaviour.inspectorHeight(500, 1000)).toBe(500)
        expect(TabletBehaviour.inspectorToggleHeight(340, 1000)).toBe(720)
        expect(TabletBehaviour.inspectorToggleHeight(720, 1000)).toBe(340)
    })
    it("beat breaker affects at most the first bar, preserves the rest", () => {
        expect(TabletBehaviour.stutterRange(3840)).toEqual({affected: 3840, preserved: 0})
        expect(TabletBehaviour.stutterRange(7680)).toEqual({affected: 3840, preserved: 3840})
        expect(TabletBehaviour.stutterRange(2000)).toEqual({affected: 1920, preserved: 80})
        expect(TabletBehaviour.stutterRange(200)).toEqual({affected: 0, preserved: 200})
    })
    it("region file range: seconds, musical and warped mappings", () => {
        const common = {waveformOffset: 0.5, loopOffset: 2, loopOffsetSeconds: 1,
            durationSeconds: 4, fileSeconds: 10, warpMarkers: []}
        expect(TabletBehaviour.regionFileRange({...common, timeBase: "seconds"}))
            .toEqual({start: 2.5, end: 6.5})
        expect(TabletBehaviour.regionFileRange({...common, timeBase: "musical"}))
            .toEqual({start: 1, end: 5})
        const warped = TabletBehaviour.regionFileRange({...common, timeBase: "musical",
            loopOffset: 1920, warpMarkers: [{position: 0, seconds: 0}, {position: 3840, seconds: 2}]})
        expect(warped.start).toBeCloseTo(1.5)
        const clamped = TabletBehaviour.regionFileRange({...common, timeBase: "seconds", fileSeconds: 3})
        expect(clamped.end).toBe(3)
        expect(TabletBehaviour.warpSecondsAt([], 100)).toBe(0)
    })
    it("sampler-lite: one pitched zone, root C4, exact frames", () => {
        const plan = TabletBehaviour.samplerZonePlan(1, 3, 48000, 1)
        expect(plan).toHaveLength(1)
        expect(plan[0]).toMatchObject({keyLow: 36, keyHigh: 84, rootKey: 60,
            startFrame: 48000, endFrame: 144000, oneShot: false})
    })
    it("chop slices map to pad notes in order, contiguous, one-shot, capped at 12", () => {
        const plan = TabletBehaviour.samplerZonePlan(0, 4, 48000, 8)
        expect(plan).toHaveLength(8)
        expect(plan.map(zone => zone.rootKey))
            .toEqual(TabletBehaviour.DrumPads.slice(0, 8).map(([, pitch]) => pitch))
        plan.forEach((zone, index) => {
            expect(zone.oneShot).toBe(true)
            expect(zone.keyLow).toBe(zone.keyHigh)
            if (index > 0) {expect(zone.startFrame).toBe(plan[index - 1].endFrame)}
        })
        expect(plan[7].endFrame).toBe(192000)
        expect(TabletBehaviour.samplerZonePlan(0, 4, 48000, 99)).toHaveLength(12)
        expect(TabletBehaviour.samplerZonePlan(2, 2, 0, 4)[0].endFrame)
            .toBeGreaterThan(TabletBehaviour.samplerZonePlan(2, 2, 0, 4)[0].startFrame)
    })
})

describe("pass 62 tier 2 standout upgrades", () => {
    it("step sequencer default groove writes ordinary GM notes", () => {
        const notes = TabletBehaviour.stepNotes(TabletBehaviour.defaultStepPattern())
        expect(notes.some(note => note.pitch === 36 && note.position === 0)).toBe(true)
        expect(notes.filter(note => note.pitch === 38).map(note => note.position)).toEqual([960, 2880])
        expect(notes.every(note => note.position < 3840 && note.velocity > 0)).toBe(true)
    })
    it("p-locks: ratchet subdivides, probability is deterministic, swing delays off-16ths", () => {
        let pattern = TabletBehaviour.toggleStep(TabletBehaviour.defaultStepPattern(), 0, 0)
        pattern = TabletBehaviour.cycleStepLock(pattern, 0, 1, "ratchet")
        pattern = TabletBehaviour.cycleStepLock(pattern, 0, 1, "ratchet")
        const ratcheted = TabletBehaviour.stepNotes(pattern).filter(note => note.pitch === 36 && note.position >= 240 && note.position < 480)
        expect(ratcheted).toHaveLength(3)
        const swung = TabletBehaviour.stepNotes(TabletBehaviour.toggleStep(TabletBehaviour.defaultStepPattern(), 3, 1), 0.5)
        const hat = swung.find(note => note.pitch === 42 && note.position > 240 && note.position < 720)
        expect(hat?.position).toBe(240 + 60)
        let chance = TabletBehaviour.cycleStepLock(TabletBehaviour.defaultStepPattern(), 1, 4, "probability")
        chance = TabletBehaviour.cycleStepLock(chance, 1, 4, "probability")
        expect(TabletBehaviour.stepNotes(chance, 0, 7)).toEqual(TabletBehaviour.stepNotes(chance, 0, 7))
        expect(TabletBehaviour.stepCellLabel({on: true, velocity: 0.8, probability: 0.5, ratchet: 3})).toBe("×3" + "50%")
    })
    it("undo history names, dedupes bursts, caps and jumps both ways", () => {
        let history = TabletBehaviour.pushHistory([], "✂ Split at playhead", 1000)
        history = TabletBehaviour.pushHistory(history, "✂ Split at playhead", 1200)
        history = TabletBehaviour.pushHistory(history, "Quantize", 5000)
        expect(history.map(entry => entry.label)).toHaveLength(2)
        expect(TabletBehaviour.historyJump(2, 0)).toEqual({undo: 2, redo: 0})
        expect(TabletBehaviour.historyJump(0, 2)).toEqual({undo: 0, redo: 2})
        expect(TabletBehaviour.historyLabelForTool("⧉ Duplicate & vary")).toBe("Duplicate & vary")
    })
    it("browser favourites and recent rank first, preview does not commit", () => {
        const favourites = TabletBehaviour.toggleFavourite(["Piano"], "Pad")
        expect(favourites).toEqual(["Pad", "Piano"])
        expect(TabletBehaviour.toggleFavourite(favourites, "Pad")).toEqual(["Piano"])
        expect(TabletBehaviour.rankBrowserNames(["Strings", "Pad", "Piano", "Bass"],
            ["Piano"], ["Bass"])).toEqual(["Piano", "Bass", "Pad", "Strings"])
        expect(TabletBehaviour.browserPreviewAction("tap")).toBe("preview")
        expect(TabletBehaviour.browserPreviewAction("load")).toBe("commit")
        expect(TabletBehaviour.pushRecent(["A", "B"], "B")).toEqual(["B", "A"])
    })
    it("custom big buttons layouts, pin cap and labels", () => {
        expect(TabletBehaviour.BigButtonLayouts["Playing Along"]).toContain("next-section")
        let pinned: ReadonlyArray<string> = []
        TabletBehaviour.BigButtons.forEach(button => {
            pinned = TabletBehaviour.togglePinnedButton(pinned, button.id)
        })
        expect(pinned).toHaveLength(6)
        expect(TabletBehaviour.togglePinnedButton(pinned, pinned[0])).toHaveLength(5)
        expect(TabletBehaviour.bigButtonLabel("steps")).toContain("Steps")
    })
    it("follow actions stay, advance, loop or stop with plain countdown", () => {
        expect(TabletBehaviour.followDecision(1, 2, "next", false)).toBe("stay")
        expect(TabletBehaviour.followDecision(2, 2, "next", false)).toBe("advance")
        expect(TabletBehaviour.followDecision(2, 2, "next", true)).toBe("stop")
        expect(TabletBehaviour.followDecision(3, 2, "repeat", false)).toBe("loop-section")
        expect(TabletBehaviour.followCountdown("Verse", 1, "next")).toContain("1 bar left")
    })
    it("track presets clamp, upsert by name and label whole sound", () => {
        const preset = TabletBehaviour.clampTrackPreset({name: " Sunday Piano ",
            instrument: "Salamander", volumeDb: 99, pan: -4, macros: {space: 3}})
        expect(preset).toMatchObject({name: "Sunday Piano", volumeDb: 6, pan: -1})
        expect(preset.macros.space).toBe(1)
        const list = TabletBehaviour.upsertTrackPreset([preset], {...preset, volumeDb: -3})
        expect(list).toHaveLength(1)
        expect(TabletBehaviour.trackPresetLabel(list[0])).toBe("Sunday Piano · Salamander")
    })
    it("one-sample pad freezes a middle grain loop, playable across keys", () => {
        const plan = TabletBehaviour.oneSamplePadPlan(1, 5, 48000)
        expect(plan.rootKey).toBe(60)
        expect(plan.loopStart).toBeGreaterThan(plan.startFrame)
        expect(plan.loopEnd).toBeLessThan(plan.endFrame)
        expect(plan.loopEnd - plan.loopStart).toBe(Math.round(4 * 48000 * 0.4))
        expect(plan.oneShot).toBe(false)
    })
})

describe("pass 65 preview, lazy chop, section chords, sketch, audio capture", () => {
    it("preview phrase is in key, tempo-scaled, drums stay GM", () => {
        const gMajor = TabletBehaviour.previewPhrase("keys", 7, false, 120)
        expect(gMajor.every(note => TabletBehaviour.inScale(note.pitch, 7, false))).toBe(true)
        expect(gMajor.some(note => note.delayMs === 500)).toBe(true)
        const slow = TabletBehaviour.previewPhrase("keys", 0, false, 60)
        expect(Math.max(...slow.map(note => note.delayMs))).toBe(3000)
        expect(TabletBehaviour.previewPhrase("drums", 7, false, 120)[0].pitch).toBe(36)
        expect(TabletBehaviour.previewPhrase("bass808", 9, true, 90)
            .every(note => TabletBehaviour.inScale(note.pitch, 9, true))).toBe(true)
        expect(TabletBehaviour.nextBeatDelayMs(480, 120, true)).toBe(250)
        expect(TabletBehaviour.nextBeatDelayMs(480, 120, false)).toBe(0)
        expect(TabletBehaviour.nextBeatDelayMs(960, 120, true)).toBe(0)
    })
    it("lazy chop cleans taps, caps pads, zones contiguous in tap order", () => {
        expect(TabletBehaviour.lazyChopBoundaries(1, 5, [3, 2, 2.01, 0.5, 5.5, 4]))
            .toEqual([2, 3, 4])
        const zones = TabletBehaviour.lazyChopZonePlan(0, 4, [3, 1], 48000)
        expect(zones).toHaveLength(3)
        expect(zones.map(zone => zone.startFrame)).toEqual([0, 48000, 144000])
        expect(zones[2].endFrame).toBe(192000)
        expect(zones.map(zone => zone.rootKey))
            .toEqual(TabletBehaviour.DrumPads.slice(0, 3).map(([, pitch]) => pitch))
        expect(TabletBehaviour.lazyChopZonePlan(0, 4, [], 48000)).toEqual([])
        expect(TabletBehaviour.lazyChopBoundaries(0, 0.1, [0.05])).toEqual([])
    })
    it("chord pads follow sections with suggested progressions", () => {
        const sections = [{label: "Verse", from: 0, to: 3840},
            {label: "Chorus", from: 3840, to: 7680}, {label: "Bridge", from: 7680, to: 11520}]
        expect(TabletBehaviour.sectionAt(sections, 100))
            .toMatchObject({label: "Verse", nextLabel: "Chorus", progression: [1, 6, 4, 5]})
        expect(TabletBehaviour.sectionAt(sections, 4000).progression).toEqual([4, 1, 5, 6])
        expect(TabletBehaviour.sectionAt(sections, 99999).label).toBe("Bridge")
        expect(TabletBehaviour.sectionAt([], 0).label).toBe("Song")
        expect(TabletBehaviour.sectionProgression("Pre-Chorus")).toEqual([4, 5, 6, 5])
    })
    it("sketch is always in key, across rises, up is louder", () => {
        const low = TabletBehaviour.sketchNote(0, 1, 7, false)
        const high = TabletBehaviour.sketchNote(0.99, 0, 7, false)
        expect(TabletBehaviour.inScale(low.pitch, 7, false)).toBe(true)
        expect(TabletBehaviour.inScale(high.pitch, 7, false)).toBe(true)
        expect(high.pitch).toBeGreaterThan(low.pitch)
        expect(high.velocity).toBeGreaterThan(low.velocity)
        expect(TabletBehaviour.sketchNote(-1, 2, 9, true).velocity).toBeCloseTo(0.18)
    })
    it("audio capture needs opt-in and caps at bars", () => {
        expect(TabletBehaviour.audioCapturePlan(false, 120).allowed).toBe(false)
        expect(TabletBehaviour.audioCapturePlan(true, 120, 8))
            .toMatchObject({allowed: true, maxSeconds: 16})
        expect(TabletBehaviour.audioCapturePlan(true, 60, 99).maxSeconds).toBe(64)
        const active = TabletBehaviour.viewBarActive({screen: "default", editorVisible: false,
            inspectorVisible: false, keyboardVisible: true, lastKeyboardKey: "sketch",
            tunerOpen: false, takesOn: false, captureAvailable: false})
        expect(active.sketch).toBe(true)
    })
    it("pass 68: starting point lands on the right playable surface", () => {
        expect(TabletBehaviour.startPlan("Piano")).toEqual({surface: "keyboard", action: "Play the keys"})
        expect(TabletBehaviour.startPlan("Drums")).toEqual({surface: "pads", action: "Play the pads"})
        expect(new Set(TabletBehaviour.startAccents).size).toBe(6)
    })
    it("pass 67: closed capture never starts, preview cancel releases sounding notes", () => {
        expect(TabletBehaviour.captureMayStart(true, false, false)).toBe(false)
        expect(TabletBehaviour.captureMayStart(false, true, false)).toBe(false)
        expect(TabletBehaviour.captureMayStart(false, false, true)).toBe(false)
        expect(TabletBehaviour.captureMayStart(false, false, false)).toBe(true)
        expect(TabletBehaviour.previewStopPitches([60, 64, 60, 67])).toEqual([60, 64, 67])
        expect(TabletBehaviour.previewStopPitches([])).toEqual([])
    })
})

describe("pass 71 audit queue", () => {
    it("every plugin preset chip applies a bounded macro snapshot", () => {
        const labels = ["Salamander Grand", "Big Rusty Drums", "808 Kit", "MNO Bass", "Surge XT", "Other"]
        labels.forEach(label => TabletBehaviour.presetsFor(label).forEach(preset => {
            const macros = TabletBehaviour.presetMacros(preset)
            expect(Object.keys(macros).sort()).toEqual(
                ["air", "body", "echo", "punch", "space", "tone", "warmth"])
            expect(macros.tone).toBeGreaterThanOrEqual(-1)
            expect(macros.tone).toBeLessThanOrEqual(1)
            expect(macros.air).toBeGreaterThanOrEqual(0)
            expect(macros.air).toBeLessThanOrEqual(1)
        }))
        expect(TabletBehaviour.presetMacros("Worship").space)
            .toBeGreaterThan(TabletBehaviour.presetMacros("Soft Felt").space)
        expect(TabletBehaviour.presetMacros("Nope")).toEqual(TabletBehaviour.presetMacros("Init"))
    })
    it("follow restores original marker plays, sampler is single-flight", () => {
        const snapshot = {"verse": 3, "chorus": 0}
        expect(TabletBehaviour.followRestorePlays(snapshot, "verse")).toBe(3)
        expect(TabletBehaviour.followRestorePlays(snapshot, "chorus")).toBe(0)
        expect(TabletBehaviour.followRestorePlays(snapshot, "new-marker")).toBe(1)
        expect(TabletBehaviour.samplerMayStart(false)).toBe(true)
        expect(TabletBehaviour.samplerMayStart(true)).toBe(false)
    })
})

describe("pass 72 findability", () => {
    it("Capture only once: no capture in big buttons/layouts, Steps+Morph present", () => {
        expect(TabletBehaviour.BigButtons.some(b => b.id === "capture")).toBe(false)
        Object.values(TabletBehaviour.BigButtonLayouts).forEach(layout =>
            expect(layout).not.toContain("capture"))
        expect(TabletBehaviour.bigButtonLabel("steps")).toContain("Steps")
        expect(TabletBehaviour.bigButtonLabel("morph")).toBe("Morph")
    })
    it("piano wood cleaner to woody, bounded", () => {
        const clean = TabletBehaviour.pianoWoodMacros(0)
        const woody = TabletBehaviour.pianoWoodMacros(1)
        expect(woody.warmth).toBeGreaterThan(clean.warmth)
        expect(woody.body).toBeGreaterThan(clean.body)
        expect(woody.tone).toBeLessThan(clean.tone)
        expect(TabletBehaviour.pianoWoodMacros(9)).toEqual(woody)
        expect(TabletBehaviour.pianoWoodMacros(-9)).toEqual(clean)
    })
})

describe("pass 73", () => {
    it("instrument icons, chord filter, mic macros", () => {
        expect(TabletBehaviour.instrumentIcon("Big Rusty Drums")).toBe("⊞")
        expect(TabletBehaviour.instrumentIcon("Salamander Grand Piano")).toBe("♬")
        expect(TabletBehaviour.chordVisible("all", "Am")).toBe(true)
        expect(TabletBehaviour.chordVisible("major", "Am")).toBe(false)
        expect(TabletBehaviour.chordVisible("minor", "Am")).toBe(true)
        expect(TabletBehaviour.chordVisible("major", "C")).toBe(true)
        expect(TabletBehaviour.micMacros("Room").space).toBeGreaterThan(TabletBehaviour.micMacros("Close").space)
    })
})

describe("pitch bend (pass 78)", () => {
    it("wheel maps to true cents, centre is in tune", () => {
        expect(TabletBehaviour.bendCent(0)).toBe(0)
        expect(TabletBehaviour.bendCent(1)).toBe(200)
        expect(TabletBehaviour.bendCent(-1)).toBe(-200)
        expect(TabletBehaviour.bendCent(2)).toBe(200)
    })
})

describe("mix/sound desk audit", () => {
    it("strip icons name the part, not a generic synth", () => {
        expect(TabletBehaviour.instrumentIcon("Lead Vocal")).toBe("◎")
        expect(TabletBehaviour.instrumentIcon("Choir Pad")).toBe("◎")
        expect(TabletBehaviour.instrumentIcon("String Section")).toBe("∿")
        expect(TabletBehaviour.instrumentIcon("Hammond Organ")).toBe("♬")
        expect(TabletBehaviour.instrumentIcon("Output")).toBe("◉")
        expect(TabletBehaviour.instrumentIcon("Reverb Bus")).toBe("◐")
        expect(TabletBehaviour.instrumentIcon("Verse")).toBe("♪")
    })
    it("bipolar macros detent at centre like a desk knob", () => {
        expect(TabletBehaviour.snapCentre(0)).toBe(0)
        expect(TabletBehaviour.snapCentre(0.039)).toBe(0)
        expect(TabletBehaviour.snapCentre(-0.039)).toBe(0)
        expect(TabletBehaviour.snapCentre(0.04)).toBe(0.04)
        expect(TabletBehaviour.snapCentre(-1)).toBe(-1)
    })
    it("sound highlight needs a visible inspector, morph or tuner", () => {
        const base = {screen: "default", editorVisible: false, inspectorVisible: false,
            keyboardVisible: false, lastKeyboardKey: "keyboard", tunerOpen: false,
            takesOn: false, captureAvailable: false}
        expect(TabletBehaviour.viewBarActive(base).sound).toBe(false)
        expect(TabletBehaviour.viewBarActive({...base, morphOpen: false}).morph).toBe(false)
        expect(TabletBehaviour.viewBarActive({...base, screen: "mixer"}).mixer).toBe(true)
        expect(TabletBehaviour.viewBarActive({...base, screen: "mixer"}).tracks).toBe(false)
    })
    it("edit long-press delete never fires mid-drag or pinch, notes clamp in range", () => {
        expect(TabletBehaviour.longPressDeleteAllowed(0, 1)).toBe(true)
        expect(TabletBehaviour.longPressDeleteAllowed(13, 1)).toBe(false)
        expect(TabletBehaviour.longPressDeleteAllowed(0, 2)).toBe(false)
        expect(TabletBehaviour.editorNotePulse(-480)).toBe(0)
        expect(TabletBehaviour.editorNotePulse(481.6)).toBe(482)
        expect(TabletBehaviour.editorNotePitch(140)).toBe(127)
        expect(TabletBehaviour.editorNotePitch(-3)).toBe(0)
    })
    it("library Add needs a selection and ignores a second tap while loading", () => {
        expect(TabletBehaviour.libraryApproveAction(false, false)).toBe("select-first")
        expect(TabletBehaviour.libraryApproveAction(true, false)).toBe("approve")
        expect(TabletBehaviour.libraryApproveAction(true, true)).toBe("wait")
        expect(TabletBehaviour.libraryApproveAction(false, true)).toBe("wait")
    })
    it("pass 82 usability: glyphs, saturated regions, one primary, teaching empties", () => {
        expect(TabletBehaviour.TransportOrder).toEqual(["record", "play", "stop"])
        expect(TabletBehaviour.CaptureHome).toBe("bottom-right")
        expect(TabletBehaviour.regionLabelFontSize(true)).toBeGreaterThan(TabletBehaviour.regionLabelFontSize(false))
        expect(TabletBehaviour.regionFillAlpha(true, false)).toBeGreaterThan(TabletBehaviour.regionFillAlpha(false, false))
        expect(TabletBehaviour.playSurfaceHeightVh).toBe(50)
        expect(TabletBehaviour.primaryActionFor("capture")).toBe("Keep that")
        expect(TabletBehaviour.primaryActionFor("library")).toBe("Add")
        expect(TabletBehaviour.emptyStateHint("tracks")).toContain("Keep that")
        expect(TabletBehaviour.emptyStateHint("editor")).toContain("tap the grid")
        const glyphs = ["Drums", "Piano", "Bass", "Vocal", "Output", "Pad"].map(TabletBehaviour.instrumentIcon)
        expect(new Set(glyphs).size).toBe(glyphs.length)
        glyphs.forEach(glyph => expect(glyph.codePointAt(0)).toBeLessThan(0x1F000))
    })
    it("pass 83 designer tokens stay toned down", () => {
        const tokens = TabletBehaviour.DesignTokens
        expect(tokens.forestSaturation).toBeLessThanOrEqual(32)
        expect(tokens.tapeLinePx).toBeLessThanOrEqual(3)
        expect(tokens.reelSeconds).toBeGreaterThanOrEqual(18)
    })
    it("pass 91 Prosody Touch lukedaw round-trip export manifest parses back cleanly", () => {
        expect(TabletBehaviour.linearFromGainDb(-96)).toBe(0)
        expect(TabletBehaviour.linearFromGainDb(0)).toBeCloseTo(1, 3)
        expect(TabletBehaviour.gainDbFromLinear(TabletBehaviour.linearFromGainDb(-6))).toBeCloseTo(-6, 1)
        const payload = TabletBehaviour.buildLukedawManifest({
            project: "Sunday Keys Sketch",
            tempo: 74,
            revision: "touch-1",
            markers: [{label: "Intro", bar: 1, colour: "#4d8966"}, {label: "Chorus", bar: 13, colour: "#cfac77"}],
            tracks: [{
                id: "t1", name: "Piano", kind: "midi", colour: "#cfac77",
                gainDb: -3, pan: -0.2, mute: false, solo: false,
                stem: "", midi: "midi/01_Piano.mid", startBar: 1
            }]
        })
        const parsed = TabletBehaviour.parseLukedawManifest(JSON.stringify(payload))
        expect(parsed?.project).toBe("Sunday Keys Sketch")
        expect(parsed?.tempo).toBe(74)
        expect(parsed?.markers).toHaveLength(2)
        expect(parsed?.tracks).toHaveLength(1)
        expect(parsed?.tracks[0].midi).toBe("midi/01_Piano.mid")
        expect(parsed?.tracks[0].volume).toBeCloseTo(0.708, 2)
    })
})
