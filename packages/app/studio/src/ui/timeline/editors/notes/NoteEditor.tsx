import css from "./NoteEditor.sass?inline"
import {Html, ShortcutManager} from "@opendaw/lib-dom"
import {
    DefaultObservableValue,
    int,
    isDefined,
    isInstanceOf,
    Lifecycle,
    panic,
    Procedure,
    RuntimeNotifier,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {PitchEditor} from "@/ui/timeline/editors/notes/pitch/PitchEditor.tsx"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner.ts"
import {CaptureMidi, ClipboardManager, NotesClipboard, TimelineRange} from "@opendaw/studio-core"
import {Snapping} from "@/ui/timeline/Snapping.ts"
import {NoteEventBox} from "@opendaw/studio-boxes"
import {PianoRoll} from "@/ui/timeline/editors/notes/pitch/PianoRoll.tsx"
import {ScaleConfig} from "@/ui/timeline/editors/notes/pitch/ScaleConfig.ts"
import {NoteEditorTab, PitchEditorHeader} from "@/ui/timeline/editors/notes/pitch/PitchEditorHeader.tsx"
import {
    FilteredSelection, NoteEventBoxAdapter, NoteEventFeatures, NoteSignal, NoteStreamReceiver, TrackType
} from "@opendaw/studio-adapters"
import {ObservableModifyContext} from "@/ui/timeline/ObservableModifyContext.ts"
import {PropertyEditor} from "./property/PropertyEditor.tsx"
import {NoteModifier} from "@/ui/timeline/editors/notes/NoteModifier.ts"
import {installEditorBody} from "@/ui/timeline/editors/EditorBody.ts"
import {EditorMenuCollector} from "@/ui/timeline/editors/EditorMenuCollector.ts"
import {installNoteViewMenu} from "@/ui/timeline/editors/notes/NoteViewMenu.ts"
import {PropertyHeader} from "@/ui/timeline/editors/notes/property/PropertyHeader.tsx"
import {NotePropertyVelocity, PropertyAccessor} from "@/ui/timeline/editors/notes/property/PropertyAccessor.ts"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader.ts"
import {createPitchMenu} from "@/ui/timeline/editors/notes/pitch/PitchMenu.ts"
import {NoteEditorShortcuts} from "@/ui/shortcuts/NoteEditorShortcuts"
import {NoteGrouping} from "@/ui/timeline/editors/notes/NoteGrouping.ts"
import {EditWrapper} from "@/ui/wrapper/EditWrapper.ts"
import {NoteDrawDefaults} from "@/ui/timeline/editors/notes/NoteDrawDefaults.ts"
import {ghostNotesVisible} from "@/ui/timeline/editors/notes/pitch/PitchPainter.ts"
import {MidiLane, MidiLaneEditor} from "@/ui/timeline/editors/notes/MidiLaneEditor.tsx"

const className = Html.adoptStyleSheet(css, "NoteEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    menu: EditorMenuCollector
    range: TimelineRange
    snapping: Snapping
    reader: NoteEventOwnerReader
}

const scale = new ScaleConfig()
const ownScale = new ScaleConfig()
const followKey = new DefaultObservableValue(false)
followKey.subscribe(owner => {
    const [from, to] = owner.getValue() ? [scale, ownScale] : [ownScale, scale]
    to.key = from.key
    to.setBits(from.bits)
})
const tab = new DefaultObservableValue<NoteEditorTab>("basic")
const pitchPositioner = new PitchPositioner()

export const NoteEditor =
    ({lifecycle, service, menu: {editMenu, viewMenu}, range, snapping, reader}: Construct) => {
        const {project} = service
        const {captureDevices, editing, engine, boxGraph, boxAdapters} = project
        const resolveCapture = (): CaptureMidi => {
            const track = reader.trackBoxAdapter.unwrap("No CaptureMidi available: event owner has no track")
            const {audioUnit} = track
            const captureBoxName = audioUnit.capture.targetVertex.mapOr(({box}) => box.name, "none")
            console.debug(`resolveCapture unit: ${UUID.toString(audioUnit.address.uuid)}, track type: ${TrackType[track.type]}`)
            const capture = captureDevices.get(audioUnit.address.uuid)
                .unwrap(`No CaptureMidi available: unit has no capture device (capture box: ${captureBoxName})`)
            return isInstanceOf(capture, CaptureMidi)
                ? capture
                : panic(`No CaptureMidi available: unit holds ${captureBoxName}`)
        }
        const captureRef = {current: resolveCapture()}
        const noteReceiver = lifecycle.own(new NoteStreamReceiver(project.liveStreamReceiver))
        const trackBindings = lifecycle.own(new Terminator())
        const bindToTrack = () => {
            const oldCapture = captureRef.current
            for (let pitch = 0; pitch < 128; pitch++) {
                if (noteReceiver.isNoteOn(pitch)) {
                    oldCapture.notify(NoteSignal.off(oldCapture.uuid, pitch))
                }
            }
            trackBindings.terminate()
            captureRef.current = resolveCapture()
            const audioUnitAddress = reader.trackBoxAdapter.unwrap("trackBoxAdapter").audioUnit.address
            noteReceiver.bind(project.liveStreamReceiver, audioUnitAddress)
            trackBindings.own(captureRef.current.subscribeNotes(signal => {
                if (engine.isPlaying.getValue() || !stepRecording.getValue()) {return}
                if (NoteSignal.isOn(signal)) {
                    const {pitch, velocity} = signal
                    const position = snapping.floor(engine.position.getValue())
                    const duration = snapping.value(position)
                    let createdNote = false
                    editing.modify(() => {
                        NoteEventBox.create(boxGraph, UUID.generate(), box => {
                            box.events.refer(eventsField)
                            box.position.setValue(position - reader.offset)
                            box.duration.setValue(duration)
                            box.pitch.setValue(pitch)
                            box.velocity.setValue(velocity)
                        })
                        createdNote = true
                    })
                    if (createdNote) {
                        engine.setPosition(position + duration)
                    }
                }
            }))
        }
        bindToTrack()
        lifecycle.own(reader.subscribeTrackChange(() => {
            if (reader.trackBoxAdapter.nonEmpty()) {bindToTrack()}
        }))
        const {keyTrack} = project.timelineBoxAdapter
        const applyProjectKey = () => {
            if (!followKey.getValue()) {return}
            const {root, bits} = keyTrack.keyAt(engine.position.getValue())
            scale.key = root
            scale.setBits(bits)
        }
        lifecycle.ownAll(
            followKey.catchupAndSubscribe(applyProjectKey),
            engine.position.subscribe(applyProjectKey),
            keyTrack.subscribe(applyProjectKey)
        )
        const stepRecording = lifecycle.own(new DefaultObservableValue(false))
        const modifyContext = new ObservableModifyContext<NoteModifier>()
        const propertyOwner = new DefaultObservableValue<PropertyAccessor>(NotePropertyVelocity)
        const lane = new DefaultObservableValue<MidiLane>("velocity")
        const eventsField = reader.content.box.events
        const selection: FilteredSelection<NoteEventBoxAdapter> = lifecycle.own(project.selection
            .createFilteredSelection(box => box instanceof NoteEventBox
                && box.events.targetVertex.contains(eventsField), {
                fx: adapter => adapter.box,
                fy: vertex => project.boxAdapters.adapterFor(vertex.box, NoteEventBoxAdapter)
            }))
        const pitchHeader: HTMLElement = (
            <div className="pitch-header">
                <PitchEditorHeader lifecycle={lifecycle}
                                   selection={selection}
                                   editing={editing}
                                   modifyContext={modifyContext}
                                   scale={scale}
                                   followKey={followKey}
                                   tab={tab}
                                   seed={EditWrapper.forValue(editing, project.timelineBox.seed)}/>
                <PianoRoll lifecycle={lifecycle}
                           positioner={pitchPositioner}
                           scale={scale}
                           noteReceiver={noteReceiver}
                           captureRef={captureRef}/>
            </div>
        )
        const typingKeys = {enabled: false, held: new Map<string, int>()}
        const typingMap: Record<string, int> = {KeyA: 60, KeyW: 61, KeyS: 62, KeyE: 63, KeyD: 64, KeyF: 65,
            KeyT: 66, KeyG: 67, KeyY: 68, KeyH: 69, KeyU: 70, KeyJ: 71, KeyK: 72, KeyO: 73, KeyL: 74}
        const onTypingKey = (event: KeyboardEvent): void => {
            if (!typingKeys.enabled || event.repeat) {return}
            const target = event.target
            if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {return}
            const pitch = typingMap[event.code]
            if (pitch === undefined) {return}
            event.preventDefault()
            event.stopPropagation()
            const capture = captureRef.current
            if (event.type === "keydown" && !typingKeys.held.has(event.code)) {
                typingKeys.held.set(event.code, pitch)
                capture.notify(NoteSignal.on(capture.uuid, pitch, 0.85))
            } else if (event.type === "keyup" && typingKeys.held.delete(event.code)) {
                capture.notify(NoteSignal.off(capture.uuid, pitch))
            }
        }
        const toggleTypingKeys = (button: HTMLButtonElement): void => {
            typingKeys.enabled = !typingKeys.enabled
            button.textContent = typingKeys.enabled ? "Typing Keys: On" : "Typing Keys: Off"
            button.classList.toggle("active", typingKeys.enabled)
            if (!typingKeys.enabled) {
                typingKeys.held.forEach(pitch =>
                    captureRef.current.notify(NoteSignal.off(captureRef.current.uuid, pitch)))
                typingKeys.held.clear()
            }
        }
        const releaseTypingKeys = (): void => {
            typingKeys.held.forEach(pitch =>
                captureRef.current.notify(NoteSignal.off(captureRef.current.uuid, pitch)))
            typingKeys.held.clear()
        }
        lifecycle.ownAll(
            (() => {
                window.addEventListener("keydown", onTypingKey, true)
                window.addEventListener("keyup", onTypingKey, true)
                window.addEventListener("blur", releaseTypingKeys)
                return Terminable.create(() => {
                    window.removeEventListener("keydown", onTypingKey, true)
                    window.removeEventListener("keyup", onTypingKey, true)
                    window.removeEventListener("blur", releaseTypingKeys)
                    releaseTypingKeys()
                })
            })()
        )
        const transformNotes = (transform: Procedure<NoteEventBoxAdapter>): void => {
            const selected = selection.selected()
            const targets = selected.length > 0 ? selected : [...reader.content.events.asArray()]
            if (targets.length === 0) {
                RuntimeNotifier.notify({message: "No notes here yet - tap the grid to add one first.", icon: "Info"})
                return
            }
            editing.modify(() => targets.forEach(transform))
        }
        const humaniseNotes = (): void => {
            const shifts = new Map<number, number>()
            transformNotes(adapter => {
                const existing = shifts.get(adapter.position)
                const shift = isDefined(existing) ? existing
                    : Math.round((Math.random() + Math.random() - 1) * 28) // ±28 ticks, chords move together
                shifts.set(adapter.position, shift)
                adapter.box.position.setValue(Math.max(0, adapter.position + shift))
                adapter.box.velocity.setValue(Math.min(1, Math.max(0.05,
                    adapter.velocity + (Math.random() * 2 - 1) * 0.08)))
            })
        }

        // Tablet DAW fork: plain-language note transforms, one undo step each.
        // They act on the selected notes, or every note in the region if none are selected.
        const targetNotes = (): ReadonlyArray<NoteEventBoxAdapter> => {
            const selected = selection.selected()
            return selected.length > 0 ? selected : [...reader.content.events.asArray()]
        }
        const addNote = (position: number, duration: number, pitch: number, velocity: number): void => {
            NoteEventBox.create(boxGraph, UUID.generate(), box => {
                box.events.refer(eventsField)
                box.position.setValue(Math.max(0, Math.round(position)))
                box.duration.setValue(Math.max(30, Math.round(duration)))
                box.pitch.setValue(pitch)
                box.velocity.setValue(Math.min(1, Math.max(0.05, velocity)))
            })
        }
        const explain = (message: string): void =>
            RuntimeNotifier.notify({message, icon: "Info"})
        const strumNotes = (): void => {
            const notes = targetNotes()
            if (notes.length === 0) {explain("Add or select notes first, then Strum."); return}
            const chords = new Map<number, Array<NoteEventBoxAdapter>>()
            notes.forEach(note => {
                const chord = chords.get(note.position) ?? []
                chord.push(note)
                chords.set(note.position, chord)
            })
            if (![...chords.values()].some(chord => chord.length >= 2)) {
                explain("Strum needs a chord: 2 or more notes starting together."); return
            }
            editing.modify(() => chords.forEach(chord => {
                if (chord.length < 2) {return}
                ;[...chord].sort((left, right) => left.pitch - right.pitch).forEach((note, index) => {
                    note.box.position.setValue(note.position + index * 18)
                    note.box.velocity.setValue(Math.max(0.05, note.velocity - index * 0.03))
                })
            }))
        }
        const chopNotes = (): void => {
            const notes = targetNotes().filter(note => note.duration > 240)
            if (notes.length === 0) {explain("Chop needs a longer note to cut into pieces."); return}
            editing.modify(() => notes.forEach(note => {
                const {position, duration, pitch, velocity} = note
                const pieces = Math.floor(duration / 240)
                note.box.duration.setValue(220)
                for (let index = 1; index < pieces; index++) {
                    addNote(position + index * 240, 220, pitch, velocity * (1 - index * 0.06))
                }
                const tail = duration - pieces * 240
                if (tail >= 60) {addNote(position + pieces * 240, tail, pitch, velocity * 0.8)}
            }))
        }
        const glueNotes = (): void => {
            const notes = [...targetNotes()].sort((left, right) =>
                left.pitch - right.pitch || left.position - right.position)
            const hasPair = notes.some((note, index) =>
                notes.slice(index + 1).some(entry => entry.pitch === note.pitch && entry.position > note.position))
            if (!hasPair) {explain("Glue needs two notes of the same pitch, one after the other."); return}
            editing.modify(() => notes.forEach((note, index) => {
                const next = notes.slice(index + 1).find(entry => entry.pitch === note.pitch)
                if (isDefined(next) && next.position > note.position) {
                    note.box.duration.setValue(Math.max(note.duration, next.position - note.position - 10))
                }
            }))
        }
        const flamNotes = (): void => {
            const notes = targetNotes().filter(note => note.position >= 60)
            if (notes.length === 0) {explain("Flam needs a note with room just before it."); return}
            editing.modify(() => notes.forEach(note =>
                addNote(note.position - 60, 50, note.pitch, note.velocity * 0.55)))
        }
        const splitNotesAtPlayhead = (): void => {
            const at = Math.round(engine.position.getValue() - reader.offset)
            const notes = targetNotes().filter(note => note.position < at && at < note.position + note.duration)
            if (notes.length === 0) {explain("Move the playhead across a note, then Split notes."); return}
            editing.modify(() => notes.forEach(note => {
                const tail = note.position + note.duration - at
                note.box.duration.setValue(at - note.position)
                addNote(at, tail, note.pitch, note.velocity)
            }))
        }
        const muteNotes = (event: MouseEvent): void => {
            const notes = targetNotes()
            if (notes.length === 0) {explain("Add or select notes first, then Mute notes."); return}
            const unmute = notes.every(note => note.chance === 0)
            editing.modify(() => notes.forEach(note =>
                NoteEventFeatures.writeChance(note.box, unmute ? 100 : 0)))
            const button = event.currentTarget as HTMLButtonElement
            button.textContent = unmute ? "Mute notes" : "Unmute notes"
            explain(unmute ? "Notes unmuted." : "Notes muted - tap Unmute notes to bring them back.")
        }
        const pitchBody: HTMLElement = (
            <div className="pitch-body"><div className="editor-hint" style={{padding:"8px 12px",fontSize:"16px",opacity:"0.92"}}>Tap grid to add a note · drag to move · long-press deletes · Edit notes for Quantize, Humanise and more</div>
                {true && (
                    <div className="touch-note-tools collapsed">
                        <button className="tools-toggle" onclick={(event: MouseEvent) => {
                            const button = event.currentTarget as HTMLButtonElement
                            const collapsed = button.parentElement?.classList.toggle("collapsed") ?? true
                            button.textContent = collapsed ? "Edit notes" : "✕ Close"
                        }}>Edit notes</button>
                        <button onclick={() => transformNotes(({box, position}) =>
                            box.position.setValue(snapping.round(position)))}>Quantize</button>
                        <button onclick={humaniseNotes}>Humanise</button>
                        <button onclick={strumNotes}>Strum</button>
                        <button onclick={chopNotes}>Chop</button>
                        <button onclick={glueNotes}>Glue</button>
                        <button onclick={flamNotes}>Flam</button>
                        <button onclick={splitNotesAtPlayhead}>✂ Split notes at playhead</button>
                        <button onclick={muteNotes}>Mute notes</button>
                        <button onclick={() => transformNotes(adapter =>
                            adapter.box.pitch.setValue(Math.max(0, adapter.pitch - 1)))}>Key −</button>
                        <button onclick={() => transformNotes(adapter =>
                            adapter.box.pitch.setValue(Math.min(127, adapter.pitch + 1)))}>Key +</button>
                        <button onclick={() => transformNotes(adapter =>
                            adapter.box.velocity.setValue(Math.max(0.05, adapter.velocity - 0.1)))}>Softer</button>
                        <button onclick={() => transformNotes(adapter =>
                            adapter.box.velocity.setValue(Math.min(1, adapter.velocity + 0.1)))}>Louder</button>
                        <button onclick={() => selection.select(...reader.content.events.asArray())}>Select all</button>
                        <button onclick={() => {
                            const selected = selection.selected()
                            if (selected.length === 0) {
                                RuntimeNotifier.notify({message: "Tap a note first, then Delete. Long-press deletes too.", icon: "Info"})
                                return
                            }
                            editing.modify(() => selected.forEach(adapter => adapter.box.delete()))
                        }}>Delete</button>
                        <button className="typing-keys" onclick={(event: MouseEvent) => toggleTypingKeys(event.currentTarget as HTMLButtonElement)}>Typing Keys: Off</button>
                        <button onclick={(event: MouseEvent) => {
                            ghostNotesVisible.setValue(!ghostNotesVisible.getValue())
                            ;(event.currentTarget as HTMLButtonElement).textContent =
                                ghostNotesVisible.getValue() ? "Ghosts: On" : "Ghosts: Off"
                            range.moveToUnit(range.unitMin)
                        }}>{ghostNotesVisible.getValue() ? "Ghosts: On" : "Ghosts: Off"}</button>
                        <span className="tools-hint">Acts on selected notes, or all if none selected · Strum spreads a chord · Chop repeats in 16ths · Glue joins to the next same note · Flam adds a grace note · Tap: add · Drag: move · Long-press: delete</span>
                    </div>
                )}
                <PitchEditor lifecycle={lifecycle}
                             project={project}
                             boxAdapters={boxAdapters}
                             range={range}
                             snapping={snapping}
                             positioner={pitchPositioner}
                             scale={scale}
                             selection={selection}
                             modifyContext={modifyContext}
                             reader={reader}
                             stepRecording={stepRecording}/>
            </div>
        )
        lifecycle.ownAll(
            selection.catchupAndSubscribe({
                onSelected: (adapter: NoteEventBoxAdapter) => {
                    adapter.onSelected()
                    NoteDrawDefaults.remember(adapter)
                },
                onDeselected: (adapter: NoteEventBoxAdapter) =>
                    adapter.onDeselected()
            }),
            viewMenu.attach(installNoteViewMenu(range, reader, pitchPositioner, reader.content.events)),
            editMenu.attach(createPitchMenu({
                editing: editing,
                snapping: snapping,
                selection: selection,
                events: reader.content.events,
                stepRecording,
                api: project.api,
                keyAt: position => keyTrack.keyAt(position + reader.offset)
            })),
            installEditorBody({element: pitchBody, range, reader}),
            Html.watchResize(pitchBody, (() => {
                let init = true
                let centerNote: int = 60
                return () => {
                    if (init) {
                        init = false
                        const {content} = reader
                        if (content.events.isEmpty()) {
                            centerNote = 60
                        } else {
                            centerNote = Math.round((content.minPitch + content.maxPitch) / 2)
                        }
                    } else {
                        centerNote = pitchPositioner.centerNote
                    }
                    pitchPositioner.height = pitchHeader.clientHeight
                    pitchPositioner.centerNote = centerNote
                }
            })()))
        const element: HTMLElement = (
            <div className={className} tabIndex={-1} onConnect={(self: HTMLElement) => {
                // Only grab focus when nothing else holds it. A content swap triggered by
                // selecting a region in the timeline re-mounts this editor; stealing focus there
                // would pull it out of the RegionsArea and break region shortcuts/clipboard until
                // the region is clicked again.
                const active = document.activeElement
                if (!isDefined(active) || active === document.body) {self.focus()}
            }}>
                {pitchHeader}
                {pitchBody}
                <div className="lane-selector">
                    {(["velocity", "sustain", "modulation", "volume"] as const).map(name => (
                        <button data-lane={name}
                                onclick={() => {
                                    lane.setValue(name)
                                    if (name === "velocity") {propertyOwner.setValue(NotePropertyVelocity)}
                                }}>
                            {name.charAt(0).toUpperCase() + name.slice(1)}
                        </button>
                    ))}
                    <span className="lane-hint-short">Drag in the lane below to edit</span>
                    <span style={{marginLeft: "auto", display: "flex", columnGap: "0.4rem"}}>
                        <button title="Zoom out" onclick={() => range.scaleBy(0.25, 0.5)}>Zoom −</button>
                        <button title="Zoom in" onclick={() => range.scaleBy(-0.2, 0.5)}>Zoom +</button>
                        <button title="Make lane bigger or smaller" onclick={(event: MouseEvent) => {(event.currentTarget as HTMLElement).closest("component, div")?.parentElement?.classList.toggle("lane-big")}}>Lane ⇕</button>
                    </span>
                </div>
                <PropertyHeader lifecycle={lifecycle}
                                propertyOwner={propertyOwner}/>
                <div className="lane-body">
                <MidiLaneEditor lifecycle={lifecycle}
                                project={project}
                                range={range}
                                reader={reader}
                                lane={lane}/>
                <PropertyEditor lifecycle={lifecycle}
                                range={range}
                                editing={editing}
                                selection={selection}
                                snapping={snapping}
                                propertyOwner={propertyOwner}
                                modifyContext={modifyContext}
                                reader={reader}/>
                </div>
            </div>
        )
        lifecycle.own(lane.catchupAndSubscribe(owner => {
            const current = owner.getValue()
            element.querySelectorAll("[data-lane]").forEach(button =>
                button.classList.toggle("active", button.getAttribute("data-lane") === current))
            const laneBody = element.querySelector(".lane-body")
            const midiLane = laneBody?.children.item(0)
            const velocityLane = laneBody?.children.item(1)
            velocityLane?.classList.toggle("hidden", current !== "velocity")
            midiLane?.classList.toggle("hidden", current === "velocity")
        }))
        const shortcuts = ShortcutManager.get().createContext(element, "NoteEditor (Main)")
        const clipboardHandler = NotesClipboard.createHandler({
            getEnabled: () => !engine.isPlaying.getValue(),
            getPosition: () => engine.position.getValue() - reader.offset,
            setPosition: position => engine.setPosition(position + reader.offset),
            editing,
            selection,
            targetAddress: reader.content.box.events.address,
            boxGraph,
            boxAdapters
        })
        lifecycle.ownAll(
            shortcuts,
            shortcuts.register(NoteEditorShortcuts["toggle-step-recording"].shortcut,
                () => stepRecording.setValue(!stepRecording.getValue())),
            shortcuts.register(NoteEditorShortcuts["group-notes"].shortcut,
                () => {NoteGrouping.group(editing, selection, NoteGrouping.lastMode.getValue())}),
            shortcuts.register(NoteEditorShortcuts["ungroup-notes"].shortcut,
                () => {NoteGrouping.ungroup(editing, selection)}),
            shortcuts.register(NoteEditorShortcuts["duplicate-notes"].shortcut, () => {
                const selected = selection.selected()
                if (selected.length === 0) {return false}
                const copies = editing.modify(() => {
                    const duplicates = project.api.duplicateNotes(selected)
                    if (duplicates.length > 0) {
                        selection.deselectAll()
                        duplicates.forEach(adapter => selection.select(adapter))
                    }
                    return duplicates
                }).unwrap("duplicateNotes")
                return copies.length > 0
            }),
            stepRecording.catchupAndSubscribe(owner => document.querySelectorAll("[data-component='cursor']")
                .forEach(cursor => cursor.classList.toggle("step-recording", owner.getValue()))),
            Terminable.create(() => document.querySelectorAll("[data-component='cursor']")
                .forEach(cursor => cursor.classList.remove("step-recording"))),
            ClipboardManager.install(element, clipboardHandler)
        )
        return element
    }
