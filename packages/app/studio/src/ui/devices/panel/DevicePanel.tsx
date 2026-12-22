import css from "./DevicePanel.sass?inline"
import {
    asDefined,
    isAbsent,
    isDefined,
    isInstanceOf,
    isNotNull,
    Lifecycle,
    MutableObservableOption,
    Nullable,
    ObservableOption,
    Option,
    Provider,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {appendChildren, createElement, JsxValue} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService"
import {AudioUnitBox, BoxVisitor, InstrumentCompositeCellBox, PlayfieldSampleBox} from "@opendaw/studio-boxes"
import {
    AudioEffectDeviceAdapter,
    AudioUnitInputAdapter,
    DeviceHost,
    Devices,
    EffectDeviceBoxAdapter,
    IndexedBoxAdapterCollection,
    InstrumentCompositeCellBoxAdapter,
    MidiEffectDeviceAdapter,
    PlayfieldSampleBoxAdapter
} from "@opendaw/studio-adapters"
import {ScrollModel} from "@/ui/components/ScrollModel.ts"
import {Orientation, Scroller} from "@/ui/components/Scroller"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {ChannelStrip} from "@/ui/mixer/ChannelStrip"
import {installAutoScroll} from "@/ui/AutoScroll"
import {AnimationFrame, deferNextFrame, Events, Html, Keyboard, ShortcutManager} from "@opendaw/lib-dom"
import {DevicePanelShortcuts} from "@/ui/shortcuts/DevicePanelShortcuts"
import {DevicePanelDragAndDrop} from "@/ui/devices/DevicePanelDragAndDrop"
import {CompositeCellEditor} from "@/ui/devices/CompositeCellEditor"
import {MenuItems} from "@/ui/devices/menu-items"
import {NoAudioUnitSelectedPlaceholder} from "@/ui/devices/panel/NoAudioUnitSelectedPlaceholder"
import {DeviceMount} from "@/ui/devices/panel/DeviceMount"
import {ChildReconciler} from "@/ui/devices/panel/ChildReconciler"
import {Box} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {DevicesClipboard, Project, ProjectProfile} from "@opendaw/studio-core"
import {ShadertoyPreview} from "@/ui/devices/panel/ShadertoyPreview"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {WheelScaling} from "@/ui/timeline/WheelScaling"
import {InsertButton} from "@/ui/devices/panel/InsertButton"
import {DeviceDialog} from "@/ui/browse/DeviceDialog"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {SmartControls} from "@/ui/devices/panel/SmartControls"
import {TabletBehaviour} from "@/ui/TabletBehaviour"
import {MixSoundBehaviour} from "@/ui/mixer/MixSoundBehaviour"

const className = Html.adoptStyleSheet(css, "DevicePanel")

const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

type Context = { deviceHost: DeviceHost, instrument: ObservableOption<AudioUnitInputAdapter> }

type InsertSlot = { readonly element: HTMLElement, slot: Provider<DeviceSlot> }

export const DevicePanel = ({lifecycle, service}: Construct) => {
    const cellContainer: HTMLElement = <div className="cell-container"/>
    const midiEffectsContainer: HTMLElement = <div className="midi-container"/>
    const instrumentContainer: HTMLElement = <div className="source-container"/>
    const audioEffectsContainer: HTMLElement = <div className="audio-container"/>
    const channelStripContainer: HTMLElement = <div className="channel-strip-container"/>
    const noAudioUnitSelectedPlaceholder: HTMLElement = (
        <NoAudioUnitSelectedPlaceholder lifecycle={lifecycle} service={service}/>
    )
    const insertSlots = new Map<string, InsertSlot>()
    const insertButton = (key: string, slot: Provider<DeviceSlot>): HTMLElement => {
        const existing = insertSlots.get(key)
        if (isDefined(existing)) {
            existing.slot = slot
            return existing.element
        }
        const entry = {
            element: InsertButton({onClick: () => DeviceDialog.open(service, entry.slot())}),
            slot
        }
        insertSlots.set(key, entry)
        return entry.element
    }
    const insertButtons = (host: DeviceHost, accepts: "audio" | "midi",
                           adapters: ReadonlyArray<EffectDeviceBoxAdapter>,
                           editor: (uuid: UUID.Bytes) => JsxValue): Array<JsxValue> => [
        insertButton(`${accepts}:lead`, () => ({type: "insert", host, accepts, index: 0})),
        ...adapters.flatMap(adapter => [
            editor(adapter.uuid),
            insertButton(`${accepts}:${UUID.toString(adapter.uuid)}`,
                () => ({type: "insert", host, accepts, index: adapter.indexField.getValue() + 1}))
        ])
    ]
    // Pass 46: clear labelled sections - MIDI data, software instrument,
    // audio effects - so the instrument never blends into the chain.
    const section = (label: string, hint: string, container: HTMLElement): HTMLElement => (
        <div className="device-section">
            {coarsePointer && <div className="section-head"><span>{label}</span><small>{hint}</small></div>}
            {container}
        </div>
    )
    const instrumentSection: HTMLElement = section("Instrument", "tap Open plugin to edit", instrumentContainer)
    const containers: HTMLElement = (
        <div className="containers">
            {cellContainer}
            {!coarsePointer && section("MIDI", "notes in", midiEffectsContainer)}
            {instrumentSection}
            {section("Add plugin", "effects", audioEffectsContainer)}
        </div>
    )
    let closePluginWindow: () => void = () => {}
    let pluginTrackKey = ""
    if (coarsePointer) {
        // Floating instrument window: hero visual, preset browser and big
        // controls around the live editor. Close returns it to Inspector.
        instrumentContainer.style.display = "none"
        const openButton: HTMLButtonElement = <button className="open-instrument">Open instrument plugin</button>
        let pluginWindow: HTMLElement | undefined
        const closeWindow = (): void => {
            if (pluginWindow === undefined) {return}
            instrumentContainer.style.display = "none"
            instrumentSection.append(instrumentContainer)
            pluginWindow.remove()
            pluginWindow = undefined
            pluginTrackKey = ""
            openButton.textContent = "Open instrument plugin"
        }
        closePluginWindow = closeWindow
        const openWindow = (): void => {
            if (pluginWindow !== undefined) {return}
            pluginTrackKey = service.hasProfile
                ? service.project.userEditingManager.audioUnit.get()
                    .map(unit => unit.box.address.toString()).unwrapOrElse("") : ""
            const label = service.hasProfile
                ? service.project.userEditingManager.audioUnit.get()
                    .map(unit => service.project.boxAdapters.adapterFor(unit.box, Devices.isHost).audioUnitBoxAdapter().label).unwrapOrElse("Instrument") : "Instrument"
            const kind = TabletBehaviour.pluginWindowKind(label)
            const lower = label.toLowerCase()
            const family = /808 bass|mno|moog/.test(lower) || (/bass|sub/.test(lower) && !/drum/.test(lower)) ? "bass"
                : /drum|kit|808|perc/.test(lower) ? "drums"
                : /piano|grand|steinway|salamander|upright|keys|rhodes|organ/.test(lower) ? "piano" : "synth"
            const familyLabel = family === "drums" ? "Drum kit" : family === "bass" ? "Bass synth"
                : family === "piano" ? "Piano" : "Synth"
            const win = document.createElement("div")
            win.className = `tablet-plugin-window is-${family}`
            win.setAttribute("role", "dialog")
            win.setAttribute("aria-label", `${label} instrument window`)
            const head = document.createElement("div")
            head.className = "plugin-head"
            const titleWrap = document.createElement("div")
            titleWrap.className = "plugin-title"
            const eyebrow = document.createElement("span")
            eyebrow.className = "plugin-eyebrow"
            eyebrow.textContent = `${familyLabel} · ${kind === "wclap" ? "Plugin" : kind === "sampled" ? "Sampled instrument" : "Synth"}`
            const title = document.createElement("strong")
            title.textContent = label
            titleWrap.append(eyebrow, title)
            const close = document.createElement("button")
            close.textContent = "✕ Close"
            close.className = "plugin-close"
            close.onclick = closeWindow
            head.append(titleWrap, close)
            let drag: {x: number, y: number, left: number, top: number} | undefined
            head.onpointerdown = event => {
                if (event.target instanceof Element && event.target.closest("button") !== null) {return}
                const bounds = win.getBoundingClientRect()
                win.style.transform = "none"
                win.style.left = `${bounds.left}px`
                win.style.top = `${bounds.top}px`
                drag = {x: event.clientX, y: event.clientY, left: bounds.left, top: bounds.top}
                head.setPointerCapture(event.pointerId)
            }
            head.onpointermove = event => {
                if (drag === undefined) {return}
                const clamped = MixSoundBehaviour.clampPluginWindow(
                    drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y,
                    window.innerWidth, window.innerHeight)
                win.style.left = `${clamped.left}px`
                win.style.top = `${clamped.top}px`
            }
            head.onpointerup = () => {drag = undefined}
            head.onpointercancel = () => {drag = undefined}
            const hero = document.createElement("div")
            hero.className = `plugin-hero hero-${family}`
            hero.setAttribute("aria-hidden", "true")
            if (family === "drums") {
                ;[["Crash", "crash"], ["Ride", "ride"], ["Hats", "hats"], ["Tom", "tom-left"],
                    ["Tom", "tom-right"], ["Snare", "snare"], ["Kick", "kick"], ["Floor", "floor"]]
                    .forEach(([name, position]) => {
                        const piece = document.createElement("span")
                        piece.className = `kit-piece kit-${position}`
                        piece.textContent = name
                        hero.append(piece)
                    })
            } else if (family === "bass") {
                const wave = document.createElement("div")
                wave.className = "bass-wave"
                hero.append(wave)
                ;["Cutoff", "Resonance", "Glide", "Drive"].forEach(name => {
                    const knob = document.createElement("span")
                    knob.className = "bass-knob"
                    knob.textContent = name
                    hero.append(knob)
                })
            } else if (family === "piano") {
                const lid = document.createElement("div")
                lid.className = "piano-lid"
                lid.textContent = label
                const keys = document.createElement("div")
                keys.className = "piano-keys"
                hero.append(lid, keys)
            } else {
                const wave = document.createElement("div")
                wave.className = "synth-wave"
                const keys = document.createElement("div")
                keys.className = "piano-keys synth-keys"
                hero.append(wave, keys)
            }
            const heroHint = document.createElement("p")
            heroHint.className = "plugin-hero-hint"
            heroHint.textContent = family === "drums" ? "Presets change the whole kit. Play it from Pads."
                : family === "bass" ? "One note at a time, with glide. Tone is cutoff brightness."
                : family === "piano" ? "Pick a preset, choose a mic position, then play."
                : "Pick a preset, shape Tone and Space, then play."
            const presetBar = document.createElement("div")
            presetBar.className = "plugin-preset-bar"
            const presetHeading = document.createElement("strong")
            presetHeading.textContent = "Presets"
            const presetName = document.createElement("span")
            presetName.className = "plugin-preset-name"
            presetName.textContent = "Choose a preset"
            const stepPreset = (direction: number): void => {
                const chips = Array.from(presets.querySelectorAll<HTMLButtonElement>("button"))
                    .filter(chip => chip.style.display !== "none")
                if (chips.length === 0) {return}
                const current = chips.findIndex(chip => chip.classList.contains("active"))
                const next = chips[(current + direction + chips.length) % chips.length]
                next.click()
                next.scrollIntoView({block: "nearest", inline: "nearest"})
            }
            const previousPreset = document.createElement("button")
            previousPreset.textContent = "◀"
            previousPreset.className = "plugin-preset-step"
            previousPreset.setAttribute("aria-label", "Previous preset")
            previousPreset.onclick = () => stepPreset(-1)
            const nextPreset = document.createElement("button")
            nextPreset.textContent = "▶"
            nextPreset.className = "plugin-preset-step"
            nextPreset.setAttribute("aria-label", "Next preset")
            nextPreset.onclick = () => stepPreset(1)
            const compare = document.createElement("button")
            compare.textContent = "A/B plain"
            compare.className = "plugin-compare"
            compare.title = "Hear the plain sound. Undo brings your sound back."
            compare.onclick = () => {
                presetName.textContent = "Init (plain)"
                presets.querySelectorAll("button").forEach(chip => chip.classList.remove("active"))
                window.dispatchEvent(new CustomEvent("tablet-preset", {detail: {label, preset: "Init"}}))
            }
            presetBar.append(presetHeading, previousPreset, presetName, nextPreset, compare)
            const presets = document.createElement("div")
            presets.className = "plugin-presets"
            const presetSearch = document.createElement("input")
            presetSearch.placeholder = "Tap to search presets…"
            presetSearch.className = "plugin-preset-search"
            presetSearch.setAttribute("inputmode", "search")
            presetSearch.setAttribute("enterkeyhint", "search")
            presetSearch.setAttribute("aria-label", "Search presets. Tap to type.")
            presetSearch.oninput = () => presets.querySelectorAll("button").forEach(chip =>
                (chip as HTMLElement).style.display =
                    chip.textContent.toLowerCase().includes(presetSearch.value.toLowerCase()) ? "" : "none")
            TabletBehaviour.presetsFor(label).forEach(preset => {
                const chip = document.createElement("button")
                chip.textContent = preset
                chip.className = "plugin-preset-chip"
                chip.onclick = () => {
                    presets.querySelectorAll("button").forEach(other => other.classList.remove("active"))
                    chip.classList.add("active")
                    presetName.textContent = preset
                    window.dispatchEvent(new CustomEvent("tablet-preset", {detail: {label, preset}}))
                }
                presets.append(chip)
            })
            const controls = document.createElement("div")
            controls.className = "plugin-controls"
            const controlNames = family === "piano" ? TabletBehaviour.windowControls
                : TabletBehaviour.windowControls.filter(name => name !== "Pedal")
            controls.style.gridTemplateColumns = `repeat(${controlNames.length}, 1fr)`
            const windowSliders: Array<{macroName: string, slider: HTMLInputElement, valueLabel: HTMLElement}> = []
            controlNames.forEach(name => {
                const wrap = document.createElement("label")
                wrap.className = "plugin-control"
                const caption = document.createElement("span")
                caption.className = "plugin-control-name"
                caption.textContent = name
                const valueLabel = document.createElement("span")
                valueLabel.className = "plugin-control-value"
                const slider = document.createElement("input")
                slider.type = "range"; slider.min = "0"; slider.max = "100"
                slider.className = "plugin-control-slider"
                const macroName = name === "Pedal" ? "Space" : name
                const macroInput = (): HTMLInputElement | null => {
                    let found: HTMLInputElement | null = null
                    document.querySelectorAll(".macro").forEach(macro => {
                        if (macro.querySelector(".name")?.textContent === macroName) {
                            found = macro.querySelector("input")
                        }
                    })
                    return found
                }
                const current = macroInput()
                slider.setAttribute("aria-label", name)
                windowSliders.push({macroName, slider, valueLabel})
                slider.value = String(Math.round(100 * (name === "Velocity"
                    ? MixSoundBehaviour.storedUnitValue(
                        localStorage.getItem("tablet-velocity-curve"), 0.5)
                    : current === null ? 0.5
                    : macroName === "Tone" ? (current.valueAsNumber + 1) / 2
                    : Math.min(1, Math.max(0, current.valueAsNumber)))))
                valueLabel.textContent = `${slider.value}%`
                slider.oninput = () => {
                    const value = Number(slider.value) / 100
                    windowSliders.forEach(entry => {
                        if (entry.macroName === macroName) {
                            entry.slider.value = slider.value
                            entry.valueLabel.textContent = `${slider.value}%`
                        }
                    })
                    if (name === "Velocity") {localStorage.setItem("tablet-velocity-curve", String(value))}
                    const input = macroInput()
                    if (input !== null && name !== "Velocity") {
                        input.valueAsNumber = macroName === "Tone" ? value * 2 - 1 : value
                        input.dispatchEvent(new Event("input", {bubbles: true}))
                    }
                }
                slider.onchange = () => {
                    const input = macroInput()
                    if (input !== null && name !== "Velocity") {
                        input.dispatchEvent(new Event("change", {bubbles: true}))
                    }
                }
                wrap.append(caption, valueLabel, slider)
                controls.append(wrap)
            })
            const body = document.createElement("div")
            body.className = "plugin-body"
            instrumentContainer.style.display = ""
            body.append(instrumentContainer)
            const extras: Array<HTMLElement> = []
            if (family === "piano") {
                const micRow = document.createElement("div")
                micRow.className = "plugin-mic-row"
                const micLabel = document.createElement("strong")
                micLabel.textContent = "Mic position"
                micRow.append(micLabel)
                ;["Close", "Room", "Overhead"].forEach(mic => {
                    const button = document.createElement("button")
                    button.textContent = mic
                    button.className = "plugin-mic-button"
                    button.onclick = () => {
                        micRow.querySelectorAll("button").forEach(other => other.classList.remove("active"))
                        button.classList.add("active")
                        window.dispatchEvent(new CustomEvent("tablet-mic", {detail: {label, mic}}))
                    }
                    micRow.append(button)
                })
                const woodHint = document.createElement("p")
                woodHint.className = "plugin-wood-hint"
                woodHint.textContent = "Woody piano character: Inspector > Piano wood — Cleaner / Natural / More wood."
                extras.push(micRow, woodHint)
            }
            win.append(head, hero, heroHint, presetBar, presetSearch, presets, controls, ...extras, body)
            document.body.append(win)
            pluginWindow = win
            openButton.textContent = "Close instrument plugin"
        }
        openButton.onclick = () => pluginWindow !== undefined ? closeWindow() : openWindow()
        instrumentSection.append(openButton)
        const onOpenInstrument = (): void => openWindow()
        window.addEventListener("tablet-open-instrument", onOpenInstrument)
        lifecycle.own({terminate: () => {
            window.removeEventListener("tablet-open-instrument", onOpenInstrument)
            closeWindow()
        }})
    }
    const devices: HTMLElement = (
        <div className="editors">
            {containers}
            {noAudioUnitSelectedPlaceholder}
        </div>
    )
    const scrollModel = new ScrollModel()
    const updateScroller = (): void => {
        scrollModel.visibleSize = devices.clientWidth
        scrollModel.contentSize = containers.clientWidth
    }

    const getContext = (project: Project, box: Box): Context => {
        const deviceHost = project.boxAdapters.adapterFor(box, Devices.isHost)
        return asDefined(box.accept<BoxVisitor<Context>>({
            visitAudioUnitBox: (_box: AudioUnitBox): Context => ({
                deviceHost,
                instrument: deviceHost.audioUnitBoxAdapter().input.adapter()
            }),
            visitPlayfieldSampleBox: (box: PlayfieldSampleBox): Context => ({
                deviceHost,
                instrument: new MutableObservableOption(project.boxAdapters.adapterFor(box, PlayfieldSampleBoxAdapter))
            }),
            // A composite ENTRY is a host in its own right, but hosts no instrument: its signal comes from the
            // composite. The instrument slot shows the way back out instead (see `updateDom`).
            visitAudioEffectCompositeCellBox: (): Context => ({deviceHost, instrument: new MutableObservableOption()}),
            visitInstrumentCompositeCellBox: (box: InstrumentCompositeCellBox): Context => ({
                deviceHost,
                instrument: project.boxAdapters.adapterFor(box, InstrumentCompositeCellBoxAdapter).input.adapter()
            })
        }))
    }

    const chainLifecycle = lifecycle.own(new Terminator())
    const mounts = UUID.newSet<DeviceMount>(({uuid}) => uuid)
    const pendingReveal = new MutableObservableOption<UUID.Bytes>()
    const revealPending = (): void => pendingReveal.ifSome(uuid => {
        mounts.opt(uuid).match({
            none: () => pendingReveal.clear(),
            some: mount => {
                const editor = mount.editor()
                if (!isInstanceOf(editor, Element) || !editor.isConnected || devices.clientWidth === 0) {return}
                pendingReveal.clear()
                const offset = editor.getBoundingClientRect().left - containers.getBoundingClientRect().left
                scrollModel.position = offset - (devices.clientWidth - editor.clientWidth) / 2
            }
        })
    })
    const updateDom = lifecycle.own(deferNextFrame(() => {
        // Emptying the containers detaches the focused device header, and the browser drops focus to <body>. The
        // panel's Ctrl+D context is focus-scoped, so without restoring it the next press falls through to the
        // global shortcut and duplicates the whole audio unit instead of the selected effect.
        const activeElement = document.activeElement
        const previouslyFocused: Nullable<HTMLElement> = isInstanceOf(activeElement, HTMLElement)
            && element.contains(activeElement) ? activeElement : null
        Html.empty(cellContainer)
        Html.empty(channelStripContainer)
        chainLifecycle.terminate()
        const clearChains = (): void => [midiEffectsContainer, instrumentContainer, audioEffectsContainer].forEach(Html.empty)
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {
            clearChains()
            return
        }
        const {project} = profile.unwrap()
        const optEditing = project.userEditingManager.audioUnit.get()
        noAudioUnitSelectedPlaceholder.classList.toggle("hidden", optEditing.nonEmpty())
        if (optEditing.isEmpty()) {
            pendingReveal.clear()
            clearChains()
            return
        }
        const {deviceHost, instrument} = getContext(project, optEditing.unwrap().box)
        if (deviceHost.hostsInstrument && deviceHost.asCompositeCell().nonEmpty()) {
            appendChildren(cellContainer, <CompositeCellEditor lifecycle={chainLifecycle} service={service} host={deviceHost}/>)
        }
        const midiLead: JsxValue = instrument.match({
            none: () => null,
            some: (input: AudioUnitInputAdapter) => input.accepts === "midi"
                ? (
                    <div style={{margin: "1.125rem 0 0 0"}}>
                        <DeviceMidiMeter lifecycle={chainLifecycle}
                                         receiver={project.liveStreamReceiver}
                                         address={deviceHost.audioUnitBoxAdapter().address}
                                         onlyKey={deviceHost instanceof InstrumentCompositeCellBoxAdapter && deviceHost.isPad
                                             ? () => Option.wrap(deviceHost.indexField.getValue()) : undefined}/>
                    </div>
                )
                // Same footprint as the midi meter (8px + 0.25em margins), so every instrument-hosting chain
                // (a Playfield slot, Tape) aligns with the midi-metered ones.
                : <div style={{width: "1em"}}/>
        })
        // A ONE-SIDED host (a composite entry) hosts only one chain kind; the section it does not host stays empty.
        const midiAdapters = deviceHost.midiEffects.mapOr(chain => chain.adapters(), [])
        const editorOf = (uuid: UUID.Bytes): JsxValue => mounts.get(uuid).editor()
        ChildReconciler.reconcile(midiEffectsContainer, midiLead, DeviceHost.takesEffect(deviceHost, "midi")
            ? insertButtons(deviceHost, "midi", midiAdapters, editorOf)
            : midiAdapters.map(adapter => editorOf(adapter.uuid)))
        // A composite entry's back editor is AUDIO, so its slot line reads blue, not the instrument green.
        instrumentContainer.classList.toggle("as-audio", instrument.isEmpty() && !deviceHost.hostsInstrument)
        ChildReconciler.reconcile(instrumentContainer, instrument.match({
            // A host that holds no instrument AT ALL is a composite entry: show the way back out, not a void.
            none: () => deviceHost.hostsInstrument
                ? DeviceSlot.canReplaceInstrument(deviceHost)
                    ? insertButton("instrument", () => ({type: "replace-instrument", host: deviceHost}))
                    : <div/>
                : <CompositeCellEditor lifecycle={chainLifecycle} service={service} host={deviceHost}/>,
            some: (type: AudioUnitInputAdapter) => mounts.get(type.uuid).editor()
        }))
        const audioAdapters = deviceHost.audioEffects.mapOr(chain => chain.adapters(), [])
        ChildReconciler.reconcile(audioEffectsContainer, deviceHost.audioEffects.nonEmpty()
            ? insertButtons(deviceHost, "audio", audioAdapters, editorOf)
            : audioAdapters.map(adapter => editorOf(adapter.uuid)))
        appendChildren(channelStripContainer, (
            <ChannelStrip lifecycle={chainLifecycle}
                          service={service}
                          adapter={deviceHost.audioUnitBoxAdapter()}
                          compact={true}/>
        ))
        updateScroller()
        revealPending()
        if (isNotNull(previouslyFocused)) {
            // A surviving mount keeps its element, so the same header can take the focus back. A device that is
            // gone (cut, replaced) hands it to whatever is selected now.
            Option.wrap(previouslyFocused.isConnected
                ? previouslyFocused
                : containers.querySelector<HTMLElement>("header.selected")).ifSome(target => target.focus())
        }
    }))

    const subscribeChain = ({midiEffects, instrument, audioEffects, host}: {
        midiEffects: Option<IndexedBoxAdapterCollection<MidiEffectDeviceAdapter, Pointers.MIDIEffectHost>>,
        instrument: ObservableOption<AudioUnitInputAdapter>,
        audioEffects: Option<IndexedBoxAdapterCollection<AudioEffectDeviceAdapter, Pointers.AudioEffectHost>>,
        host: DeviceHost
    }): Terminable => {
        const terminator = new Terminator()
        const instrumentLifecycle = new Terminator()
        // A ONE-SIDED host has no chain of the other kind: nothing to observe, nothing to mount.
        midiEffects.ifSome(chain => terminator.own(chain.catchupAndSubscribe({
            onAdd: (adapter: MidiEffectDeviceAdapter) => {
                mounts.add(DeviceMount.forMidiEffect(service, adapter, host, updateDom.request))
                updateDom.request()
            },
            onRemove: (adapter: MidiEffectDeviceAdapter) => {
                mounts.removeByKey(adapter.uuid).terminate()
                updateDom.request()
            },
            onReorder: (_adapter: MidiEffectDeviceAdapter) => updateDom.request()
        })))
        terminator.ownAll(
            instrument.catchupAndSubscribe(owner => {
                instrumentLifecycle.terminate()
                owner.ifSome(adapter => {
                    mounts.add(DeviceMount.forInstrument(service, adapter, host, updateDom.request))
                    instrumentLifecycle.own({
                        terminate: () => {
                            mounts.removeByKey(adapter.uuid).terminate()
                            updateDom.request()
                        }
                    })
                })
                updateDom.request()
            })
        )
        audioEffects.ifSome(chain => terminator.own(chain.catchupAndSubscribe({
            onAdd: (adapter: AudioEffectDeviceAdapter) => {
                mounts.add(DeviceMount.forAudioEffect(service, adapter, host, updateDom.request))
                updateDom.request()
            },
            onRemove: (adapter: AudioEffectDeviceAdapter) => {
                mounts.removeByKey(adapter.uuid).terminate()
                updateDom.request()
            },
            onReorder: (_adapter: AudioEffectDeviceAdapter) => updateDom.request()
        })))
        terminator.own({
            terminate: () => {
                mounts.forEach(mount => mount.terminate())
                mounts.clear()
                updateDom.request()
            }
        })
        updateDom.request()
        return terminator
    }

    const updateFrozenState = (): void => {
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {return}
        const project = profile.unwrap().project
        const optEditing = project.userEditingManager.audioUnit.get()
        if (optEditing.isEmpty()) {return}
        const audioUnitBoxAdapter = project.boxAdapters
            .adapterFor(optEditing.unwrap().box, Devices.isHost).audioUnitBoxAdapter()
        containers.classList.toggle("frozen", project.audioUnitFreeze.isFrozen(audioUnitBoxAdapter))
    }
    const freezeLifecycle = lifecycle.own(new Terminator())
    const chainLifeTime = lifecycle.own(new Terminator())
    lifecycle.own(service.projectProfileService.catchupAndSubscribe((option: Option<ProjectProfile>) => {
            chainLifeTime.terminate()
            freezeLifecycle.terminate()
            if (option.isEmpty()) {closePluginWindow()}
            option.ifSome(({project}) => {
                freezeLifecycle.own(project.audioUnitFreeze.subscribe(() => updateFrozenState()))
                freezeLifecycle.own(project.userEditingManager.audioUnit.catchupAndSubscribe((target) => {
                    chainLifeTime.terminate()
                    const trackKey = target.map(unit => unit.box.address.toString()).unwrapOrElse("")
                    if (pluginTrackKey !== "" && trackKey !== pluginTrackKey) {closePluginWindow()}
                    else if (pluginTrackKey === "" && trackKey !== "") {pluginTrackKey = trackKey}
                    if (target.isEmpty()) {return}
                    const editingBox = target.unwrap().box
                    const {deviceHost, instrument} = getContext(project, editingBox)
                    chainLifeTime.own(subscribeChain({
                        midiEffects: deviceHost.midiEffects,
                        instrument,
                        audioEffects: deviceHost.audioEffects,
                        host: deviceHost
                    }))
                    updateFrozenState()
                }))
            })
        })
    )
    const grip: HTMLElement = <div className="inspector-grip" role="slider" aria-label="Inspector height"
        aria-orientation="vertical" title="Drag up/down to resize the Inspector, tap for tall/default"
        style={{touchAction: "none", cursor: "ns-resize"}}>↕ Inspector — drag up/down · tap tall/default</div>
    const smartControls: HTMLElement | undefined = coarsePointer
        ? <SmartControls lifecycle={lifecycle} service={service}/> : undefined
    smartControls?.classList.add("inspector-smart")
    const shadertoyPreview: HTMLElement = <ShadertoyPreview lifecycle={lifecycle} service={service}/>
    shadertoyPreview.classList.add("inspector-preview")
    if (coarsePointer) {
        const drag = {startY: 0, startHeight: 0, moved: 0, active: false}
        const panelOf = (): HTMLElement | null =>
            grip.closest<HTMLElement>("[data-panel-type]") ?? grip.parentElement
        const applyHeight = (height: number): void => {
            const panel = panelOf()
            if (panel !== null) {
                panel.style.height = `${height}px`
                panel.style.maxHeight = `${height}px`
                panel.style.minHeight = `${height}px`
                panel.style.flex = "0 0 auto"
                panel.style.flexBasis = `${height}px`
            }
            grip.setAttribute("aria-valuenow", String(height))
            localStorage.setItem("tablet-inspector-height", String(height))
        }
        grip.addEventListener("pointerdown", event => {
            drag.startY = event.clientY
            drag.startHeight = (panelOf() ?? grip).getBoundingClientRect().height
            drag.moved = 0
            drag.active = true
            grip.setPointerCapture(event.pointerId)
            event.preventDefault()
        })
        grip.addEventListener("pointermove", event => {
            if (!drag.active || event.buttons === 0) {return}
            event.preventDefault()
            drag.moved = Math.max(drag.moved, Math.abs(event.clientY - drag.startY))
            applyHeight(MixSoundBehaviour.inspectorHeightFromDrag(
                drag.startHeight, drag.startY, event.clientY, window.innerHeight))
        })
        grip.addEventListener("pointerup", () => {
            if (drag.active && MixSoundBehaviour.inspectorTapToggles(drag.moved)) {
                const current = panelOf()?.getBoundingClientRect().height ?? drag.startHeight
                applyHeight(MixSoundBehaviour.inspectorToggleHeight(current, window.innerHeight))
            }
            drag.active = false
            drag.startHeight = 0
        })
        grip.addEventListener("pointercancel", () => {drag.active = false; drag.startHeight = 0})
        const saved = parseFloat(localStorage.getItem("tablet-inspector-height") ?? "")
        if (Number.isFinite(saved) && saved >= 200) {
            requestAnimationFrame(() => applyHeight(MixSoundBehaviour.inspectorHeightFromDrag(
                saved, 0, 0, window.innerHeight)))
        }
    }
    const element: HTMLElement = (
        <div className={className} data-device-panel>
            {coarsePointer && grip}
            {smartControls}
            <div className="devices">
                {devices}
                <Scroller lifecycle={lifecycle} model={scrollModel} floating={true}
                          orientation={Orientation.horizontal}/>
            </div>
            {channelStripContainer}
            {shadertoyPreview}
        </div>
    )
    updateDom.request()
    const getCurrentDeviceHost = (): Option<DeviceHost> => {
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {return Option.None}
        const {project} = profile.unwrap()
        const optEditing = project.userEditingManager.audioUnit.get()
        if (optEditing.isEmpty()) {return Option.None}
        return Option.wrap(project.boxAdapters.adapterFor(optEditing.unwrap().box, Devices.isHost))
    }
    // Element-scoped shortcut context: active only while focus is inside
    // the instrument container, so Delete on the focused instrument removes
    // the whole audio unit without competing with global Delete handling.
    const instrumentShortcuts = ShortcutManager.get().createContext(instrumentContainer, "DevicePanel/Instrument")
    // Panel-scoped Ctrl+D: duplicate the selected effect(s). When no effect is selected it returns false so the
    // global "copy-device" shortcut takes over and duplicates the whole audio unit instead. Higher priority than
    // the global context so it is consulted first while focus is inside the panel.
    const effectShortcuts = ShortcutManager.get().createContext(element, "DevicePanel/Effects", 1)
    lifecycle.ownAll(
        instrumentShortcuts,
        effectShortcuts,
        effectShortcuts.register(GlobalShortcuts["copy-device"].shortcut, () => {
            const {editing, deviceSelection, boxGraph, boxAdapters} = service.project
            const effects = deviceSelection.selected().filter(adapter => adapter.type !== "instrument")
            if (effects.length === 0) {return false}
            const host = effects[0].deviceHost()
            DevicesClipboard.duplicate({
                getEnabled: () => true,
                editing, selection: deviceSelection, boxGraph, boxAdapters,
                getHost: () => Option.wrap(host)
            })
            return true
        }),
        instrumentShortcuts.register(DevicePanelShortcuts["delete-audio-unit"].shortcut, () => {
            const optHost = getCurrentDeviceHost()
            if (optHost.isEmpty()) {return false}
            const host = optHost.unwrap()
            const {editing, api} = service.project
            if (host instanceof InstrumentCompositeCellBoxAdapter) {
                MenuItems.deleteCell(service, host)
                return true
            }
            const audioUnit = host.audioUnitBoxAdapter()
            if (audioUnit.isOutput) {return false}
            editing.modify(() => api.deleteAudioUnit(audioUnit.box))
            return true
        }),
        service.subscribeSignal(({uuid}) => {
            pendingReveal.wrap(uuid)
            AnimationFrame.once(revealPending)
        }, "reveal-device"),
        Html.watchResize(element, () => {
            updateScroller()
            revealPending()
        }),
        Html.watchResize(containers, updateScroller),
        scrollModel.subscribe(() => devices.scrollLeft = scrollModel.position),
        Events.subscribe(element, "wheel", (event: WheelEvent) => {
            if (event.altKey) {
                event.preventDefault()
                event.stopPropagation()
                scrollModel.moveBy(WheelScaling.pixelsOf(event))
                return
            }
            scrollModel.moveBy(event.deltaX)
        }, {passive: false}),
        installAutoScroll(devices, (deltaX, _deltaY) => scrollModel.position += deltaX,
            {padding: [0, 32, 0, 0], dragPadding: [0, 32, 0, 32]}),
        DevicePanelDragAndDrop.install(service, service.project, devices, midiEffectsContainer, instrumentContainer, audioEffectsContainer),
        Events.subscribe(devices, "pointerdown", (event: PointerEvent) => {
            const target = event.target
            if (target instanceof Element && isAbsent(target.closest("[data-drag]"))) {
                service.project.deviceSelection.deselectAll()
            }
        }),
        Events.subscribe(element, "keydown", (event: KeyboardEvent) => {
            if (Keyboard.isDelete(event)) {
                const {deviceSelection, editing} = service.project
                if (deviceSelection.isEmpty()) {return}
                const optHost = getCurrentDeviceHost()
                if (optHost.isEmpty()) {return}
                const host = optHost.unwrap()
                const selected = new Set(deviceSelection.selected().filter(adapter => adapter.type !== "instrument"))
                if (selected.size === 0) {return}
                event.preventDefault()
                const remainingMidi = host.midiEffects
                    .mapOr(chain => chain.adapters().filter(adapter => !selected.has(adapter)), [])
                const remainingAudio = host.audioEffects
                    .mapOr(chain => chain.adapters().filter(adapter => !selected.has(adapter)), [])
                editing.modify(() => {
                    selected.forEach(adapter => adapter.box.delete())
                    remainingMidi.forEach((adapter, index) => adapter.indexField.setValue(index))
                    remainingAudio.forEach((adapter, index) => adapter.indexField.setValue(index))
                })
            }
        })
    )
    return element
}