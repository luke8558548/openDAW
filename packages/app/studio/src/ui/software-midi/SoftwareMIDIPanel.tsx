import css from "./SoftwareMIDIPanel.sass?inline"
import {Dragging, Events, Html, Shortcut, ShortcutManager} from "@opendaw/lib-dom"
import {
    Arrays,
    asInstanceOf,
    byte,
    clamp,
    DefaultObservableValue,
    int,
    isDefined,
    isInstanceOf,
    isUndefined,
    Lifecycle,
    Nullable,
    Option,
    ParseResult,
    Predicates,
    StringResult,
    Terminable,
    UUID
} from "@opendaw/lib-std"
import {createElement, DomElement} from "@opendaw/lib-jsx"
import {PianoRollLayout} from "@/ui/PianoRollLayout"
import {MenuItem, MidiDevices} from "@opendaw/studio-core"
import {AudioUnitBoxAdapter} from "@opendaw/studio-adapters"
import {NumberInput} from "@/ui/components/NumberInput"
import {MenuButton} from "@/ui/components/MenuButton"
import {Icon} from "@/ui/components/Icon"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {MidiData} from "@opendaw/lib-midi"
import {Harmony} from "@opendaw/lib-dsp"
import {Checkbox} from "@/ui/components/Checkbox"
import {FlexSpacer} from "@/ui/components/FlexSpacer"
import {PianoRoll} from "@/ui/software-midi/PianoRoll"
import {Button} from "@/ui/components/Button"
import {StudioService} from "@/service/StudioService"
import {AudioUnitBox, CaptureMidiBox, NeonDeviceBox, SamplerDeviceBox} from "@opendaw/studio-boxes"
import {Surface} from "@/ui/surface/Surface"
import {ChordShortcuts, NoteShortcuts, SoftwareMIDIShortcuts} from "@/ui/shortcuts/SoftwareMIDIShortcuts"
import {ChordPadPlayer} from "@/ui/software-midi/ChordPadPlayer"
import {ChordPads} from "@/ui/software-midi/ChordPads"
import {TabletBehaviour} from "@/ui/TabletBehaviour"

const className = Html.adoptStyleSheet(css, "SoftwareMIDIPanel")

const octave = new DefaultObservableValue(5, {guard: (value: number): number => clamp(value, 0, 10)})
const channel = new DefaultObservableValue(0, {guard: (value: number): number => clamp(value, 0, 15)})
const velocity = new DefaultObservableValue(100, {guard: (value: number): number => clamp(value, 0, 100)})
const scaleMapping = new DefaultObservableValue(false)
const WhiteKeys: ReadonlyArray<int> = [0, -1, 1, -1, 2, 3, -1, 4, -1, 5, -1, 6]

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const SoftwareMIDIPanel = ({lifecycle, service}: Construct) => {
    // Tablet DAW fork: big playable keys on touch, two octaves across the tablet width
    const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
    const numKeys = coarsePointer ? 25 : 18
    const pianoLayout = new PianoRollLayout(0, numKeys - 1, coarsePointer ? {
        whiteKeys: {width: 72, height: 240},
        blackKeys: {width: 46, height: 150}
    } : {
        whiteKeys: {width: 23, height: 48},
        blackKeys: {width: 19, height: 24}
    })
    const {softwareMIDIInput} = MidiDevices
    const pitchOf = (key: int): Nullable<int> => {
        const base = octave.getValue() * 12
        if (!scaleMapping.getValue()) {return base + key}
        const white = WhiteKeys[key % 12]
        if (white === -1) {return null}
        const {root, bits} = service.projectProfileService.getValue()
            .mapOr(({project: {engine, timelineBoxAdapter: {keyTrack}}}) =>
                keyTrack.keyAt(engine.position.getValue()), Harmony.DefaultKey)
        const steps = Arrays.create(index => index, 12).filter(index => (bits & (1 << index)) !== 0)
        const step = white + Math.floor(key / 12) * 7
        return base + root + steps[step % steps.length] + Math.floor(step / steps.length) * 12
    }
    const svg: SVGElement = (<PianoRoll lifecycle={lifecycle} pianoLayout={pianoLayout}/>)
    const chordPlayer = lifecycle.own(new ChordPadPlayer(service, octave, velocity))
    // Tablet DAW fork: keyboard plays the selected (focused) instrument track immediately,
    // no manual connect step. Falls back to the first MIDI instrument track.
    const connectedLabel: HTMLElement = <span className="connected-label"/>
    const autoArm = (preferDrums = false, explicitFocus = false): void => {
        service.projectProfileService.getValue().ifSome(({project}) => {
            const midiCaptures = project.captureDevices.allCaptures()
                .filter(capture => isInstanceOf(capture.captureBox, CaptureMidiBox))
            if (midiCaptures.length === 0) {
                connectedLabel.textContent = "Add an instrument track to play"
                return
            }
            const focusedUuid = project.trackFocus.track
                .mapOr(track => track.optAudioUnit.mapOr(unit => unit.address.uuid, null), null)
            // Pass 61: route by the TRACK label (capture.label is the MIDI
            // device name, so drum preference never matched before).
            const labelOf = (capture: typeof midiCaptures[number]): string =>
                project.boxAdapters.adapterFor(capture.audioUnitBox, AudioUnitBoxAdapter).label
            const slicesOn = sessionStorage.getItem("tablet-chop-pads") === "1"
            const sliceUnit = sessionStorage.getItem("tablet-slice-unit")
            const sliceCapture = slicesOn && sliceUnit !== null
                ? midiCaptures.find(capture => UUID.toString(capture.uuid) === sliceUnit)
                : undefined
            const drumCapture = midiCaptures.find(capture => TabletBehaviour.isDrumLabel(labelOf(capture)))
            const armed = midiCaptures.find(capture => capture.armed.getValue())
            const target = (preferDrums ? sliceCapture ?? drumCapture : undefined)
                // Pads -> Keyboard: keep the drum kit armed so keys play the kit,
                // unless Luke explicitly focused another track.
                ?? (!explicitFocus && armed !== undefined && TabletBehaviour.isDrumLabel(labelOf(armed)) ? armed : undefined)
                ?? midiCaptures.find(capture => focusedUuid !== null && capture.uuid.join() === focusedUuid.join())
                ?? armed
                ?? midiCaptures[0]
            midiCaptures.forEach(capture => capture.armed.setValue(capture === target))
            connectedLabel.textContent = `Playing: ${labelOf(target)}`
            queueMicrotask(() => adaptToPatch(labelOf(target)))
        })
    }
    autoArm()
    service.projectProfileService.getValue().ifSome(({project}) =>
        lifecycle.own(project.trackFocus.track.subscribe(() => autoArm(false, true))))
    const sustain = new DefaultObservableValue(false)
    lifecycle.own(sustain.subscribe(owner =>
        softwareMIDIInput.sendControlChange(64, owner.getValue() ? 127 : 0)))
    const midiIndicator: DomElement = <Icon symbol={IconSymbol.Connected}/>
    const velocityLabel: HTMLElement = <span className="velocity-label">Tap low on a key = loud, high = soft</span>
    let fullVelocity = false
    const wheel = (label: string, onValue: (value: number) => void, spring: boolean): HTMLElement => {
        let current = spring ? 0 : 0
        const strip: HTMLElement = <div className="wheel" style={{
            display: "flex", flexDirection: "column", alignItems: "center", gap: "0.3em",
            touchAction: "none", userSelect: "none"
        }}/>
        const track: HTMLElement = <div style={{
            width: "3.2rem", height: "9rem", borderRadius: "1rem", position: "relative",
            background: "linear-gradient(hsl(140,18%,16%),hsl(140,18%,10%))",
            border: "1px solid hsl(145,40%,35%)", touchAction: "none"
        }}/>
        const thumb: HTMLElement = <div style={{
            position: "absolute", left: "0.3rem", right: "0.3rem", height: "2rem",
            borderRadius: "0.7rem", background: "hsl(145,55%,38%)", top: spring ? "3.5rem" : "6.7rem"
        }}/>
        track.append(thumb)
        const caption: HTMLElement = <span>{label}</span>
        let springTimer = 0
        const step = (delta: number): void => {
            current = spring ? clamp(current + delta, -1, 1) : clamp(current + delta, 0, 1)
            const ratio = spring ? 0.5 - current / 2 : 1 - current
            thumb.style.top = `${ratio * Math.max(0, track.clientHeight - 32)}px`
            onValue(current)
            if (spring) {
                window.clearTimeout(springTimer)
                springTimer = window.setTimeout(() => {
                    current = 0
                    thumb.style.top = "3.5rem"
                    onValue(0)
                }, 600)
            }
        }
        const plus: HTMLButtonElement = <button className="kb-button wheel-step" onclick={() => step(spring ? 2 : 1)}>+</button>
        const minus: HTMLButtonElement = <button className="kb-button wheel-step" onclick={() => step(spring ? -2 : -1)}>−</button>
        strip.append(plus, track, minus, caption)
        const apply = (event: PointerEvent): void => {
            window.clearTimeout(springTimer)
            const rect = track.getBoundingClientRect()
            const ratio = clamp((event.clientY - rect.top) / rect.height, 0, 1)
            thumb.style.top = `${ratio * (rect.height - 32)}px`
            current = spring ? (0.5 - ratio) * 2 : 1 - ratio
            onValue(current)
        }
        track.addEventListener("pointerdown", event => {
            track.setPointerCapture(event.pointerId); apply(event); event.preventDefault()
        })
        track.addEventListener("pointermove", event => {if (event.buttons > 0) {apply(event)}})
        const release = (): void => {
            if (spring) {thumb.style.top = "3.5rem"; current = 0; onValue(0)}
        }
        track.addEventListener("pointerup", release)
        track.addEventListener("pointercancel", release)
        return strip
    }
    // Pass 78: pitch wheel bends held notes for real - sampler/Neon tune
    // is overridden live (not saved), restored at centre. Other instruments
    // get true cent at note-on through the engine (CaptureMidi bend state).
    const bendTune = (value: number): void => {
        service.projectProfileService.getValue().ifSome(({project}) => {
            const armed = project.captureDevices.allCaptures()
                .find(capture => capture.armed.getValue())
            if (!isDefined(armed)) {return}
            const unit = project.boxAdapters.adapterFor(armed.audioUnitBox, AudioUnitBoxAdapter)
            unit.input.adapter().ifSome(input => {
                const box = input.box
                if (box instanceof SamplerDeviceBox) {
                    project.engine.overrideDeviceField(box.address.uuid, 25, value * 100)
                } else if (box instanceof NeonDeviceBox) {
                    project.engine.overrideDeviceField(box.address.uuid, 16, value * 200)
                }
            })
        })
    }
    const wheels: HTMLElement = <div style={{display: "flex", gap: "0.8em", padding: "0.4em 0.8em"}}/>
    wheels.append(
        wheel("Pitch", value => {softwareMIDIInput.sendPitchBend(value); bendTune(value); window.dispatchEvent(new CustomEvent("tablet-wheel", {detail: {kind: "pitch", value}})); velocityLabel.textContent = `Pitch ${value > 0 ? "+" : ""}${Math.round(value * 100)}%`}, true),
        wheel("Mod", value => {softwareMIDIInput.sendControlChange(1, Math.round(clamp(value, 0, 1) * 127)); window.dispatchEvent(new CustomEvent("tablet-wheel", {detail: {kind: "mod", value}})); velocityLabel.textContent = `Mod ${Math.round(value * 100)}%`}, false))
    const pianoSection: HTMLElement = <div className="piano-section"/>
    const chordSection: HTMLElement = <div className="chord-section"/>
    const drumSection: HTMLElement = <div className="drum-section"/>
    const fretSection: HTMLElement = <div className="fret-section"/>
    const sketchSection: HTMLElement = <div className="sketch-section"/>
    // Pass 46: panel adapts to the patch - drums get pads only, piano gets
    // keys only, other instruments get keys + chord pads (Luke feedback).
    let playMode = sessionStorage.getItem("tablet-play-mode") ?? "keyboard"
    const sketchActive = {pitch: -1, pointer: -1}
    const fretActive = new Map<number, number>()
    const stopFrets = (): void => {
        fretActive.forEach(pitch => softwareMIDIInput.sendNoteOff(pitch))
        fretActive.clear()
    }
    const stopSketch = (): void => {
        if (sketchActive.pitch >= 0) {softwareMIDIInput.sendNoteOff(sketchActive.pitch)}
        sketchActive.pitch = -1
        sketchActive.pointer = -1
    }
    let lastAdaptedMode = ""
    const adaptToPatch = (label: string): void => {
        void label
        const modeChanged = playMode !== lastAdaptedMode
        lastAdaptedMode = playMode
        if (playMode !== "sketch") {stopSketch()}
        if (playMode !== "fretboard") {stopFrets()}
        // Pass 48: separate windows - Keyboard is keys only, Pads is pads only
        if (playMode === "pads") {
            // Pass 50: Pads window is solid drum pads only - no chords, ever.
            pianoSection.style.display = "none"
            chordSection.style.display = "none"
            drumSection.style.display = ""
            fretSection.style.display = "none"
            sketchSection.style.display = "none"
            wheels.style.display = "none"
        } else if (playMode === "fretboard") {
            // Pass 59: Fretboard window is strings only, big frets for thumbs
            pianoSection.style.display = "none"
            chordSection.style.display = "none"
            drumSection.style.display = "none"
            fretSection.style.display = ""
            sketchSection.style.display = "none"
            wheels.style.display = "none"
            if (modeChanged) {renderFretboard()}
        } else if (playMode === "chords") {
            pianoSection.style.display = "none"
            chordSection.style.display = ""
            drumSection.style.display = "none"
            fretSection.style.display = "none"
            sketchSection.style.display = "none"
            wheels.style.display = "none"
        } else if (playMode === "sketch") {
            pianoSection.style.display = "none"
            chordSection.style.display = "none"
            drumSection.style.display = "none"
            fretSection.style.display = "none"
            sketchSection.style.display = ""
            wheels.style.display = "none"
            if (modeChanged) {renderSketch()}
        } else {
            wheels.style.display = "flex"
            pianoSection.style.display = ""
            chordSection.style.display = "none"
            drumSection.style.display = "none"
            fretSection.style.display = "none"
            sketchSection.style.display = "none"
        }
    }
    window.addEventListener("tablet-play-mode", event => {
        playMode = (event as CustomEvent<string>).detail
        adaptToPatch(connectedLabel.textContent ?? "")
    })

    // Pass 59: fretboard - tap a fret, hear that string; dots = song key
    const fretboard: HTMLElement = <div className="fretboard"/>
    const renderFretboard = (): void => {
        stopFrets()
        const {root, bits} = service.projectProfileService.getValue()
            .mapOr(({project: {engine, timelineBoxAdapter: {keyTrack}}}) =>
                keyTrack.keyAt(engine.position.getValue()), Harmony.DefaultKey)
        const minor = (bits & (1 << 3)) !== 0 && (bits & (1 << 4)) === 0
        const shift = octave.getValue() - 5
        const rows = TabletBehaviour.FretboardStrings.map(([name], stringIndex) => {
            const row: HTMLElement = <div className="fret-row"/>
            const label: HTMLElement = <span className="string-name">{name}</span>
            row.append(label)
            for (let fret = 0; fret < TabletBehaviour.FretCount; fret++) {
                const pitch = TabletBehaviour.fretPitch(stringIndex, fret, shift)
                const inKey = TabletBehaviour.inScale(pitch, root, minor)
                const isRoot = TabletBehaviour.isRootNote(pitch, root)
                const cell: HTMLButtonElement = <button
                    className={`fret-cell${fret === 0 ? " open" : ""}${inKey ? " in-key" : ""}${isRoot ? " root" : ""}`}
                    style={{touchAction: "none"}}
                    onpointerdown={(event: PointerEvent) => {
                        event.preventDefault()
                        cell.setPointerCapture(event.pointerId)
                        autoArm()
                        const rect = cell.getBoundingClientRect()
                        const depth = clamp((event.clientY - rect.top) / rect.height, 0, 1)
                        const fretVelocity = fullVelocity ? 100 / 127
                            : Math.min(1, 0.15 + Math.pow(depth, 2) * 0.85)
                        const heldPitch = fretActive.get(event.pointerId)
                        if (isDefined(heldPitch)) {softwareMIDIInput.sendNoteOff(heldPitch)}
                        fretActive.set(event.pointerId, pitch)
                        softwareMIDIInput.sendNoteOn(pitch, fretVelocity)
                        velocityLabel.textContent = `${TabletBehaviour.noteName(pitch)} · Velocity ${Math.round(fretVelocity * 127)}`
                        cell.classList.add("active")
                    }}
                    onpointerup={(event: PointerEvent) => {
                        if (fretActive.get(event.pointerId) === pitch) {fretActive.delete(event.pointerId)}
                        if (![...fretActive.values()].includes(pitch)) {softwareMIDIInput.sendNoteOff(pitch)}
                        cell.classList.remove("active")
                    }}
                    onpointercancel={(event: PointerEvent) => {
                        if (fretActive.get(event.pointerId) === pitch) {fretActive.delete(event.pointerId)}
                        if (![...fretActive.values()].includes(pitch)) {softwareMIDIInput.sendNoteOff(pitch)}
                        cell.classList.remove("active")
                    }}>
                    {fret === 0 ? TabletBehaviour.noteName(pitch) : inKey ? "●" : ""}
                </button>
                row.append(cell)
            }
            return row
        })
        const strum: HTMLButtonElement = <button className="kb-button strum-button" onclick={() => {
            autoArm()
            TabletBehaviour.strumPlan([0, 0, 0, 0, 0, 0], shift).forEach(({pitch, delayMs}) => {
                setTimeout(() => softwareMIDIInput.sendNoteOn(pitch, 0.8), delayMs)
                setTimeout(() => softwareMIDIInput.sendNoteOff(pitch), delayMs + 1600)
            })
            velocityLabel.textContent = "Strum: open strings, low to high"
        }}>Strum open strings</button>
        const hint: HTMLElement = <span className="fret-hint">
            Tap a fret to play · ● = in the song key · ring = root note · Oct −/+ shifts the neck
        </span>
        fretboard.replaceChildren(...rows, strum, hint)
    }
    fretSection.append(fretboard)
    lifecycle.own(octave.subscribe(() => {if (playMode === "fretboard") {renderFretboard()}}))

    // Pass 65: one-finger in-key sketch surface
    const sketchPad: HTMLElement = <div className="sketch-pad"/>
    const renderSketch = (): void => {
        const {root, bits} = service.projectProfileService.getValue()
            .mapOr(({project: {engine, timelineBoxAdapter: {keyTrack}}}) =>
                keyTrack.keyAt(engine.position.getValue()), Harmony.DefaultKey)
        const minor = (bits & (1 << 3)) !== 0 && (bits & (1 << 4)) === 0
        sketchPad.style.cssText = "height:min(42dvh,340px);border-radius:1rem;touch-action:none;" +
            "background:linear-gradient(90deg,hsl(145,45%,18%),hsl(145,55%,30%),hsl(45,80%,35%));" +
            "border:1px solid hsl(145,45%,45%);display:flex;align-items:center;justify-content:center;" +
            "color:white;font-size:1.2rem;text-align:center;padding:1rem;user-select:none"
        sketchPad.textContent = "Sketch — a musical sketchpad: drag ONE finger across to change note (always in key, never a wrong note), drag UP for louder, DOWN for softer. Lift to stop. Keep that saves it."
        stopSketch()
        const active = sketchActive
        const stop = stopSketch
        const play = (event: PointerEvent): void => {
            if (active.pointer >= 0 && event.pointerId !== active.pointer) {return}
            const rect = sketchPad.getBoundingClientRect()
            const note = TabletBehaviour.sketchNote((event.clientX - rect.left) / rect.width,
                (event.clientY - rect.top) / rect.height, root, minor, octave.getValue() - 5)
            if (note.pitch === active.pitch) {return}
            stop()
            active.pitch = note.pitch
            active.pointer = event.pointerId
            autoArm()
            softwareMIDIInput.sendNoteOn(note.pitch, fullVelocity ? 100 / 127 : note.velocity)
            velocityLabel.textContent = `Sketch ${TabletBehaviour.noteName(note.pitch)} · Velocity ${Math.round(note.velocity * 127)}`
            sketchPad.textContent = TabletBehaviour.noteName(note.pitch)
        }
        sketchPad.onpointerdown = event => {
            event.preventDefault()
            sketchPad.setPointerCapture(event.pointerId)
            play(event)
        }
        sketchPad.onpointermove = event => {if (event.buttons > 0) {play(event)}}
        sketchPad.onpointerup = event => {if (event.pointerId === active.pointer) {stop()}}
        sketchPad.onpointercancel = event => {if (event.pointerId === active.pointer) {stop()}}
    }
    sketchSection.append(sketchPad)
    // Pass 59: ? help overlay for the play surfaces
    const showPlayHelp = (): void => {
        document.querySelector("[data-tablet-help]")?.remove()
        const overlay = document.createElement("div")
        overlay.dataset.tabletHelp = ""
        overlay.className = "tablet-help-overlay"
        const card = document.createElement("div")
        card.className = "tablet-help-card"
        const title = document.createElement("h2")
        title.textContent = "Playing help"
        card.append(title)
        TabletBehaviour.helpTopics.forEach(([heading, tip]) => {
            const row = document.createElement("p")
            const strong = document.createElement("strong")
            strong.textContent = `${heading}: `
            row.append(strong, document.createTextNode(tip))
            card.append(row)
        })
        const close = document.createElement("button")
        close.textContent = "Got it"
        close.className = "tablet-help-close"
        close.onclick = () => overlay.remove()
        card.append(close)
        overlay.append(card)
        overlay.addEventListener("pointerdown", event => {
            if (event.target === overlay) {overlay.remove()}
        })
        document.body.append(overlay)
    }
    const element: HTMLElement = <div className={className} data-play-surface>
        <header>
            <span>{coarsePointer ? "Play" : "MIDI Keyboard"}</span>
            {connectedLabel}
            {coarsePointer && <button className="kb-button help-button" aria-label="Help"
                onclick={showPlayHelp}>?</button>}
            <Button lifecycle={lifecycle} onClick={() => service.toggleSoftwareKeyboard()}
                    appearance={{color: Colors.shadow, tooltip: "Close MIDI Keyboard"}}>
                <Icon symbol={IconSymbol.Close}/>
            </Button>
        </header>
        <div className="controls">
            <div className="unit">
                <span>Octave</span>
                <NumberInput lifecycle={lifecycle} model={octave} mapper={{
                    x: (y: byte): StringResult => ({unit: "", value: String(y - 2)}),
                    y: (x: string): ParseResult<byte> => ({
                        type: "explicit",
                        value: parseInt(x) + 2
                    })
                }} className="octave"/>
            </div>
            <div className="unit" style={{display: coarsePointer ? "none" : ""}}>
                <span>Ch</span>
                <NumberInput lifecycle={lifecycle} model={channel} mapper={{
                    x: (y: byte): StringResult => ({unit: "", value: String(y + 1)}),
                    y: (x: string): ParseResult<byte> => ({
                        type: "explicit",
                        value: parseInt(x) - 1
                    })
                }} className="channel"/>
            </div>
            <div className="unit" style={{display: coarsePointer ? "none" : ""}}>
                <span>Vel</span>
                <NumberInput lifecycle={lifecycle} model={velocity} mapper={{
                    x: (y: byte): StringResult => ({unit: "", value: String(y)}),
                    y: (x: string): ParseResult<byte> => ({
                        type: "explicit",
                        value: parseInt(x)
                    })
                }} className="velocity"/>
            </div>
            <div className="unit" style={{display: coarsePointer ? "none" : ""}}>
                <span>Scale</span>
                <Checkbox lifecycle={lifecycle} model={scaleMapping} className="scale"
                          appearance={{color: Colors.shadow, activeColor: Colors.orange,
                              tooltip: "White keys play the steps of the key at the play position"}}>
                    <Icon symbol={IconSymbol.Checkbox}/>
                </Checkbox>
            </div>
            {coarsePointer && <button className="kb-button octave-step" onclick={() => octave.setValue(octave.getValue() - 1)}>Oct −</button>}
            {coarsePointer && <button className="kb-button octave-step" onclick={() => octave.setValue(octave.getValue() + 1)}>Oct +</button>}
            {coarsePointer && <button className="kb-button" onclick={(event: MouseEvent) => {fullVelocity = !fullVelocity; const b = event.currentTarget as HTMLElement; b.classList.toggle("active", fullVelocity); b.textContent = fullVelocity ? "Velocity 100 On" : "Velocity 100"}}>Velocity 100</button>}
            {coarsePointer && <button className="kb-button sustain-button" onpointerdown={(event: PointerEvent) => {
                event.preventDefault()
                sustain.setValue(!sustain.getValue())
                const button = event.currentTarget as HTMLElement
                button.classList.toggle("active", sustain.getValue())
                button.textContent = sustain.getValue() ? "Sustain On" : "Sustain"
                if (!sustain.getValue()) {
                    svg.querySelectorAll(".sustained").forEach(keyElement => keyElement.classList.remove("sustained"))
                }
            }}>Sustain</button>}
            {coarsePointer && <button className="kb-button slices-button" onclick={(event: MouseEvent) => {
                const on = sessionStorage.getItem("tablet-chop-pads") === "1"
                sessionStorage.setItem("tablet-chop-pads", on ? "0" : "1")
                const button = event.currentTarget as HTMLElement
                button.classList.toggle("active", !on)
                button.textContent = !on ? "Slices On" : "Slices"
                velocityLabel.textContent = !on
                    ? "Pads play chopped slices on the Slices track (Tools > Chop to pads first)"
                    : "Pads play drums again"
            }}>Slices</button>}
            <FlexSpacer/>
            <MenuButton root={MenuItem.root()
                .setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                    ...service.projectProfileService.getValue()
                        .map(({project: {boxAdapters, captureDevices, rootBox: {audioUnits: {pointerHub}}}}) =>
                            pointerHub.incoming()
                                .map(({box}) => asInstanceOf(box, AudioUnitBox))
                                .filter(box => box.capture.targetVertex
                                    .mapOr(({box}) => isInstanceOf(box, CaptureMidiBox), false))
                                .map(box => {
                                    const {label, uuid} = boxAdapters.adapterFor(box, AudioUnitBoxAdapter)
                                    return captureDevices.get(uuid).match({
                                        none: () => MenuItem.default({label, selectable: false}),
                                        some: (capture) => MenuItem.default({
                                            label,
                                            checked: capture.armed.getValue()
                                        }).setTriggerProcedure(() => captureDevices.setArm(capture, true))
                                    })
                                }))
                        .map(adapters => adapters.length === 0 ? undefined : adapters)
                        .match({
                            none: () => [MenuItem.default({label: "No MIDI instruments found"})],
                            some: adapters => adapters
                        })
                ))} appearance={{
                tinyTriangle: true,
                tooltip: "Click to connect to MIDI instruments."
            }}>{midiIndicator}</MenuButton>
        </div>
        {velocityLabel}
        <div className="piano-row">{wheels}{pianoSection}</div>
        {chordSection}
        {drumSection}
        {fretSection}
        {sketchSection}
        {coarsePointer && (
            <div className="drum-pads">
                {TabletBehaviour.DrumPads
                    .map(([label, pitch], padIndex) => (
                        <button className="drum-pad"
                                style={{touchAction: "none"}}
                                onpointerdown={(event: PointerEvent) => {
                                    event.preventDefault()
                                    const pad = event.currentTarget as HTMLElement
                                    if (pad.dataset.playing === "1") {return}
                                    pad.dataset.playing = "1"
                                    pad.setPointerCapture(event.pointerId)
                                    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
                                    const depth = clamp((event.clientY - rect.top) / rect.height, 0, 1)
                                    const padVelocity = fullVelocity ? 100 / 127 : Math.min(1, 0.28 + Math.pow(depth, 2.2) * 0.72)
                                    autoArm(true); softwareMIDIInput.sendNoteOn(pitch, padVelocity)
                                    velocityLabel.textContent =
                                        sessionStorage.getItem("tablet-chop-pads") === "1"
                                            && padIndex < Number(sessionStorage.getItem("tablet-slice-count") ?? 0)
                                            ? `Slice ${padIndex + 1}`
                                            : `${label} · Velocity ${Math.round(padVelocity * 127)}`
                                    ;(event.currentTarget as HTMLElement).classList.add("active")
                                }}
                                onpointerup={(event: PointerEvent) => {
                                    const pad = event.currentTarget as HTMLElement
                                    if (pad.dataset.playing !== "1") {return}
                                    pad.dataset.playing = ""
                                    softwareMIDIInput.sendNoteOff(pitch)
                                    pad.classList.remove("active")
                                }}
                                onpointercancel={(event: PointerEvent) => {
                                    const pad = event.currentTarget as HTMLElement
                                    if (pad.dataset.playing !== "1") {return}
                                    pad.dataset.playing = ""
                                    softwareMIDIInput.sendNoteOff(pitch)
                                    pad.classList.remove("active")
                                }}>{label}</button>
                    ))}
            </div>
        )}
    </div>
    pianoSection.append(<div className="piano">{svg}</div>)
    chordSection.append(<ChordPads lifecycle={lifecycle} service={service} player={chordPlayer}/>)
    const drumPads = element.querySelector(".drum-pads")
    if (drumPads !== null) {drumSection.append(drumPads)}
    const activeKeys: Int8Array = new Int8Array(numKeys).fill(-1)
    // Tablet DAW fork: multi-touch chords, velocity from touch position on the key
    const pointerNotes = new Map<number, {key: int, pitch: int, x: number, y: number}>()
    const cancelledPointers = new Set<number>()
    // Note-off is immediate on finger lift; the instrument sample's own
    // release envelope makes it ring and decay like a real piano string.
    const stopPointerNote = (pointerId: number) => {
        const active = pointerNotes.get(pointerId)
        if (isDefined(active)) {
            pointerNotes.delete(pointerId)
            if (sustain.getValue()) {
                softwareMIDIInput.sendNoteOff(active.pitch)
                svg.querySelector(`[data-key="${active.key}"]`)?.classList.add("sustained")
            } else if (![...pointerNotes.values()].some(note => note.pitch === active.pitch)) {
                softwareMIDIInput.sendNoteOff(active.pitch)
            }
        }
    }
    const pointerPlayListener = (event: PointerEvent) => {
        if (event.buttons === 0) {return}
        const pointed = document.elementFromPoint(event.clientX, event.clientY)
        if (isInstanceOf(pointed, SVGRectElement)) {
            const rect = pointed as SVGRectElement
            const dataKey = rect.dataset.key
            if (isUndefined(dataKey)) {return}
            const key = parseInt(dataKey)
            const previous = pointerNotes.get(event.pointerId)
            if (previous?.key === key) {return}
            // Held notes must not retrigger from finger jitter at a key boundary
            if (isDefined(previous) && event.type === "pointermove"
                && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 24) {return}
            if ([...pointerNotes.values()].some(note => note.pitch === pitchOf(key))) {return}
            const pitch = pitchOf(key)
            if (isDefined(pitch) && pitch >= 0 && pitch < 128) {
                const bounds = rect.getBoundingClientRect()
                const depth = bounds.height > 0
                    ? Math.min(1, Math.max(0, (event.clientY - bounds.top) / bounds.height)) : 0.8
                const contact = Math.min(1, Math.max(0, ((event.width + event.height) / 2 - 8) / 42))
                const pressure = event.pressure > 0 && event.pressure < 1 ? event.pressure : 0
                // Pass 46: much wider dynamics - top of key whispers, bottom
                // of key hits hard; flat finger / pressure adds on top.
                const velocity = fullVelocity ? 100 / 127 : Math.min(1, Math.max(0.02,
                    0.02 + Math.pow(depth, 4.4 - 2.4 * Number(localStorage.getItem("tablet-velocity-curve") ?? 0.5)) * 0.94 + contact * 0.3 + pressure * 0.3))
                velocityLabel.textContent = `Velocity ${Math.round(velocity * 127)}`
                softwareMIDIInput.sendNoteOn(pitch, velocity)
                rect.classList.remove("sustained")
                pointerNotes.set(event.pointerId, {key, pitch, x: event.clientX, y: event.clientY})
                if (isDefined(previous) && previous.pitch !== pitch) {
                    softwareMIDIInput.sendNoteOff(previous.pitch)
                }
            }
        }
    }
    const shortcuts = ShortcutManager.get()
        .createContext(Predicates.alwaysTrue, "SoftwareMIDIPanel", Number.MAX_SAFE_INTEGER)
    const activeCodes = new Map<string, int>()
    const activeChordCodes = new Map<string, int>()
    const playNote = (shortcut: Shortcut, index: int) => {
        activeCodes.set(shortcut.code, index)
        if (activeKeys[index] > -1) {
            softwareMIDIInput.sendNoteOff(activeKeys[index])
            activeKeys[index] = -1
        } else {
            const pitch = pitchOf(index)
            if (isDefined(pitch) && pitch >= 0 && pitch < 128) {
                softwareMIDIInput.sendNoteOn(pitch, velocity.getValue() / 100.0)
                activeKeys[index] = pitch
            }
        }
    }
    lifecycle.ownAll(
        Events.subscribe(softwareMIDIInput, "midimessage", event => {
            const update = () => {
                for (let key = 0; key < numKeys; key++) {
                    const note = pitchOf(key)
                    svg.querySelector(`[data-key="${key}"]`)
                        ?.classList.toggle("active", isDefined(note) && note >= 0 && note < 128
                            && softwareMIDIInput.hasActiveNote(note))
                }
            }
            MidiData.accept(event.data, {
                noteOn: (_note: byte, _velocity: byte) => update(),
                noteOff: (_note: byte) => update()
            })
        }),
        softwareMIDIInput.countListeners.catchupAndSubscribe(owner =>
            midiIndicator.style.color = owner.getValue() > 1 ? Colors.green.toString() : Colors.red.toString()),
        shortcuts,
        scaleMapping.catchupAndSubscribe(owner => svg.classList.toggle("scale-mapped", owner.getValue())),
        shortcuts.register(SoftwareMIDIShortcuts["increment-octave"].shortcut, () => octave.setValue(octave.getValue() + 1)),
        shortcuts.register(SoftwareMIDIShortcuts["decrement-octave"].shortcut, () => octave.setValue(octave.getValue() - 1)),
        ...NoteShortcuts.map(({shortcut}, index) => shortcuts.register(shortcut, () => playNote(shortcut, index))),
        ...ChordShortcuts.map(({shortcut}, index) => shortcuts.register(shortcut, () => {
            activeChordCodes.set(shortcut.code, index + 1)
            if (chordPlayer.isActive(index + 1)) {chordPlayer.release(index + 1)} else {chordPlayer.press(index + 1)}
        })),
        Surface.subscribeKeyboard("keyup", event => {
            const degree = activeChordCodes.get(Shortcut.resolveCode(event)) ?? -1
            if (degree > 0 && chordPlayer.isActive(degree)) {
                chordPlayer.release(degree)
                event.preventDefault()
                return
            }
            const index = activeCodes.get(Shortcut.resolveCode(event)) ?? -1
            if (index >= 0) {
                if (activeKeys[index] === -1) {return}
                softwareMIDIInput.sendNoteOff(activeKeys[index])
                activeKeys[index] = -1
                event.preventDefault()
            }
        }, Number.MAX_SAFE_INTEGER),
        Events.subscribe(element, "pointerdown", event => {
            if (isInstanceOf(event.target, Element) && event.target.hasPointerCapture(event.pointerId)) {
                event.target.releasePointerCapture(event.pointerId)
            }
            pointerPlayListener(event)
            if (pointerNotes.size > 1) {return}
            const subscription = Terminable.many(
                Events.subscribe(window, "pointermove", pointerPlayListener, {capture: true}),
                Events.subscribe(window, "pointerup", (upEvent: PointerEvent) => {
                    stopPointerNote(upEvent.pointerId)
                    // Tablet DAW fork: notes whose pointer was cancelled mid-chord ring until every finger lifts
                    if ([...pointerNotes.keys()].every(id => cancelledPointers.has(id))) {
                        [...pointerNotes.keys()].forEach(id => stopPointerNote(id))
                        cancelledPointers.clear()
                    }
                    if (pointerNotes.size === 0) {subscription.terminate()}
                }, {capture: true}),
                Events.subscribe(window, "pointercancel", (upEvent: PointerEvent) => {
                    // Android may cancel the first finger when a second touches; keep its note in the chord
                    if (pointerNotes.size > 1 && pointerNotes.has(upEvent.pointerId)) {
                        cancelledPointers.add(upEvent.pointerId)
                    } else {
                        stopPointerNote(upEvent.pointerId)
                        if (pointerNotes.size === 0) {subscription.terminate()}
                    }
                }, {capture: true}),
                Events.subscribe(element, "contextmenu", (menuEvent: Event) => menuEvent.preventDefault())
            )
        }, {capture: true}),
        Dragging.attach(element, ({clientX: startX, clientY: startY, target}: PointerEvent) => {
            if (target !== element) {return Option.None}
            const {top, left, width, height} = element.getBoundingClientRect()
            return Option.wrap({
                update: ({clientX, clientY}: Dragging.Event) => {
                    const newX = clamp(left + (clientX - startX), 1, window.innerWidth - width - 1)
                    const newY = clamp(top + (clientY - startY), 1, window.innerHeight - height - 1)
                    element.style.transform = `translate(${newX}px, ${newY}px)`
                }
            })
        }),
        Terminable.create(() => {
            softwareMIDIInput.sendControlChange(64, 0)
            softwareMIDIInput.releaseAllNotes()
        })
    )
    return element
}