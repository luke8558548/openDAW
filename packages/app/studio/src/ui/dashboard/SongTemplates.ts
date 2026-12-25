import {asInstanceOf, int, isDefined, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Harmony, PPQN} from "@opendaw/lib-dsp"
import {Promises} from "@opendaw/lib-runtime"
import {EffectFactories} from "@opendaw/studio-core"
import {MarkerBox, PlayfieldDeviceBox, ReverbDeviceBox, SamplerDeviceBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {HeroDrums, InstrumentFactories, InstrumentFactory, SalamanderGrand} from "@opendaw/studio-adapters"
import {OpenSoundfontAPI} from "@/opendaw-api"
import {StudioService} from "@/service/StudioService"
import {TrackColours} from "@/ui/timeline/TrackColours"

export namespace SongTemplates {
    export type Template = {
        readonly name: string
        readonly brief: string
        readonly bpm: int
        readonly root: int
        readonly bits: int
        readonly keyLabel: string
        readonly bars: int
        readonly focus: string
    }
    export const All: ReadonlyArray<Template> = [
        {
            name: "Piano Ballad", brief: "Warm piano, soft synth and gentle drums",
            bpm: 72, root: 0, bits: Harmony.MajorBits, keyLabel: "C major", bars: 4, focus: "Piano"
        },
        {
            name: "Worship", brief: "Piano and pad in G, ready for chords",
            bpm: 74, root: 7, bits: Harmony.MajorBits, keyLabel: "G major", bars: 4, focus: "Piano"
        },
        {
            name: "Beat", brief: "Drums first, synth and piano on top",
            bpm: 92, root: 9, bits: Harmony.NaturalMinorBits, keyLabel: "A minor", bars: 4, focus: "Drums"
        },
        {
            name: "808 Beat", brief: "808 kit + tuned bass line - start with the bounce",
            bpm: 140, root: 9, bits: Harmony.NaturalMinorBits, keyLabel: "A minor", bars: 4, focus: "Drums"
        },
        {
            name: "Capture Jam", brief: "Just play - Keep that saves what you played, no Record needed",
            bpm: 84, root: 0, bits: Harmony.MajorBits, keyLabel: "C major", bars: 4, focus: "Piano"
        },
        {
            name: "Worship Pad", brief: "Slow pad swells in D - chords first, melody later",
            bpm: 68, root: 2, bits: Harmony.MajorBits, keyLabel: "D major", bars: 4, focus: "Piano"
        }
    ]
    const DrumPads: ReadonlyArray<readonly [int, InstrumentFactory]> = [
        [36, InstrumentFactories.OpenDrumKick], [38, InstrumentFactories.OpenDrumSnare],
        [39, InstrumentFactories.OpenDrumClap], [42, InstrumentFactories.OpenDrumHat],
        [45, InstrumentFactories.OpenDrumTom], [46, InstrumentFactories.OpenDrumHat],
        [49, InstrumentFactories.OpenDrumCymbal], [51, InstrumentFactories.OpenDrumCymbal]
    ]
    export const run = async (service: StudioService, template: Template): Promise<void> => {
        if (!await service.newProject(template.name)) {return}
        const {project} = service
        const heroAvailable = async (url: string): Promise<boolean> => {
            const result = await Promises.tryCatch(fetch(url, {method: "HEAD"}))
            return result.status === "resolved" && result.value.ok
        }
        const [salamanderReady, drumsReady] = await Promise.all([
            heroAvailable(SalamanderGrand.ManifestUrl), heroAvailable(HeroDrums.ManifestUrl)])
        const {status, value: soundfonts} = await Promises.tryCatch(OpenSoundfontAPI.get().all())
        const piano = status === "resolved"
            ? soundfonts.filter(({name}) => /upright piano/i.test(name)).sort((a, b) => a.size - b.size).at(0)
                ?? soundfonts.filter(({name}) => /piano/i.test(name)).sort((a, b) => a.size - b.size).at(0)
            : undefined
        const heroBoxes: {piano?: SamplerDeviceBox, drums?: SamplerDeviceBox} = {}
        project.editing.modify(() => {
            const {api, boxGraph, timelineBox, timelineBoxAdapter} = project
            api.setBpm(template.bpm)
            const {root, scale} = timelineBoxAdapter.keyTrack.object
            root.setValue(template.root)
            scale.setValue(template.bits)
            timelineBox.loopArea.from.setValue(0)
            timelineBox.loopArea.to.setValue(PPQN.Bar * template.bars)
            timelineBox.loopArea.enabled.setValue(true)
            const markers: ReadonlyArray<readonly [string, int]> = [
                ["Intro", 1], ["Verse", 5], ["Chorus", 13], ["Bridge", 21]
            ]
            markers.forEach(([label, bar]) => MarkerBox.create(boxGraph, UUID.generate(), box => {
                box.track.refer(timelineBox.markerTrack.markers)
                box.position.setValue((bar - 1) * PPQN.Bar)
                box.label.setValue(label)
                box.hue.setValue(TrackColours.hueForMarker(label))
            }))
            const pianoUnit = salamanderReady
                ? api.createInstrument(InstrumentFactories.Sampler, {name: "Piano"})
                : isDefined(piano)
                ? api.createInstrument(InstrumentFactories.Soundfont, {
                    name: "Piano",
                    attachment: boxGraph.findBox<SoundfontFileBox>(UUID.parse(piano.uuid))
                        .unwrapOrElse(() => SoundfontFileBox.create(boxGraph, UUID.parse(piano.uuid),
                            box => box.fileName.setValue(piano.name)))
                })
                : api.createInstrument(InstrumentFactories.Vaporisateur, {name: "Piano"})
            const reverb = asInstanceOf(api.insertEffect(pianoUnit.audioUnitBox.audioEffects,
                EffectFactories.AudioNamed.Reverb), ReverbDeviceBox)
            reverb.wet.setValue(-20.0)
            reverb.decay.setValue(0.45)
            reverb.label.setValue("Room Reverb")
            const synthUnit = api.createInstrumentAt(InstrumentFactories.Vaporisateur,
                {before: Option.None, parent: Option.None})
            synthUnit.instrumentBox.label.setValue("Synth")
            const drumUnit = drumsReady
                ? api.createInstrument(InstrumentFactories.Sampler, {name: "Drums"})
                : api.createInstrument(InstrumentFactories.Playfield, {name: "Drums"})
            if (!drumsReady) {
                const playfield = asInstanceOf(drumUnit.instrumentBox, PlayfieldDeviceBox)
                DrumPads.forEach(([note, factory]) => api.createPlayfieldPad(playfield, note, factory))
            }
            heroBoxes.piano = salamanderReady ? asInstanceOf(pianoUnit.instrumentBox, SamplerDeviceBox) : undefined
            heroBoxes.drums = drumsReady ? asInstanceOf(drumUnit.instrumentBox, SamplerDeviceBox) : undefined
            const focus = template.focus === "Drums" ? drumUnit : pianoUnit
            project.audioUnitSelection.deselectAll()
            project.audioUnitSelection.select(focus.audioUnitBox)
            project.userEditingManager.audioUnit.edit(focus.audioUnitBox.editing)
        })
        // First 10 seconds: keys/pads open now, samples stream in behind them.
        const surface = template.focus === "Drums" ? "pads" : "keyboard"
        sessionStorage.setItem("tablet-play-mode", surface)
        if (!service.isSoftwareKeyboardVisible()) {service.toggleSoftwareKeyboard()}
        window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: surface}))
        if (isDefined(heroBoxes.piano) || isDefined(heroBoxes.drums)) {
            const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
            await Promise.all([
                isDefined(heroBoxes.piano) ? SamplerImporter.loadSalamander(service, heroBoxes.piano) : Promise.resolve(),
                isDefined(heroBoxes.drums) ? SamplerImporter.loadHeroDrums(service, heroBoxes.drums) : Promise.resolve()
            ])
        }
        service.projectProfileService.autosave().then()
        RuntimeNotifier.notify({
            message: `${template.name} ready: Piano, Synth and Drums at ${template.bpm} BPM in ${template.keyLabel}, ` +
                `${template.bars}-bar cycle on${salamanderReady ? " with Salamander Grand" : isDefined(piano) ? "" : " (piano download unavailable, synth piano instead)"}${drumsReady ? " and Big Rusty Drums" : ""}. ` +
                "Play now - Capture is listening, Keep that saves it. Autosaves as you go.",
            icon: "Info"
        })
    }
}
