import css from "./MidiLaneEditor.sass?inline"
import {TabletBehaviour} from "@/ui/TabletBehaviour"
import {Html} from "@opendaw/lib-dom"
import {clamp, isDefined, Lifecycle, ObservableValue, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Interpolation, PPQN} from "@opendaw/lib-dsp"
import {Field, Vertex} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {
    AudioUnitBox, MacroModulatorBox, TidalDeviceBox, TrackBox, ValueEventBox, ValueRegionBox
} from "@opendaw/studio-boxes"
import {InterpolationFieldAdapter, Modulators, TrackType} from "@opendaw/studio-adapters"
import {EffectFactories, Project, TimelineRange} from "@opendaw/studio-core"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader.ts"

// Tablet DAW fork (pass 52): Logic-style editor lanes under the piano roll.
// The engine has no CC events inside note regions, so each lane drives the
// closest real mechanism and says so in its hint:
//  - Volume: automation region on the track volume parameter.
//  - Modulation: automation of a labelled "Modulation" Tidal depth
//    (tremolo/autopan), created silent on first draw.
//  - Sustain: pedal on/off spans stored as automation on a labelled
//    "Sustain pedal" macro; drawing a span holds notes ending inside it
//    until pedal-up by extending their lengths (the same way recording
//    with the pedal bakes sustain in). One undo step per drag.

const className = Html.adoptStyleSheet(css, "MidiLaneEditor")

export type MidiLane = "velocity" | "sustain" | "modulation" | "volume"

type Construct = {
    lifecycle: Lifecycle
    project: Project
    range: TimelineRange
    reader: NoteEventOwnerReader
    lane: ObservableValue<MidiLane>
}

type Point = {position: number, value: number}

const Hints: Record<Exclude<MidiLane, "velocity">, string> = {
    sustain: "Sustain pedal: drag in the top half to hold notes until pedal-up, drag in the bottom half to clear. Holds are baked into note lengths — Undo restores.",
    modulation: "Modulation: drag to draw. Drives the depth of a Modulation effect on this track (created on first draw).",
    volume: "Volume: drag to draw this track's volume (-30 dB bottom, +6 dB top, 0 dB near the top)."
}

export const MidiLaneEditor = ({lifecycle, project, range, reader, lane}: Construct) => {
    const {editing, boxGraph} = project
    const canvas: HTMLCanvasElement = <canvas/>
    const hint: HTMLDivElement = <div className="lane-hint"/>
    const draft: {points: Array<Point>} = {points: []}

    const audioUnit = (): AudioUnitBox | undefined =>
        reader.trackBoxAdapter.mapOr(track => track.audioUnit, undefined)

    const findModulation = (): TidalDeviceBox | undefined => {
        const unit = audioUnit()
        if (!isDefined(unit)) {return undefined}
        return unit.audioEffects.pointerHub.incoming()
            .map(({box}) => box)
            .find((box): box is TidalDeviceBox =>
                box instanceof TidalDeviceBox && box.label.getValue() === "Modulation")
    }

    const findMacro = (label: string): MacroModulatorBox | undefined =>
        boxGraph.boxes().find((box): box is MacroModulatorBox =>
            box instanceof MacroModulatorBox && box.label.getValue() === label)

    // The automation target field for the current lane, creating the labelled
    // device/macro on first use. Call only inside editing.modify when creating.
    const targetField = (create: boolean): Vertex<Pointers.Automation | Pointers> | undefined => {
        const unit = audioUnit()
        if (!isDefined(unit)) {return undefined}
        switch (lane.getValue()) {
            case "volume":
                return unit.volume
            case "modulation": {
                const existing = findModulation()
                if (isDefined(existing)) {return existing.depth}
                if (!create) {return undefined}
                const box = project.api.insertEffect(unit.audioEffects, EffectFactories.AudioNamed.Tidal)
                if (box instanceof TidalDeviceBox) {
                    box.label.setValue("Modulation")
                    box.depth.setValue(0)
                    return box.depth
                }
                return undefined
            }
            case "sustain": {
                const existing = findMacro("Sustain pedal")
                if (isDefined(existing)) {return existing.value}
                if (!create) {return undefined}
                const macro = Modulators.createMacro(project, "Sustain pedal")
                macro.bipolar.setValue(false)
                macro.value.setValue(0)
                return macro.value
            }
            default:
                return undefined
        }
    }

    const automationTrack = (target: Vertex<Pointers.Automation | Pointers>, create: boolean): TrackBox | undefined => {
        const unit = audioUnit()
        if (!isDefined(unit)) {return undefined}
        const existing = unit.tracks.pointerHub.incoming()
            .map(({box}) => box)
            .find((box): box is TrackBox => box instanceof TrackBox &&
                box.type.getValue() === TrackType.Value &&
                box.target.targetVertex.mapOr(vertex => vertex.address.equals(target.address), false))
        if (isDefined(existing) || !create) {return existing}
        return TrackBox.create(boxGraph, UUID.generate(), box => {
            box.index.setValue(unit.tracks.pointerHub.incoming().length)
            box.type.setValue(TrackType.Value)
            box.tracks.refer(unit.tracks)
            box.target.refer(target)
        })
    }

    const laneRegion = (track: TrackBox, create: boolean): ValueRegionBox | undefined => {
        const start = reader.position
        const end = reader.position + reader.duration
        const existing = track.regions.pointerHub.incoming()
            .map(({box}) => box)
            .find((box): box is ValueRegionBox => box instanceof ValueRegionBox &&
                box.position.getValue() < end &&
                box.position.getValue() + box.duration.getValue() > start)
        if (isDefined(existing) || !create) {return existing}
        const label = lane.getValue() === "sustain" ? "Sustain pedal"
            : lane.getValue() === "modulation" ? "Modulation" : "Volume"
        const created = project.api.createTrackRegion(track, start, Math.max(PPQN.Bar, reader.duration),
            {name: label})
        return created.mapOr(box => box instanceof ValueRegionBox ? box : undefined, undefined)
    }

    const regionEvents = (region: ValueRegionBox): Array<ValueEventBox> => {
        const collection = region.events.targetVertex.mapOr(vertex => vertex.box, undefined)
        if (!isDefined(collection) || !("events" in collection)) {return []}
        return (collection as {events: {pointerHub: {incoming(): Array<{box: unknown}>}}})
            .events.pointerHub.incoming()
            .map(({box}) => box)
            .filter((box): box is ValueEventBox => box instanceof ValueEventBox)
    }

    const storedPoints = (): Array<Point> => {
        const target = targetField(false)
        if (!isDefined(target)) {return []}
        const track = automationTrack(target, false)
        if (!isDefined(track)) {return []}
        const region = laneRegion(track, false)
        if (!isDefined(region)) {return []}
        return regionEvents(region)
            .map(box => ({
                position: region.position.getValue() + box.position.getValue(),
                value: lane.getValue() === "volume" ? TabletBehaviour.volumeDbToLane(box.value.getValue()) : box.value.getValue()
            }))
            .sort((left, right) => left.position - right.position)
    }

    const draw = (): void => {
        const current = lane.getValue()
        hint.textContent = current === "velocity" ? "" : Hints[current]
        const {clientWidth: width, clientHeight: height} = canvas
        if (width === 0 || height === 0) {return}
        const ratio = devicePixelRatio || 1
        if (canvas.width !== width * ratio) {canvas.width = width * ratio}
        if (canvas.height !== height * ratio) {canvas.height = height * ratio}
        const context = canvas.getContext("2d")
        if (!isDefined(context) || context === null) {return}
        context.setTransform(ratio, 0, 0, ratio, 0, 0)
        context.clearRect(0, 0, width, height)
        const yFor = (value: number): number => (1 - clamp(value, 0, 1)) * (height - 16) + 8
        context.strokeStyle = "rgba(255,255,255,0.12)"
        context.lineWidth = 1
        for (let step = 0; step <= 4; step++) {
            const y = yFor(step / 4)
            context.beginPath()
            context.moveTo(0, y)
            context.lineTo(width, y)
            context.stroke()
        }
        const points = draft.points.length > 0
            ? [...storedPoints().filter(point =>
                point.position < draft.points[0].position ||
                point.position > draft.points[draft.points.length - 1].position),
                ...draft.points].sort((left, right) => left.position - right.position)
            : storedPoints()
        context.strokeStyle = "hsl(145, 65%, 55%)"
        context.fillStyle = "hsla(145, 65%, 45%, 0.35)"
        context.lineWidth = 3
        if (current === "sustain") {
            let spanStart: number | undefined
            const spans: Array<[number, number]> = []
            points.forEach(point => {
                if (point.value > 0.5 && !isDefined(spanStart)) {spanStart = point.position}
                if (point.value <= 0.5 && isDefined(spanStart)) {
                    spans.push([spanStart, point.position])
                    spanStart = undefined
                }
            })
            if (isDefined(spanStart)) {spans.push([spanStart, reader.position + reader.duration])}
            spans.forEach(([from, to]) => {
                const x0 = range.unitToX(from)
                const x1 = range.unitToX(to)
                context.fillRect(x0, 8, Math.max(4, x1 - x0), height / 2 - 8)
                context.strokeRect(x0, 8, Math.max(4, x1 - x0), height / 2 - 8)
            })
            context.fillStyle = "rgba(255,255,255,0.55)"
            context.font = "13px sans-serif"
            context.fillText("Pedal down", 10, 24)
            context.fillText("Pedal up / clear", 10, height - 12)
        } else if (points.length > 0) {
            context.beginPath()
            points.forEach((point, index) => {
                const x = range.unitToX(point.position)
                const y = yFor(point.value)
                if (index === 0) {context.moveTo(x, y)} else {context.lineTo(x, y)}
            })
            context.stroke()
            context.fillStyle = "hsl(145, 65%, 60%)"
            points.forEach(point => {
                context.beginPath()
                context.arc(range.unitToX(point.position), yFor(point.value), 5, 0, Math.PI * 2)
                context.fill()
            })
        } else {
            context.fillStyle = "rgba(255,255,255,0.55)"
            context.font = "15px sans-serif"
            context.fillText(`Drag here to draw ${current}`, 12, height / 2)
        }
    }

    const sampleDraft = (points: Array<Point>): Array<Point> => {
        if (points.length === 0) {return []}
        const sorted = [...points].sort((left, right) => left.position - right.position)
        const from = Math.round(sorted[0].position / PPQN.SemiQuaver) * PPQN.SemiQuaver
        const to = Math.round(sorted[sorted.length - 1].position / PPQN.SemiQuaver) * PPQN.SemiQuaver
        const sampled: Array<Point> = []
        for (let position = from; position <= Math.max(from, to); position += PPQN.SemiQuaver) {
            const before = [...sorted].reverse().find(point => point.position <= position) ?? sorted[0]
            const after = sorted.find(point => point.position >= position) ?? sorted[sorted.length - 1]
            const span = after.position - before.position
            const value = span <= 0 ? after.value
                : before.value + (after.value - before.value) * (position - before.position) / span
            sampled.push({position, value: clamp(value, 0, 1)})
        }
        return sampled
    }

    const commit = (): void => {
        const points = sampleDraft(draft.points)
        draft.points = []
        if (points.length === 0) {draw(); return}
        const from = points[0].position
        const to = points[points.length - 1].position
        editing.modify(() => {
            const target = targetField(true)
            if (!isDefined(target)) {return}
            const track = automationTrack(target, true)
            if (!isDefined(track)) {return}
            const region = laneRegion(track, true)
            if (!isDefined(region)) {return}
            const collection = region.events.targetVertex.mapOr(vertex => vertex.box, undefined)
            if (!isDefined(collection) || !("events" in collection)) {return}
            const eventsField = (collection as {events: Field<Pointers.ValueEvents>}).events
            regionEvents(region)
                .filter(box => {
                    const absolute = region.position.getValue() + box.position.getValue()
                    return absolute >= from && absolute <= to
                })
                .forEach(box => box.delete())
            const sustain = lane.getValue() === "sustain"
            points.forEach(point => {
                ValueEventBox.create(boxGraph, UUID.generate(), box => {
                    box.position.setValue(Math.max(0, Math.round(point.position - region.position.getValue())))
                    box.value.setValue(sustain ? (point.value > 0.5 ? 1 : 0) : lane.getValue() === "volume" ? TabletBehaviour.volumeLaneToDb(point.value) : point.value)
                    box.events.refer(eventsField)
                    InterpolationFieldAdapter.write(box.interpolation,
                        sustain ? Interpolation.None : Interpolation.Linear)
                })
            })
            if (sustain) {
                // Hold every note that would end inside a pedal-down span
                // until pedal-up, like recording with the pedal held.
                let spanStart: number | undefined
                const spans: Array<[number, number]> = []
                points.forEach(point => {
                    if (point.value > 0.5 && !isDefined(spanStart)) {spanStart = point.position}
                    if (point.value <= 0.5 && isDefined(spanStart)) {
                        spans.push([spanStart, point.position])
                        spanStart = undefined
                    }
                })
                if (isDefined(spanStart)) {spans.push([spanStart, to + PPQN.SemiQuaver])}
                spans.forEach(([spanFrom, spanTo]) => {
                    const contentFrom = spanFrom - reader.offset
                    const contentTo = spanTo - reader.offset
                    reader.content.events.asArray().forEach(note => {
                        const end = note.position + note.duration
                        if (note.position < contentTo && end > contentFrom && end < contentTo) {
                            note.box.duration.setValue(Math.round(contentTo - note.position))
                        }
                    })
                })
            }
        })
        draw()
    }

    const pointerPoint = (event: PointerEvent): Point => {
        const rect = canvas.getBoundingClientRect()
        const position = range.xToUnit(event.clientX - rect.left)
        const value = 1 - (event.clientY - rect.top - 8) / Math.max(1, rect.height - 16)
        return {position: Math.max(0, position), value: clamp(value, 0, 1)}
    }
    let drawing = false
    canvas.addEventListener("pointerdown", event => {
        drawing = true
        canvas.setPointerCapture(event.pointerId)
        draft.points = [pointerPoint(event)]
        draw()
    })
    canvas.addEventListener("pointermove", event => {
        if (!drawing) {return}
        draft.points.push(pointerPoint(event))
        draw()
    })
    const finish = (): void => {
        if (!drawing) {return}
        drawing = false
        commit()
    }
    canvas.addEventListener("pointerup", finish)
    canvas.addEventListener("pointercancel", finish)

    lifecycle.ownAll(
        lane.subscribe(draw),
        range.subscribe(draw),
        reader.subscribeChange(draw),
        Html.watchResize(canvas, draw)
    )
    draw()
    return <div className={className}>{canvas}{hint}</div>
}
