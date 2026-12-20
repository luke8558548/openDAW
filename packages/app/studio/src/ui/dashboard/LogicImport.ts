import {Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {SoundfontFileBox} from "@opendaw/studio-boxes"
import {OpenSoundfontAPI} from "@/opendaw-api"
import {AudioUnitBoxAdapter, InstrumentFactories} from "@opendaw/studio-adapters"
import {AudioContentFactory} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {TimelineDragAndDrop} from "@/ui/timeline/tracks/audio-unit/TimelineDragAndDrop"
import {MidiImport} from "@/ui/timeline/MidiImport"

export namespace LogicImport {
    const AudioExtensions = [".wav", ".aif", ".aiff", ".mp3", ".m4a", ".flac", ".ogg"]
    const MidiExtensions = [".mid", ".midi"]
    const hasExtension = (file: File, extensions: ReadonlyArray<string>): boolean =>
        extensions.some(extension => file.name.toLowerCase().endsWith(extension))
    export const run = async (service: StudioService): Promise<void> => {
        RuntimeNotifier.notify({
            message: "In Logic: File > Export > All Tracks as Audio Files for stems, and File > Export > Selection as MIDI File for MIDI. Pick them here; each becomes its own track.",
            icon: "Info"
        })
        const input = document.createElement("input")
        input.type = "file"
        input.multiple = true
        input.accept = [...AudioExtensions, ...MidiExtensions].join(",")
        const files = await new Promise<ReadonlyArray<File>>(resolve => {
            input.onchange = () => resolve(input.files === null ? [] : Array.from(input.files))
            input.oncancel = () => resolve([])
            input.click()
        })
        if (files.length === 0) {return}
        const audioFiles = files.filter(file => hasExtension(file, AudioExtensions))
        const midiFiles = files.filter(file => hasExtension(file, MidiExtensions))
        if (audioFiles.length === 0 && midiFiles.length === 0) {
            RuntimeNotifier.notify({message: "No audio stems or MIDI files could be imported from those files.", icon: "Warning"})
            return
        }
        await service.newProject()
        if (!service.hasProfile) {return}
        const {project} = service
        let imported = 0
        if (audioFiles.length > 0) {
            const resolved = await TimelineDragAndDrop.resolveSamples(service, {type: "file", files: audioFiles, entries: []})
            project.editing.modify(() => resolved.forEach(({sample, audioFileBoxFactory}) => {
                const {trackBox} = project.api.createInstrument(InstrumentFactories.Tape, {name: sample.name})
                AudioContentFactory.createNotStretchedRegion({
                    boxGraph: project.boxGraph,
                    targetTrack: trackBox,
                    audioFileBox: audioFileBoxFactory(),
                    sample,
                    position: 0
                })
            }))
            imported += resolved.length
        }
        // Tablet DAW fork: MIDI tracks land on a real piano by default, not a placeholder synth
        const piano = await OpenSoundfontAPI.get().all()
            .then(all => all.filter(({name}) => /piano/i.test(name))
                .sort((a, b) => Number(/upright/i.test(b.name)) - Number(/upright/i.test(a.name)) || a.size - b.size)[0])
            .catch(() => undefined)
        for (const midiFile of midiFiles) {
            const name = midiFile.name.replace(/\.(mid|midi)$/i, "")
            const product = project.editing.modify(() => piano === undefined
                ? project.api.createInstrument(InstrumentFactories.Vaporisateur, {name})
                : project.api.createInstrument(InstrumentFactories.Soundfont, {
                    name,
                    attachment: project.boxGraph.findBox<SoundfontFileBox>(UUID.parse(piano.uuid))
                        .unwrapOrElse(() => SoundfontFileBox.create(project.boxGraph, UUID.parse(piano.uuid),
                            box => box.fileName.setValue(piano.name)))
                })).unwrap("createInstrument")
            const adapter = project.boxAdapters.adapterFor(product.audioUnitBox, AudioUnitBoxAdapter)
            await MidiImport.toTracks(project, adapter, Option.None, midiFile)
            imported++
        }
        RuntimeNotifier.notify({
            message: imported === 0
                ? "Nothing could be imported from those files."
                : `Imported ${imported} track${imported === 1 ? "" : "s"} from Logic. Set the tempo to match your Logic project, MIDI tracks play on the piano; swap any track in the Library.`,
            icon: "Info"
        })
    }
}
