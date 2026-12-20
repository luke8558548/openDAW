import {asInstanceOf, int, isDefined, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Harmony, PPQN} from "@opendaw/lib-dsp"
import {Promises} from "@opendaw/lib-runtime"
import {InstrumentFactories, InstrumentFactory} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"
import {PlayfieldDeviceBox, ReverbDeviceBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {OpenSoundfontAPI} from "@/opendaw-api"
import {StudioService} from "@/service/StudioService"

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
        const {status, value: soundfonts} = await Promises.tryCatch(OpenSoundfontAPI.get().all())
        const piano = status === "resolved"
            ? soundfonts.filter(({name}) => /upright piano/i.test(name)).sort((a, b) => a.size - b.size).at(0)
                ?? soundfonts.filter(({name}) => /piano/i.test(name)).sort((a, b) => a.size - b.size).at(0)
            : undefined
        project.editing.modify(() => {
            const {api, boxGraph, timelineBox, timelineBoxAdapter} = project
            api.setBpm(template.bpm)
            const {root, scale} = timelineBoxAdapter.keyTrack.object
            root.setValue(template.root)
            scale.setValue(template.bits)
            timelineBox.loopArea.from.setValue(0)
            timelineBox.loopArea.to.setValue(PPQN.Bar * template.bars)
            timelineBox.loopArea.enabled.setValue(true)
            const pianoUnit = isDefined(piano)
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
            const drumUnit = api.createInstrument(InstrumentFactories.Playfield, {name: "Drums"})
            const playfield = asInstanceOf(drumUnit.instrumentBox, PlayfieldDeviceBox)
            DrumPads.forEach(([note, factory]) => api.createPlayfieldPad(playfield, note, factory))
            const focus = template.focus === "Drums" ? drumUnit : pianoUnit
            project.audioUnitSelection.deselectAll()
            project.audioUnitSelection.select(focus.audioUnitBox)
            project.userEditingManager.audioUnit.edit(focus.audioUnitBox.editing)
        })
        service.projectProfileService.autosave().then()
        RuntimeNotifier.notify({
            message: `${template.name} ready: Piano, Synth and Drums at ${template.bpm} BPM in ${template.keyLabel}, ` +
                `${template.bars}-bar cycle on${isDefined(piano) ? "" : " (piano download unavailable, synth piano instead)"}. ` +
                "Tap Keyboard or Pads and play; it autosaves as you go.",
            icon: "Info"
        })
    }
}
