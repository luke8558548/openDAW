import {RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {LoopableRegion, NoteEvent, PPQN} from "@opendaw/lib-dsp"
import {Files} from "@opendaw/lib-dom"
import {MidiFile} from "@opendaw/lib-midi"
import {ExportConfiguration} from "@opendaw/studio-adapters"
import {ExternalLib, MixdownSection, NoteMidiExport, ProjectProfile} from "@opendaw/studio-core"
import {Mixdowns} from "@/service/Mixdowns"
import {TabletBehaviour} from "@/ui/TabletBehaviour"

// Tablet DAW fork: one-tap Export to Logic (stems zip + multi-track MIDI), no desktop dialogs
export namespace LogicExport {
    export const exportStems = async (profile: ProjectProfile): Promise<void> => {
        const units = profile.project.rootBoxAdapter.audioUnits.adapters().filter(unit => !unit.isOutput)
        if (units.length === 0) {
            RuntimeNotifier.notify({message: "No tracks to export yet. Add a track first.", icon: "Info"})
            return
        }
        const stems = Object.fromEntries(units.map(unit => [UUID.toString(unit.uuid), {
            includeAudioEffects: true,
            includeSends: true,
            useInstrumentOutput: false,
            fileName: ExportConfiguration.sanitizeFileName(unit.label.length > 0 ? unit.label : "Track")
        }]))
        const configuration: ExportConfiguration = {stems}
        ExportConfiguration.sanitizeExportNamesInPlace(configuration)
        const section = MixdownSection.collect(profile.project)[0]
        RuntimeNotifier.notify({
            message: "Rendering stems for Logic. You will get a zip with one WAV per track, all starting at bar 1; drag them into Logic at bar 1.",
            icon: "Info"
        })
        await Mixdowns.exportStems(profile, configuration, section)
    }
    const notesOfUnit = (profile: ProjectProfile, unitIndex: number): Array<NoteEvent> => {
        const unit = profile.project.rootBoxAdapter.audioUnits.adapters()[unitIndex]
        const notes: Array<NoteEvent> = []
        for (const track of unit.tracks.values()) {
            for (const region of track.regions.collection.asArray()) {
                if (region.type !== "note-region" || region.mute) {continue}
                const collection = region.optCollection
                if (collection.isEmpty()) {continue}
                const parts = collection.unwrap("optCollection").events.asArray()
                    .flatMap(adapter => adapter.parts())
                for (const cycle of LoopableRegion.locateLoops(region, region.position, region.complete)) {
                    for (const part of parts) {
                        const position = cycle.rawStart + part.position
                        if (position < cycle.regionStart || position >= cycle.regionEnd) {continue}
                        notes.push({
                            type: "note-event", position,
                            duration: Math.max(1, Math.min(part.duration, region.complete - position)),
                            pitch: part.pitch, cent: part.cent, velocity: part.velocity
                        })
                    }
                }
            }
        }
        return notes.sort((a, b) => a.position - b.position)
    }
    export const exportMidi = async (profile: ProjectProfile): Promise<void> => {
        const units = profile.project.rootBoxAdapter.audioUnits.adapters()
        const bpm = profile.project.timelineBox.bpm.getValue()
        const encoder = MidiFile.encoder()
        let trackCount = 0
        units.forEach((unit, unitIndex) => {
            if (unit.isOutput) {return}
            const notes = notesOfUnit(profile, unitIndex)
            if (notes.length === 0) {return}
            encoder.addTrack(NoteMidiExport.fromEvents(notes, {
                name: unit.label.length > 0 ? unit.label : "Track",
                bpm: trackCount === 0 ? bpm : undefined
            }))
            trackCount++
        })
        if (trackCount === 0) {
            RuntimeNotifier.notify({message: "No MIDI notes to export yet. Record or draw some notes first.", icon: "Info"})
            return
        }
        await Files.saveWithApproval({
            buffer: encoder.encode().toArrayBuffer() as ArrayBuffer,
            headline: "Save MIDI for Prosody Studio / Logic",
            message: `${trackCount} track${trackCount === 1 ? "" : "s"} at ${Math.round(bpm)} BPM. Drag into Prosody Studio or Logic Pro.`,
            suggestedName: `${ExportConfiguration.sanitizeFileName(profile.meta.name)} - MIDI.mid`
        })
    }
    export const exportLukedaw = async (profile: ProjectProfile): Promise<void> => {
        const {status, value: JSZip} = await ExternalLib.JSZip()
        if (status === "rejected") {
            RuntimeNotifier.notify({message: "Could not load ZIP packager for .lukedaw export.", icon: "Warning"})
            return
        }
        const units = profile.project.rootBoxAdapter.audioUnits.adapters().filter(unit => !unit.isOutput)
        if (units.length === 0) {
            RuntimeNotifier.notify({message: "No tracks to export yet. Add a track first.", icon: "Info"})
            return
        }
        const zip = new JSZip()
        const bpm = profile.project.timelineBox.bpm.getValue()
        const markers = profile.project.timelineBoxAdapter.markerTrack.events.asArray().map(marker => ({
            label: marker.label,
            bar: Math.max(1, Math.floor(marker.position / PPQN.Bar) + 1),
            colour: "#cfac77"
        }))
        const allAdapters = profile.project.rootBoxAdapter.audioUnits.adapters()
        const manifestTracks: Array<{
            readonly id: string, readonly name: string, readonly kind: string, readonly colour: string,
            readonly gainDb: number, readonly pan: number, readonly mute: boolean, readonly solo: boolean,
            readonly stem: string, readonly midi: string | null, readonly startBar: number
        }> = []
        units.forEach((unit, idx) => {
            const unitIndex = allAdapters.indexOf(unit)
            const notes = unitIndex >= 0 ? notesOfUnit(profile, unitIndex) : []
            const safeName = ExportConfiguration.sanitizeFileName(unit.label.length > 0 ? unit.label : `Track_${idx + 1}`)
            const midiRel = notes.length > 0 ? `midi/${String(idx + 1).padStart(2, "0")}_${safeName}.mid` : null
            if (midiRel !== null) {
                const trackEncoder = MidiFile.encoder()
                trackEncoder.addTrack(NoteMidiExport.fromEvents(notes, {name: safeName, bpm}))
                zip.file(midiRel, new Uint8Array(trackEncoder.encode().toArrayBuffer()))
            }
            manifestTracks.push({
                id: UUID.toString(unit.uuid),
                name: unit.label.length > 0 ? unit.label : `Track ${idx + 1}`,
                kind: midiRel !== null ? "midi" : "audio",
                colour: "#cfac77",
                gainDb: unit.box.volume.getValue(),
                pan: unit.box.panning.getValue(),
                mute: unit.box.mute.getValue(),
                solo: unit.box.solo.getValue(),
                stem: "",
                midi: midiRel,
                startBar: 1
            })
        })
        const manifest = TabletBehaviour.buildLukedawManifest({
            project: profile.meta.name,
            tempo: bpm,
            revision: `touch-${Date.now()}`,
            tracks: manifestTracks,
            markers
        })
        const manifestJson = JSON.stringify(manifest, null, 2)
        zip.file("tablet/manifest.json", manifestJson)
        zip.file("project.json", JSON.stringify({...manifest, format: "lukedaw/1"}, null, 2))
        const buffer = await zip.generateAsync({type: "arraybuffer"})
        const songFile = `${ExportConfiguration.sanitizeFileName(profile.meta.name)}.lukedaw`
        await Files.saveWithApproval({
            buffer,
            headline: "Send to Prosody Studio (.lukedaw)",
            message: `${manifestTracks.length} track${manifestTracks.length === 1 ? "" : "s"} + ${markers.length} marker${markers.length === 1 ? "" : "s"} at ${Math.round(bpm)} BPM. Open or Pull in Prosody Studio on Mac — all Mac VST3/AU plugins stay intact.`,
            suggestedName: songFile
        })
    }
}
