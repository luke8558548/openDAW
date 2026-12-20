import {RuntimeNotifier} from "@opendaw/lib-std"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import {AudioContentFactory} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {TimelineDragAndDrop} from "@/ui/timeline/tracks/audio-unit/TimelineDragAndDrop"

export namespace LogicImport {
    const AudioExtensions = [".wav", ".aif", ".aiff", ".mp3", ".m4a", ".flac", ".ogg"]

    export const run = async (service: StudioService): Promise<void> => {
        RuntimeNotifier.notify({
            message: "In Logic: File > Export > All Tracks as Audio Files, then pick those stems here. Each stem becomes its own track.",
            icon: "Info"
        })
        const input = document.createElement("input")
        input.type = "file"
        input.multiple = true
        input.accept = AudioExtensions.join(",")
        const files = await new Promise<ReadonlyArray<File>>(resolve => {
            input.onchange = () => resolve(input.files === null ? [] : Array.from(input.files))
            input.oncancel = () => resolve([])
            input.click()
        })
        if (files.length === 0) {return}
        await service.newProject()
        if (!service.hasProfile) {return}
        const resolved = await TimelineDragAndDrop.resolveSamples(service, {type: "file", files, entries: []})
        if (resolved.length === 0) {
            RuntimeNotifier.notify({message: "No audio stems could be imported from those files.", icon: "Warning"})
            return
        }
        const {project} = service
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
        RuntimeNotifier.notify({
            message: `Imported ${resolved.length} stem${resolved.length === 1 ? "" : "s"} from Logic. Set the tempo to match your Logic project.`,
            icon: "Info"
        })
    }
}
