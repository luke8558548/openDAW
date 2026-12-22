import {afterEach, describe, expect, it, vi} from "vitest"
import {
    DefaultObservableValue,
    Exec,
    isDefined,
    MutableObservableOption,
    Notifier,
    Observer,
    Option,
    Procedure,
    Terminable,
    UUID
} from "@opendaw/lib-std"
import {ppqn, PPQN} from "@opendaw/lib-dsp"
import {MidiData} from "@opendaw/lib-midi"
import {AudioUnitBox, CaptureMidiBox, NeonDeviceBox, SamplerDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, TransportAnchor} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "../project/ProjectEnv"
import type {EngineWorklet} from "../EngineWorklet"
import type {RecordingStart} from "../Engine"
import type {ContextClock, MidiInputMessage, MidiInputPort} from "../io"

// The retroactive capture keeps what an armed MIDI track played while nothing recorded. Every key is stamped
// with the context time that was audible when it was pressed. While the transport runs, the notes are placed
// on the transport the engine reported (start, wraps), while it stands still, in seconds at the tempo.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createFakeWorklet = () => ({
    playbackTimestamp: new DefaultObservableValue(0),
    countInBeatsRemaining: new DefaultObservableValue(0),
    compensationLatency: new DefaultObservableValue(0),
    compensationExceeded: new DefaultObservableValue(false),
    position: new DefaultObservableValue<ppqn>(0),
    bpm: new DefaultObservableValue(120),
    isPlaying: new DefaultObservableValue(false),
    isRecording: new DefaultObservableValue(false),
    isCountingIn: new DefaultObservableValue(false),
    markerState: new DefaultObservableValue(null),
    cpuLoad: new DefaultObservableValue(0),
    recordingStart: new MutableObservableOption<RecordingStart>(),
    anchors: new Notifier<ReadonlyArray<TransportAnchor>>(),
    subscribeTransportAnchors(observer: Observer<ReadonlyArray<TransportAnchor>>) {return this.anchors.subscribe(observer)},
    noteSignals: [] as Array<{type: string, pitch?: number, cent?: number}>,
    noteSignal(signal: {type: string, pitch?: number, cent?: number}) {this.noteSignals.push(signal)},
    overrides: [] as Array<{uuid: string, key: number, value: boolean | number}>,
    overrideDeviceField(uuid: UUID.Bytes, key: number, value: boolean | number) {
        this.overrides.push({uuid: UUID.toString(uuid), key, value})
    },
    preferences: {update: () => {}, subscribeAll: () => Terminable.Empty}
})

const createFakeInput = () => {
    const messages = new Notifier<MidiInputMessage>()
    const input: MidiInputPort = {
        subscribe: (_deviceId: Option<string>, observer: Procedure<MidiInputMessage>) => messages.subscribe(observer),
        subscribeDevicesChanged: (_observer: Exec) => Terminable.Empty
    }
    return {input, messages}
}

const setup = async (storeArmed: boolean = true, instrument?: "sampler" | "neon") => {
    const {Project} = await import("../project/Project")
    const {CaptureMidi} = await import("./CaptureMidi")
    const audioContext = {currentTime: 0, sampleRate: 48_000, outputLatency: 0}
    const clock = {now: 0}
    vi.spyOn(performance, "now").mockImplementation(() => clock.now)
    const contextClock: ContextClock = {audibleTimeAt: (performanceTime: number) => performanceTime / 1000.0}
    const env = {audioContext, storeArmed} as unknown as ProjectEnv
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project = Project.fromSkeleton(env, skeleton)
    const worklet = createFakeWorklet()
    project.engine.setWorklet(worklet as unknown as EngineWorklet)
    const {primaryAudioUnitBox, rootBox, primaryAudioBusBox} = skeleton.mandatoryBoxes
    const placed = project.editing.modify(() => {
        const unit = isDefined(instrument)
            ? AudioUnitBox.create(project.boxGraph, UUID.generate(), box => {
                box.collection.refer(rootBox.audioUnits)
                box.output.refer(primaryAudioBusBox.input)
            })
            : primaryAudioUnitBox
        const device = instrument === "sampler"
            ? SamplerDeviceBox.create(project.boxGraph, UUID.generate(), box => box.host.refer(unit.input))
            : instrument === "neon"
                ? NeonDeviceBox.create(project.boxGraph, UUID.generate(), box => box.host.refer(unit.input))
                : undefined
        const box = CaptureMidiBox.create(project.boxGraph, UUID.generate())
        unit.capture.refer(box)
        return {unit, device, box}
    }).unwrap("CaptureMidiBox")
    const captureBox = placed.box
    const {input, messages} = createFakeInput()
    const capture = new CaptureMidi(project.captureDevices, placed.unit, captureBox, input, contextClock)
    capture.armed.setValue(true)
    await Promise.resolve()
    const at = (seconds: number) => {clock.now = seconds * 1000.0}
    const key = (pitch: number, from: number, to: number) => {
        at(from)
        messages.notify({data: MidiData.noteOn(0, pitch, 127), timeStamp: clock.now})
        at(to)
        messages.notify({data: MidiData.noteOff(0, pitch), timeStamp: clock.now})
    }
    const play = (contextTime: number, position: ppqn) => {
        worklet.anchors.notify([{kind: "start", contextTime, position, recording: false}])
        worklet.isPlaying.setValue(true)
    }
    const jump = (contextTime: number, position: ppqn) =>
        worklet.anchors.notify([{kind: "jump", contextTime, position, recording: false}])
    const loop = (from: ppqn, to: ppqn) => project.editing.modify(() => {
        const {loopArea} = project.timelineBox
        loopArea.from.setValue(from)
        loopArea.to.setValue(to)
        loopArea.enabled.setValue(true)
    })
    const resolve = () => capture.resolveCapture().unwrap("nothing captured")
    return {project, worklet, audioContext, capture, captureBox, device: placed.device, messages, at, key, play, jump, loop, resolve}
}

const seconds = (pulses: ppqn) => PPQN.pulsesToSeconds(pulses, 120)
const shape = ({notes}: { notes: ReadonlyArray<{ position: ppqn, duration: ppqn }> }) =>
    notes.map(({position, duration}) => [position, duration].map(value => Math.round(value)))

describe("CaptureMidi", () => {
    afterEach(() => {vi.restoreAllMocks()})

    it("captures in seconds at the tempo while the transport stands still", async () => {
        const {key, resolve, at} = await setup()
        key(60, 10.0, 10.25)
        key(62, 10.5, 10.75)
        at(11.0)
        const result = resolve()
        expect(result.mode).toBe("stopped")
        expect(shape(result)).toEqual([[0, PPQN.Quarter / 2], [PPQN.Quarter, PPQN.Quarter / 2]])
    })

    it("places the notes on the transport the engine reported while it runs", async () => {
        const {key, play, resolve, at} = await setup()
        play(1.0, PPQN.Bar)
        key(60, 1.0 + seconds(PPQN.Quarter), 1.0 + seconds(PPQN.Quarter * 2))
        key(62, 1.0 + seconds(PPQN.Quarter * 3), 1.0 + seconds(PPQN.Quarter * 3 + 100))
        at(2.0)
        const result = resolve()
        expect(result.mode).toBe("playing")
        expect(Math.round(result.origin)).toBe(PPQN.Bar + PPQN.Quarter)
        expect(shape(result)).toEqual([[0, PPQN.Quarter], [PPQN.Quarter * 2, 100]])
    })

    it("keeps counting across a loop wrap, so a phrase over the loop end stays in order", async () => {
        const {key, play, jump, loop, resolve, at} = await setup()
        loop(0, PPQN.Bar)
        play(1.0, 0)
        jump(1.0 + seconds(PPQN.Bar), 0)
        key(60, 1.0 + seconds(PPQN.Bar - PPQN.Quarter), 1.0 + seconds(PPQN.Bar - PPQN.Quarter / 2))
        key(62, 1.0 + seconds(PPQN.Bar + PPQN.Quarter / 2), 1.0 + seconds(PPQN.Bar + PPQN.Quarter))
        at(4.0)
        const result = resolve()
        expect(Math.round(result.origin)).toBe(PPQN.Bar - PPQN.Quarter)
        expect(shape(result)).toEqual([[0, PPQN.Quarter / 2], [PPQN.Quarter * 3 / 2, PPQN.Quarter / 2]])
    })

    it("begins at the render clock when armed while the transport already ran", async () => {
        const {worklet, audioContext, key, resolve, at} = await setup()
        audioContext.currentTime = 5.0
        worklet.position.setValue(PPQN.Bar * 2)
        worklet.isPlaying.setValue(true)
        key(60, 5.0 + seconds(PPQN.Quarter), 5.0 + seconds(PPQN.Quarter * 2))
        at(6.0)
        expect(Math.round(resolve().origin)).toBe(PPQN.Bar * 2 + PPQN.Quarter)
    })

    it("holds notes while the sustain pedal is down and releases them on pedal up", async () => {
        const {messages, resolve, at} = await setup()
        const send = (seconds: number, data: Uint8Array) => {
            at(seconds)
            messages.notify({data, timeStamp: seconds * 1000.0})
        }
        send(10.0, MidiData.control(0, 64, 127))
        send(10.0, MidiData.noteOn(0, 60, 127))
        send(10.25, MidiData.noteOff(0, 60))
        send(10.5, MidiData.noteOn(0, 64, 127))
        send(10.75, MidiData.noteOff(0, 64))
        send(11.0, MidiData.control(0, 64, 0))
        at(11.0)
        expect(shape(resolve())).toEqual([[0, PPQN.Quarter * 2], [PPQN.Quarter, PPQN.Quarter]])
    })
    it("counts the notes the capture holds", async () => {
        const {capture, key} = await setup()
        key(60, 1.0, 1.1)
        key(62, 1.2, 1.3)
        expect(capture.captureNoteOnCount.getValue()).toBe(2)
        capture.resetCapture()
        expect(capture.captureNoteOnCount.getValue()).toBe(0)
        expect(capture.resolveCapture().isEmpty()).toBe(true)
    })
    it("stores arming in its box without an undo step, so a reload can arm it again", async () => {
        const {project, capture, captureBox} = await setup()
        expect(captureBox.armed.getValue()).toBe(true)
        capture.armed.setValue(false)
        expect(captureBox.armed.getValue()).toBe(false)
        capture.armed.setValue(true)
        project.editing.undo()
        expect(captureBox.isAttached(), "the only undo step is creating the capture").toBe(false)
    })
    it("bends a held sampler note via transpose+tune overrides and clears at centre", async () => {
        const {worklet, capture, device, messages, at} = await setup(true, "sampler")
        const send = (data: Uint8Array) => messages.notify({data, timeStamp: 0})
        at(1.0)
        send(MidiData.noteOn(0, 60, 100))
        // full pitch bend up while the note is held: +200 cents total
        send(new Uint8Array([0xE0, 0x7F, 0x7F]))
        expect(capture.pitchBendCent.getValue()).toBeCloseTo(200, 0)
        const deviceUuid = UUID.toString(device!.address.uuid)
        const bendOverrides = worklet.overrides.filter(entry => entry.uuid === deviceUuid)
        const transpose = bendOverrides.find(entry => entry.key === 24)
        const tune = bendOverrides.find(entry => entry.key === 25)
        expect(Number(transpose?.value) * 100 + Number(tune?.value)).toBeCloseTo(200, 0)
        // a note started while bent carries no extra cent (no double bend)
        send(MidiData.noteOn(0, 64, 100))
        const noteOns = worklet.noteSignals.filter(signal => signal.type === "note-on")
        expect(noteOns.at(-1)?.cent).toBe(0)
        // spring back to centre clears exactly the bent keys with NaN
        worklet.overrides.length = 0
        send(new Uint8Array([0xE0, 0x00, 0x40]))
        expect(capture.pitchBendCent.getValue()).toBe(0)
        expect(worklet.overrides.map(entry => entry.key).sort()).toEqual([24, 25])
        expect(worklet.overrides.every(entry => Number.isNaN(entry.value))).toBe(true)
    })
    it("maps CC1 to a sampler filter sweep and clears it at zero", async () => {
        const {worklet, capture, messages} = await setup(true, "sampler")
        messages.notify({data: MidiData.control(0, 1, 127), timeStamp: 0})
        expect(capture.modulation.getValue()).toBe(1)
        const byKey = new Map(worklet.overrides.map(entry => [entry.key, entry.value]))
        expect(byKey.get(30)).toBe(2)
        expect(Number(byKey.get(31))).toBeCloseTo(19_000, -2)
        expect(Number(byKey.get(32))).toBeCloseTo(0.7)
        worklet.overrides.length = 0
        messages.notify({data: MidiData.control(0, 1, 0), timeStamp: 0})
        expect(capture.modulation.getValue()).toBe(0)
        expect(worklet.overrides.map(entry => entry.key).sort()).toEqual([30, 31, 32])
        expect(worklet.overrides.every(entry => Number.isNaN(entry.value))).toBe(true)
    })
    it("maps bend and CC1 to Neon tune and vibrato depth", async () => {
        const {worklet, messages} = await setup(true, "neon")
        messages.notify({data: new Uint8Array([0xE0, 0x00, 0x00]), timeStamp: 0})
        messages.notify({data: MidiData.control(0, 1, 127), timeStamp: 0})
        const byKey = new Map(worklet.overrides.map(entry => [entry.key, entry.value]))
        expect(byKey.get(16)).toBe(-200)
        // vibrato depth/rate are nested paths, packed into one override key
        expect(byKey.get(21 | (5 << 8))).toBe(35)
        expect(byKey.get(21 | (4 << 8))).toBe(28)
    })
    it("keeps note-on cent for instruments without a live tune", async () => {
        const {worklet, messages} = await setup()
        messages.notify({data: new Uint8Array([0xE0, 0x7F, 0x7F]), timeStamp: 0})
        messages.notify({data: MidiData.noteOn(0, 60, 100), timeStamp: 0})
        const noteOn = worklet.noteSignals.find(signal => signal.type === "note-on")
        expect(noteOn?.cent).toBeCloseTo(200, 0)
        expect(worklet.overrides).toEqual([])
    })
    it("clears wheel overrides when disarmed", async () => {
        const {worklet, capture, messages} = await setup(true, "sampler")
        messages.notify({data: new Uint8Array([0xE0, 0x7F, 0x7F]), timeStamp: 0})
        messages.notify({data: MidiData.control(0, 1, 127), timeStamp: 0})
        worklet.overrides.length = 0
        capture.armed.setValue(false)
        expect(capture.pitchBendCent.getValue()).toBe(0)
        expect(capture.modulation.getValue()).toBe(0)
        expect(worklet.overrides.length).toBeGreaterThan(0)
        expect(worklet.overrides.every(entry => Number.isNaN(entry.value))).toBe(true)
    })
    it("leaves its box untouched when the project env does not opt into storing arming", async () => {
        const {project, capture, captureBox} = await setup(false)
        const transactions = vi.fn()
        project.boxGraph.subscribeToAllUpdates({onUpdate: transactions})
        expect(captureBox.armed.getValue()).toBe(false)
        capture.armed.setValue(false)
        capture.armed.setValue(true)
        expect(captureBox.armed.getValue()).toBe(false)
        expect(transactions).not.toHaveBeenCalled()
    })
})
