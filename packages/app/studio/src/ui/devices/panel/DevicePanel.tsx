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
        // Pass 54: floating VST-style window. The live instrument editor
        // (real Surge/OB-Xf GUI, or sampled instrument editor) moves into
        // the window; Keyscape-style header adds preset browser + Tone/
        // Space/Pedal/Velocity. Close returns the editor to the Inspector.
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
            const win = document.createElement("div")
            win.className = "tablet-plugin-window"
            win.style.cssText = "position:fixed;left:6%;top:8%;width:88%;max-height:84%;z-index:9998;" +
                "background:linear-gradient(160deg,#17301f,#101613);border:2px solid #2e6b45;" +
                "border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.6);color:#e8f2e9;" +
                "display:flex;flex-direction:column;overflow:hidden;touch-action:none"
            const head = document.createElement("div")
            head.style.cssText = "display:flex;align-items:center;gap:12px;padding:14px 18px;cursor:grab"
            const title = document.createElement("strong")
            title.style.cssText = "font-size:26px;flex:1"
            title.textContent = label
            const kindLabel = document.createElement("span")
            kindLabel.textContent = kind === "wclap" ? "Plugin" : kind === "sampled" ? "Sampled instrument" : "Synth"
            const close = document.createElement("button")
            close.textContent = "✕ Close"
            close.style.cssText = "font-size:18px;padding:10px 16px;border-radius:12px"
            close.onclick = closeWindow
            head.append(title, kindLabel, close)
            let drag: {x: number, y: number, left: number, top: number} | undefined
            head.onpointerdown = event => {
                if (event.target instanceof Element && event.target.closest("button") !== null) {return}
                drag = {x: event.clientX, y: event.clientY, left: win.offsetLeft, top: win.offsetTop}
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
            const presets = document.createElement("div")
            presets.style.cssText = "display:flex;gap:10px;overflow-x:auto;padding:0 18px 12px"
            const presetSearch = document.createElement("input")
            presetSearch.placeholder = "Search presets…"
            presetSearch.style.cssText = "margin:0 18px 10px;padding:12px 16px;border-radius:12px;font-size:18px"
            presetSearch.oninput = () => presets.querySelectorAll("button").forEach(chip =>
                (chip as HTMLElement).style.display =
                    chip.textContent.toLowerCase().includes(presetSearch.value.toLowerCase()) ? "" : "none")
            TabletBehaviour.presetsFor(label).forEach(preset => {
                const chip = document.createElement("button")
                chip.textContent = preset
                chip.style.cssText = "font-size:18px;padding:10px 16px;border-radius:999px;white-space:nowrap"
                chip.onclick = () => {
                    presets.querySelectorAll("button").forEach(b => {
                        b.classList.remove("active")
                        ;(b as HTMLElement).style.background = ""
                        ;(b as HTMLElement).style.color = ""
                    })
                    chip.classList.add("active")
                    chip.style.background = "hsl(145,55%,42%)"
                    chip.style.color = "white"
                    window.dispatchEvent(new CustomEvent("tablet-preset", {detail: {label, preset}}))
                }
                presets.append(chip)
            })
            const controls = document.createElement("div")
            controls.style.cssText = "display:grid;grid-template-columns:repeat(4,1fr);gap:14px;padding:0 18px 14px"
            const windowSliders: Array<{macroName: string, slider: HTMLInputElement}> = []
            TabletBehaviour.windowControls.forEach(name => {
                const wrap = document.createElement("label")
                wrap.style.cssText = "display:flex;flex-direction:column;gap:6px;font-size:17px"
                const slider = document.createElement("input")
                slider.type = "range"; slider.min = "0"; slider.max = "100"
                slider.style.cssText = "width:100%;height:36px"
                // Pass 71: start from the macro's real value (no jump on first
                // touch) and dispatch "change" on release so the drag seals
                // as ONE undo step instead of merging into the next edit.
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
                windowSliders.push({macroName, slider})
                slider.value = String(Math.round(100 * (name === "Velocity"
                    ? MixSoundBehaviour.storedUnitValue(
                        localStorage.getItem("tablet-velocity-curve"), 0.5)
                    : current === null ? 0.5
                    : macroName === "Tone" ? (current.valueAsNumber + 1) / 2
                    : Math.min(1, Math.max(0, current.valueAsNumber)))))
                slider.oninput = () => {
                    const value = Number(slider.value) / 100
                    windowSliders.forEach(entry => {
                        if (entry.macroName === macroName && entry.slider !== slider) {
                            entry.slider.value = slider.value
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
                wrap.append(name, slider)
                controls.append(wrap)
            })
            const body = document.createElement("div")
            body.style.cssText = "overflow:auto;padding:0 12px 16px"
            instrumentContainer.style.display = ""
            body.append(instrumentContainer)
            const picture = document.createElement("div")
            const lower = label.toLowerCase()
            const isDrums = /drum|kit|808/.test(lower)
            const isBass = /bass|mno|moog/.test(lower)
            picture.style.cssText = "margin:0 18px 12px;padding:18px;border-radius:16px;text-align:center;background:linear-gradient(150deg,hsl(140,28%,24%),hsl(35,35%,20%));border:2px solid hsl(42,45%,62%)"
            const picTitle = document.createElement("div")
            picTitle.textContent = `${TabletBehaviour.instrumentIcon(label)} ${label}`
            picTitle.style.cssText = "font-size:30px;font-weight:800;margin-bottom:12px"
            picture.append(picTitle)
            const visual = document.createElement("div")
            if (isDrums) {
                visual.textContent = "⊞  Kick · Snare · Hats · Toms · Crash · Ride"
                visual.style.cssText = "font-size:22px;padding:26px;border-radius:50%/42%;background:radial-gradient(circle at 50% 42%,hsl(42,45%,72%) 0 18%,hsl(35,30%,26%) 19% 55%,hsl(140,24%,18%) 56%);border:3px solid hsl(42,45%,62%)"
            } else if (isBass) {
                visual.textContent = "◉ Cutoff    ◉ Resonance    ◉ Glide    ◉ Drive"
                visual.style.cssText = "font-size:21px;font-weight:700;padding:26px;border-radius:14px;background:linear-gradient(180deg,hsl(35,28%,24%),hsl(140,20%,14%));border:2px solid hsl(42,45%,62%);letter-spacing:0.04em"
            } else {
                visual.style.cssText = "height:92px;border-radius:10px;border:2px solid hsl(35,30%,30%);background:repeating-linear-gradient(90deg,#f4ead2 0 34px,#2b2118 34px 38px),linear-gradient(#f4ead2,#d9c9a3)"
                visual.title = "Piano"
            }
            picture.append(visual)
            const picHint = document.createElement("div")
            picHint.textContent = isDrums ? "Kit window: presets below change the whole kit sound. Pads play it."
                : isBass ? "Bass synth: presets below, Tone = cutoff brightness, Punch = resonance bite, Warmth = drive."
                : "Piano window: presets below, Mic Close/Room/Overhead, Piano wood in Inspector."
            picHint.style.cssText = "margin-top:10px;font-size:17px;opacity:.92"
            picture.append(picHint)
            const micRow = document.createElement("div")
            micRow.style.cssText = "display:flex;gap:10px;align-items:center;padding:0 18px 12px;font-size:18px"
            const micLabel = document.createElement("strong"); micLabel.textContent = "Mic:"
            micRow.append(micLabel)
            ;["Close", "Room", "Overhead"].forEach(mic => {
                const button = document.createElement("button")
                button.textContent = mic
                button.style.cssText = "font-size:18px;padding:10px 16px;border-radius:999px"
                button.onclick = () => {
                    micRow.querySelectorAll("button").forEach(other => {
                        other.style.background = ""
                        other.style.color = ""
                    })
                    button.style.background = "hsl(145,55%,42%)"
                    button.style.color = "white"
                    window.dispatchEvent(new CustomEvent("tablet-mic", {detail: {label, mic}}))
                }
                micRow.append(button)
            })
            const woodHint = document.createElement("div")
            woodHint.textContent = "Woody piano? Inspector > Piano wood: Cleaner / Natural / More wood."
            woodHint.style.cssText = "padding:0 18px 12px;font-size:17px;opacity:.9"
            const compare = document.createElement("button")
            compare.textContent = "A/B Compare - hear plain (Undo brings your sound back)"
            compare.style.cssText = "margin:0 18px 12px;font-size:18px;padding:12px;border-radius:12px"
            compare.onclick = () => window.dispatchEvent(new CustomEvent("tablet-preset", {detail: {label, preset: "Init"}}))
            win.append(head, picture, micRow, woodHint, compare, presetSearch, presets, controls, body)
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
    const grip: HTMLElement = <div className="inspector-grip" title="Drag up/down to resize the Inspector, double-tap for tall/default"
        style={{touchAction: "none", cursor: "ns-resize"}}>↕ Inspector</div>
    if (coarsePointer) {
        let startY = 0
        let startHeight = 0
        grip.addEventListener("pointerdown", event => {
            startY = event.clientY
            startHeight = (grip.closest<HTMLElement>("[data-panel-type]") ?? grip.parentElement ?? grip).getBoundingClientRect().height
            grip.setPointerCapture(event.pointerId)
            event.preventDefault()
        })
        const applyHeight = (height: number): void => {
            const panel = grip.closest<HTMLElement>("[data-panel-type]") ?? grip.parentElement
            if (panel !== null) {
                panel.style.height = `${height}px`
                panel.style.maxHeight = `${height}px`
                panel.style.minHeight = `${height}px`
                panel.style.flex = "0 0 auto"
                panel.style.flexBasis = `${height}px`
            }
            localStorage.setItem("tablet-inspector-height", String(height))
        }
        grip.addEventListener("pointermove", event => {
            if (startHeight === 0 || event.buttons === 0) {return}
            event.preventDefault()
            applyHeight(TabletBehaviour.inspectorHeight(
                startHeight + (startY - event.clientY), window.innerHeight))
        })
        grip.addEventListener("dblclick", event => {
            event.preventDefault()
            const panel = grip.closest<HTMLElement>("[data-panel-type]") ?? grip.parentElement
            const current = panel?.getBoundingClientRect().height ?? 340
            applyHeight(TabletBehaviour.inspectorToggleHeight(current, window.innerHeight))
        })
        grip.addEventListener("pointerup", () => {startHeight = 0})
        grip.addEventListener("pointercancel", () => {startHeight = 0})
        const saved = parseFloat(localStorage.getItem("tablet-inspector-height") ?? "")
        if (Number.isFinite(saved) && saved >= 220) {
            requestAnimationFrame(() =>
                applyHeight(TabletBehaviour.inspectorHeight(saved, window.innerHeight)))
        }
    }
    const element: HTMLElement = (
        <div className={className} data-device-panel>
            {coarsePointer && grip}
            {coarsePointer && <SmartControls lifecycle={lifecycle} service={service}/>}
            <div className="devices">
                {devices}
                <Scroller lifecycle={lifecycle} model={scrollModel} floating={true}
                          orientation={Orientation.horizontal}/>
            </div>
            {channelStripContainer}
            <ShadertoyPreview lifecycle={lifecycle} service={service}/>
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