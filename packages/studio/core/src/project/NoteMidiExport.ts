import {ArrayMultimap, clamp, int, isDefined} from "@opendaw/lib-std"
import {EventCollection, EventSpan, NoteEvent, PPQN, ppqn} from "@opendaw/lib-dsp"
import {Channel, ControlEvent, ControlType, MetaEvent, MidiFile, MidiTrack} from "@opendaw/lib-midi"
import {Promises} from "@opendaw/lib-runtime"
import {Files} from "@opendaw/lib-dom"
import {NoteEventCollectionBoxAdapter} from "@opendaw/studio-adapters"

export namespace NoteMidiExport {
    export const fromCollection = <E extends NoteEvent>(collection: EventCollection<E>): MidiTrack =>
        fromEvents(collection.asArray())

    export const fromAdapter = (collection: NoteEventCollectionBoxAdapter): MidiTrack =>
        fromEvents(collection.events.asArray().flatMap(adapter => adapter.parts()))

    export type TrackOptions = {name?: string, bpm?: number}
    export const fromEvents = (notes: ReadonlyArray<NoteEvent>, options: TrackOptions = {}): MidiTrack => {
        const events: Array<ControlEvent> = []
        const toTicks = (position: ppqn, timeDivision: int = 96): int => Math.floor(position / PPQN.Quarter * timeDivision)
        for (const event of notes) {
            const velocity = clamp(Math.round(event.velocity * 127), 1, 127) // a note-on with 0 is a note-off
            events.push(new ControlEvent(toTicks(event.position), ControlType.NOTE_ON, event.pitch, velocity))
            events.push(new ControlEvent(toTicks(EventSpan.complete(event)), ControlType.NOTE_OFF, event.pitch, 0))
        }
        const metaEvents: Array<MetaEvent> = []
        if (isDefined(options.name) && options.name.length > 0) {metaEvents.push(MetaEvent.trackName(options.name))}
        if (isDefined(options.bpm) && options.bpm > 0) {metaEvents.push(MetaEvent.tempo(options.bpm))}
        return new MidiTrack(new ArrayMultimap<Channel, ControlEvent>([[0, events]], ControlEvent.Comparator), metaEvents)
    }

    export const toFile = async (collection: NoteEventCollectionBoxAdapter, suggestedName: string = "notes.mid") => {
        const encoder = MidiFile.encoder()
        encoder.addTrack(fromAdapter(collection))
        return Promises.tryCatch(Files.save(encoder.encode().toArrayBuffer() as ArrayBuffer, {
            types: [{
                description: "Midi File",
                accept: {"application/octet-stream": [".mid", ".midi"]}
            }], suggestedName
        }))
    }
}