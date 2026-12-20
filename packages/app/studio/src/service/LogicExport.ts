import {RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {LoopableRegion, NoteEvent} from "@opendaw/lib-dsp"
import {Files} from "@opendaw/lib-dom"
import {MidiFile} from "@opendaw/lib-midi"
import {ExportConfiguration} from "@opendaw/studio-adapters"
import {MixdownSection, NoteMidiExport, ProjectProfile} from "@opendaw/studio-core"
import {Mixdowns} from "@/service/Mixdowns"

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
            headline: "Save MIDI for Logic",
            message: `${trackCount} track${trackCount === 1 ? "" : "s"} at ${Math.round(bpm)} BPM. In Logic, drag this file onto the tracks area; each track lands separately.`,
            suggestedName: `${ExportConfiguration.sanitizeFileName(profile.meta.name)} - MIDI for Logic.mid`
        })
    }
}
