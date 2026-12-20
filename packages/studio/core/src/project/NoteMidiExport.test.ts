import {describe, expect, it} from "vitest"
import {EventCollection, NoteEvent} from "@opendaw/lib-dsp"
import {ControlType, MetaType, MidiFile} from "@opendaw/lib-midi"
import {NoteMidiExport} from "./NoteMidiExport"

const note = (position: number, velocity: number): NoteEvent =>
    ({type: "note-event", position, duration: 96, pitch: 60, cent: 0, velocity})

describe("NoteMidiExport", () => {
    it("never writes a note-on with velocity 0, which MIDI reads as a note-off", () => {
        const collection = EventCollection.create<NoteEvent>(NoteEvent.Comparator)
        collection.add(note(0, 0.0))
        collection.add(note(960, 1.0))
        const velocities = NoteMidiExport.fromCollection(collection).controlEvents.get(0)
            .filter(event => event.type === ControlType.NOTE_ON)
            .map(event => event.param1)
        expect(velocities).toEqual([1, 127])
    })
    it("writes named tracks with tempo as a format-1 file Logic can split", () => {
        const encoder = MidiFile.encoder()
        encoder.addTrack(NoteMidiExport.fromEvents([note(0, 0.8)], {name: "Piano", bpm: 74}))
        encoder.addTrack(NoteMidiExport.fromEvents([note(960, 0.8)], {name: "Synth"}))
        const decoded = MidiFile.decoder(encoder.encode().toArrayBuffer() as ArrayBuffer).decode()
        expect(decoded.formatType).toBe(1)
        expect(decoded.tracks.length).toBe(2)
        const names = decoded.tracks.map(track => track.metaEvents
            .find(event => event.type === MetaType.SEQUENCE_TRACK_NAME)?.value)
        expect(names).toEqual(["Piano", "Synth"])
        const tempo = decoded.tracks[0].metaEvents.find(event => event.type === MetaType.SET_TEMPO)?.value
        expect(tempo).toBeCloseTo(74, 0)
    })
})
