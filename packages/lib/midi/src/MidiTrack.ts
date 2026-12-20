import {ArrayMultimap, ByteArrayOutput, int, isDefined} from "@opendaw/lib-std"
import {Channel} from "./Channel"
import {ControlEvent} from "./ControlEvent"
import {MetaEvent, MetaType} from "./MetaType"
import {MidiFileDecoder} from "./MidiFileDecoder"
import {ControlType} from "./ControlType"

export class MidiTrack {
    static decode(decoder: MidiFileDecoder): MidiTrack {
        const controlEvents: ArrayMultimap<Channel, ControlEvent> = new ArrayMultimap<Channel, ControlEvent>()
        const metaEvents: Array<MetaEvent> = []
        let ticks: int = 0
        let eventType: int = 0
        let channel: Channel = 0
        while (true) {
            const varLen = decoder.readVarLen()
            const b = decoder.readByte() & 0xff
            if (b < 0xf0) {
                // 0x00....0xEF (MidiControl)
                ticks += varLen
                if (b < 0x80) {
                    // running mode, use the last eventType/channel!
                    decoder.skip(-1)
                } else {
                    eventType = b & 0xf0
                    channel = b & 0x0f
                }
                const event = ControlEvent.decode(decoder, eventType, ticks)
                if (isDefined(event)) {
                    controlEvents.add(channel, event)
                }
            } else if (b < 0xf8) {
                decoder.skipSysEx(b) // 0xF0....0xF7
            } else {
                // 0xF8....0xFF
                ticks += varLen
                const event: MetaEvent | null = MetaEvent.decode(decoder, ticks)
                if (event !== null) {
                    metaEvents.push(event)
                    if (event.type === MetaType.END_OF_TRACK) {
                        break
                    }
                }
            }
        }
        return new MidiTrack(controlEvents, metaEvents)
    }

    static createEmpty(umpGroup?: int): MidiTrack {
        return new MidiTrack(new ArrayMultimap<Channel, ControlEvent>(), [], umpGroup)
    }

    constructor(readonly controlEvents: ArrayMultimap<Channel, ControlEvent>,
                readonly metaEvents: Array<MetaEvent>,
                readonly umpGroup?: int) {}

    encode(): ArrayBufferLike {
        const output = ByteArrayOutput.create()
        const writeVarInt = (value: int): void => {
            if (value <= 0x7F) {
                output.writeByte(value)
            } else {
                let i = value
                const bytes: Array<int> = []
                bytes.push(i & 0x7F)
                i >>= 7
                while (i) {
                    let b = i & 0x7F | 0x80
                    bytes.push(b)
                    i >>= 7
                }
                bytes.reverse().forEach(byte => output.writeByte(byte))
            }
        }
        const writeMeta = (event: MetaEvent): void => {
            output.writeByte(0xff)
            output.writeByte(event.type)
            if (event.type === MetaType.SEQUENCE_TRACK_NAME && typeof event.value === "string") {
                const bytes = new TextEncoder().encode(event.value)
                writeVarInt(bytes.length)
                bytes.forEach(byte => output.writeByte(byte))
            } else if (event.type === MetaType.SET_TEMPO && typeof event.value === "number" && event.value > 0) {
                const microseconds = Math.round(60_000_000 / event.value)
                writeVarInt(3)
                output.writeByte((microseconds >> 16) & 0xff)
                output.writeByte((microseconds >> 8) & 0xff)
                output.writeByte(microseconds & 0xff)
            } else {
                writeVarInt(0)
            }
        }
        const controls: Array<{channel: Channel, event: ControlEvent}> = []
        this.controlEvents.forEach((channel, events) => events.forEach(event => controls.push({channel, event})))
        controls.sort((a, b) => a.event.ticks - b.event.ticks)
        const metas = this.metaEvents.filter(event => event.type !== MetaType.END_OF_TRACK)
            .slice().sort((a, b) => a.ticks - b.ticks)
        let ticks = 0
        let lastEventTypeByte = -1
        let metaIndex = 0
        const flushMetas = (upTo: int): void => {
            while (metaIndex < metas.length && metas[metaIndex].ticks <= upTo) {
                writeVarInt(Math.max(0, metas[metaIndex].ticks - ticks))
                ticks = Math.max(ticks, metas[metaIndex].ticks)
                writeMeta(metas[metaIndex])
                lastEventTypeByte = -1
                metaIndex++
            }
        }
        controls.forEach(({channel, event}) => {
            flushMetas(event.ticks)
            writeVarInt(event.ticks - ticks)
            if (event.type === ControlType.NOTE_ON || event.type === ControlType.NOTE_OFF) {
                const eventTypeByte = 0x90 | channel
                if (eventTypeByte !== lastEventTypeByte) {
                    output.writeByte(eventTypeByte)
                }
                output.writeByte(event.param0)
                output.writeByte(event.param1)
                lastEventTypeByte = eventTypeByte
            } else {
                console.warn("Unknown ControlType")
            }
            ticks = event.ticks
        })
        flushMetas(Number.MAX_SAFE_INTEGER)
        writeVarInt(0)
        output.writeByte(0xff)
        output.writeByte(MetaType.END_OF_TRACK)
        writeVarInt(0)
        return output.toArrayBuffer()
    }
}
