import css from "./SmartControls.sass?inline"
import {asInstanceOf, Class, isDefined, Lifecycle, Nullable, ObservableValue, Option, Optional, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {DeviceHost, Devices} from "@opendaw/studio-adapters"
import {
    CompressorDeviceBox,
    DelayDeviceBox,
    ReverbDeviceBox,
    RevampDeviceBox,
    WaveshaperDeviceBox
} from "@opendaw/studio-boxes"
import {EffectFactories, Project, ProjectProfile} from "@opendaw/studio-core"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {DeviceNavigation} from "@/ui/mixer/DeviceNavigation"
import {TabletBehaviour} from "@/ui/TabletBehaviour"
import {MixSoundBehaviour} from "@/ui/mixer/MixSoundBehaviour"

const className = Html.adoptStyleSheet(css, "SmartControls")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

type MacroKey = "tone" | "body" | "space" | "echo" | "punch" | "warmth" | "air" | "volume" | "pan"

type Macro = {
    key: MacroKey
    label: string
    hint: string
    min: number
    max: number
    input: HTMLInputElement
    value: HTMLElement
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

// Tablet DAW fork: Logic-style smart controls for the selected track, touch only.
// Each macro drives the first matching device in the chain, creating it (neutral
// and plainly labelled) the first time the slider moves, so opening the
// Inspector never changes a project by itself.
export const SmartControls = ({lifecycle, service}: Construct) => {
    const title: HTMLElement = <span className="title">Studio Channel Strip</span>
    const summary: HTMLElement = <span className="summary"/>
    const resetButton: HTMLButtonElement = <button className="reset">Reset</button>
    const makeMacro = (key: MacroKey, label: string, hint: string, min: number, max: number): Macro => {
        const input: HTMLInputElement = <input type="range" min={String(min)} max={String(max)} step="any"
                                               aria-label={`${label} - ${hint}`}/>
        const value: HTMLElement = <span className="value"/>
        return {key, label, hint, min, max, input, value}
    }
    const macros: ReadonlyArray<Macro> = [
        makeMacro("tone", "Tone", "Warm–Bright", -1, 1),
        makeMacro("body", "Body", "Thin–Full", -1, 1),
        makeMacro("space", "Space", "Dry–Roomy", 0, 1),
        makeMacro("echo", "Echo", "Repeats", 0, 1),
        makeMacro("punch", "Punch", "76-style squash", 0, 1),
        makeMacro("warmth", "Warmth", "Opto glow", 0, 1),
        makeMacro("air", "Air", "Silky top", 0, 1),
        makeMacro("volume", "Volume", "Level", -96, 6),
        makeMacro("pan", "Pan", "L–R", -1, 1)
    ]
    const macroOf = (key: MacroKey): Macro => macros.find(macro => macro.key === key) ?? macros[0]
    const regionSummary: HTMLElement = <span className="region-summary">Tap a region to edit its notes here</span>
    const regionButton = (label: string, action: string): HTMLButtonElement =>
        <button className="region-button" data-action={action}>{label}</button>
    const regionButtons: ReadonlyArray<HTMLButtonElement> = [
        regionButton("Quantize", "quantize"), regionButton("Key −", "down"), regionButton("Key +", "up"),
        regionButton("Softer", "softer"), regionButton("Louder", "louder"), regionButton("Humanise", "humanise")
    ]
    const stripButton = (label: string, action: string): HTMLButtonElement =>
        <button className="region-button" data-strip={action}>{label}</button>
    const stripButtons: ReadonlyArray<HTMLButtonElement> = [
        stripButton("Studio Channel Strip", "strip"), stripButton("76 Punch", "punch"),
        stripButton("Opto Warmth", "warmth"), stripButton("Air", "air"),
        stripButton("Vocal", "vocal"), stripButton("Piano", "piano"),
        stripButton("Drums", "drums"), stripButton("Bass", "bass"),
        stripButton("Worship Pad", "pad"), stripButton("808 Sub", "sub")
    ]

    // Pass 46: graphic EQ - drag a dot up/down for gain, left/right for
    // frequency. Fine buttons nudge the selected band precisely.
    const eqBands = [
        {key: "lowShelf", label: "Low", freq: 100},
        {key: "lowBell", label: "Low Mid", freq: 300},
        {key: "midBell", label: "Mid", freq: 1000},
        {key: "highBell", label: "High Mid", freq: 3500},
        {key: "highShelf", label: "High", freq: 8000}
    ] as const
    const eqSvg: SVGSVGElement = <svg className="eq-graph" viewBox="0 0 320 190" style={{width: "100%", minHeight: "150px", touchAction: "none"}}/>
    const eqReadout: HTMLElement = <span className="region-summary">Drag a dot: up/down = gain, left/right = frequency</span>
    const eqFine = (label: string, action: string): HTMLButtonElement =>
        <button className="region-button" data-eq={action}>{label}</button>
    const eqSection: HTMLElement = (
        <div className="region">
            <span className="name">EQ</span>
            {eqSvg}
            {eqReadout}
            <div className="region-buttons">
                {eqFine("Freq −", "freq-")}{eqFine("Freq +", "freq+")}
                {eqFine("Gain −", "gain-")}{eqFine("Gain +", "gain+")}
                {eqFine("Wide", "wide")}{eqFine("Narrow", "narrow")}
                {eqFine("Flat", "flat")}
            </div>
        </div>
    )
    const element: HTMLElement = (
        <div className={className}>
            <div className="head">
                {title}
                {summary}
                {resetButton}
            </div>
            <div className="region">
                <span className="name">Sound — start here</span>
                <span className="region-summary">Swipe sideways, tap a preset. Sliders below still adjust it.</span>
                <div className="strip-presets" aria-label="Studio channel strip presets">{stripButtons}</div>
            </div>
            <div className="region" data-morph-perf/>
            {eqSection}
            <div className="region"><span className="name">Fine tune</span><span className="region-summary">Only if you want it - a strip above is enough for most songs.</span></div>
            <div className="grid">
                {macros.map(macro => (
                    <label className="macro">
                        <span className="name">{macro.label}</span>
                        {macro.input}
                        <span className="foot">
                            <span className="hint">{macro.hint}</span>
                            {macro.value}
                        </span>
                    </label>
                ))}
            </div>
            
            <div className="region">
                <span className="name">Plugins</span>
                <span className="region-summary">Open the actual plugin graphic to adjust finer, per instrument.</span>
                <div className="region-buttons" data-plugin-buttons/>
            </div>
            <div className="region">
                <span className="name">Region</span>
                {regionSummary}
                <div className="region-buttons">{regionButtons}</div>
            </div>
        </div>
    )
    const context = (adopt: boolean = false): Optional<{project: Project, host: DeviceHost}> => {
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {return undefined}
        const {project} = profile.unwrap()
        const editing = project.userEditingManager.audioUnit.get()
        // Pass 49/81: fall back to the selected track, then the first real
        // track (never the output), but only adopt it as the editing track
        // on an actual edit - reads must not fight a deliberate deselect.
        const units = project.rootBoxAdapter.audioUnits.adapters()
        const selected = project.audioUnitSelection.selected().at(0)
        const fallbackIndex = MixSoundBehaviour.fallbackTrackIndex(
            units.map(adapter => adapter.isOutput),
            isDefined(selected) ? units.findIndex(adapter => adapter.box === selected) : -1)
        const fallback = fallbackIndex >= 0 ? units[fallbackIndex].box : undefined
        const box = editing.nonEmpty() ? editing.unwrap().box : fallback
        if (!isDefined(box)) {return undefined}
        if (adopt && editing.isEmpty()) {project.userEditingManager.audioUnit.editIfDifferent(project.boxAdapters.adapterFor(box, Devices.isHost).audioUnitBoxAdapter().box.editing)}
        const host = project.boxAdapters.adapterFor(box, Devices.isHost)
        return host.isAudioUnit ? {project, host} : undefined
    }
    const findBox = <T,>(clazz: Class<T>): Optional<T> => {
        const current = context()
        if (!isDefined(current)) {return undefined}
        const adapters = current.host.audioEffects.mapOr(chain => chain.adapters(), [])
        const found = adapters.map(adapter => adapter.box).find(box => box instanceof clazz)
        return isDefined(found) ? asInstanceOf(found, clazz) : undefined
    }
    const ensureBox = <T,>(clazz: Class<T>,
                          factory: EffectFactories.AudioEffectKeys,
                          prepare: (box: T) => void): Optional<T> => {
        const existing = findBox(clazz)
        if (isDefined(existing)) {return existing}
        const current = context()
        if (!isDefined(current)) {return undefined}
        const field = current.host.audioEffectsField
        if (field.isEmpty()) {return undefined}
        const box = asInstanceOf(
            current.project.api.insertEffect(field.unwrap(), EffectFactories.AudioNamed[factory]), clazz)
        prepare(box)
        return box
    }

    // Pass 71: Tone/Body/graphic EQ share the main EQ; Air owns its own
    // "Air EQ" box, so Tone and Air no longer overwrite the same shelf.
    const findEqBox = (air: boolean): Optional<RevampDeviceBox> => {
        const current = context()
        if (!isDefined(current)) {return undefined}
        const boxes = current.host.audioEffects.mapOr(chain => chain.adapters(), [])
            .map(adapter => adapter.box).filter(box => box instanceof RevampDeviceBox)
        const found = air
            ? boxes.find(box => box.label.getValue() === "Air EQ")
            : boxes.find(box => box.label.getValue() !== "Air EQ")
        return isDefined(found) ? asInstanceOf(found, RevampDeviceBox) : undefined
    }
    const ensureEqBox = (air: boolean): Optional<RevampDeviceBox> => {
        const existing = findEqBox(air)
        if (isDefined(existing)) {return existing}
        const current = context()
        if (!isDefined(current)) {return undefined}
        const field = current.host.audioEffectsField
        if (field.isEmpty()) {return undefined}
        const box = asInstanceOf(
            current.project.api.insertEffect(field.unwrap(), EffectFactories.AudioNamed["Revamp"]),
            RevampDeviceBox)
        box.label.setValue(air ? "Air EQ" : "EQ")
        eqBands.forEach(band => {
            box[band.key].frequency.setValue(band.freq)
            box[band.key].gain.setValue(0)
        })
        return box
    }

    // Graphic EQ wiring (after context/ensureBox exist)
    const eqState = {selected: 2}
    const eqBox = (create: boolean): Optional<RevampDeviceBox> =>
        create ? ensureEqBox(false) : findEqBox(false)
    const freqToX = (freq: number): number =>
        16 + (Math.log10(clamp(freq, 40, 16000) / 40) / Math.log10(16000 / 40)) * 288
    const xToFreq = (x: number): number =>
        40 * Math.pow(16000 / 40, clamp((x - 16) / 288, 0, 1))
    const gainToY = (gain: number): number => 92 - clamp(gain, -12, 12) / 12 * 78
    const yToGain = (y: number): number => clamp((92 - y) / 78 * 12, -12, 12)
    const drawEq = (): void => {
        const eq = eqBox(false)
        const points = eqBands.map(band => {
            const freq = isDefined(eq) ? eq[band.key].frequency.getValue() : band.freq
            const gain = isDefined(eq) && eq.enabled.getValue() ? eq[band.key].gain.getValue() : 0
            return {x: freqToX(freq), y: gainToY(gain), freq, gain, label: band.label}
        })
        const signature = points.map(pt => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`).join(" ")
            + `|${eqState.selected}|${isDefined(eq) ? eq.enabled.getValue() : "none"}`
        if (eqSvg.dataset.signature === signature) {return}
        eqSvg.dataset.signature = signature
        eqSvg.innerHTML =
            `<rect x="0" y="0" width="320" height="190" rx="10" fill="hsl(140,20%,10%)"/>` +
            [40, 100, 300, 1000, 3000, 10000].map(freq =>
                `<line x1="${freqToX(freq)}" y1="8" x2="${freqToX(freq)}" y2="172" stroke="rgba(255,255,255,0.10)"/>` +
                `<text x="${freqToX(freq)}" y="186" fill="rgba(255,255,255,0.55)" font-size="9" text-anchor="middle">${freq >= 1000 ? `${freq / 1000}k` : freq}</text>`).join("") +
            `<line x1="8" y1="92" x2="312" y2="92" stroke="rgba(255,255,255,0.28)"/>` +
            `<polyline fill="none" stroke="hsl(145,65%,55%)" stroke-width="3" points="${points.map(pt => `${pt.x},${pt.y}`).join(" ")}"/>` +
            points.map((pt, index) =>
                `<circle data-band="${index}" cx="${pt.x}" cy="${pt.y}" r="${index === eqState.selected ? 17 : 14}" ` +
                `fill="${index === eqState.selected ? "hsl(145,70%,48%)" : "hsl(145,45%,32%)"}" stroke="white" stroke-width="2" style="cursor:grab"/>` +
                `<text x="${pt.x}" y="${pt.y + 4}" fill="white" font-size="10" font-weight="bold" text-anchor="middle" pointer-events="none">${index + 1}</text>`).join("")
        const sel = points[eqState.selected]
        eqReadout.textContent = `${sel.label}: ${sel.freq >= 1000 ? `${(sel.freq / 1000).toFixed(1)}kHz` : `${Math.round(sel.freq)}Hz`}, ${sel.gain >= 0 ? "+" : ""}${sel.gain.toFixed(1)}dB — drag dot or use fine buttons`
    }
    const setBand = (index: number, freq: number, gain: number): void => {
        const current = context(true)
        if (!isDefined(current)) {return}
        current.project.editing.modify(() => {
        const eq = eqBox(true)
        if (!isDefined(eq)) {return}
        eq.enabled.setValue(true)
        if (eq.label.getValue() === "") {eq.label.setValue("EQ")}
        eq[eqBands[index].key].frequency.setValue(clamp(freq, 40, 16000))
        eq[eqBands[index].key].gain.setValue(clamp(gain, -12, 12))
        }, false)
        drawEq()
    }
    let eqDrag: Optional<number> = undefined
    eqSvg.addEventListener("pointerdown", event => {
        const target = event.target as Element
        const band = target.getAttribute("data-band")
        if (band !== null) {
            eqDrag = parseInt(band)
        } else {
            const rect = eqSvg.getBoundingClientRect()
            const x = (event.clientX - rect.left) / rect.width * 320
            const eq = eqBox(false)
            let nearest = 0
            let nearestDistance = Number.POSITIVE_INFINITY
            eqBands.forEach((entry, index) => {
                const freq = isDefined(eq) ? eq[entry.key].frequency.getValue() : entry.freq
                const distance = Math.abs(freqToX(freq) - x)
                if (distance < nearestDistance) {nearestDistance = distance; nearest = index}
            })
            eqDrag = nearest
        }
        eqState.selected = eqDrag
        context()?.project.editing.mark()
        eqSvg.setPointerCapture(event.pointerId)
        drawEq()
        event.preventDefault()
    })
    eqSvg.addEventListener("pointermove", event => {
        if (!isDefined(eqDrag)) {return}
        const rect = eqSvg.getBoundingClientRect()
        const x = (event.clientX - rect.left) / rect.width * 320
        const y = (event.clientY - rect.top) / rect.height * 190
        setBand(eqDrag, xToFreq(x), yToGain(y))
    })
    const endEqDrag = (): void => {
        if (isDefined(eqDrag)) {context()?.project.editing.mark()}
        eqDrag = undefined
    }
    eqSvg.addEventListener("pointerup", endEqDrag)
    eqSvg.addEventListener("pointercancel", endEqDrag)
    eqSection.querySelectorAll<HTMLButtonElement>("[data-eq]").forEach(button =>
        button.addEventListener("click", () => {
            if ((button.dataset.eq === "wide" || button.dataset.eq === "narrow")
                && !MixSoundBehaviour.eqBandHasWidth(eqState.selected)) {
                RuntimeNotifier.notify({icon: "Info",
                    message: `${eqBands[eqState.selected].label} is a shelf - Wide/Narrow applies to Low Mid, Mid and High Mid. Tap dot 2, 3 or 4 first.`})
                return
            }
            const current = context(true)
            if (!isDefined(current)) {return}
            current.project.editing.modify(() => {
            const eq = eqBox(true)
            if (!isDefined(eq)) {return}
            const band = eq[eqBands[eqState.selected].key]
            const action = button.dataset.eq
            if (action === "flat") {
                eqBands.forEach(entry => eq[entry.key].gain.setValue(0))
            } else if (action === "freq-") {band.frequency.setValue(clamp(band.frequency.getValue() / 1.12, 40, 16000))}
            else if (action === "freq+") {band.frequency.setValue(clamp(band.frequency.getValue() * 1.12, 40, 16000))}
            else if (action === "gain-") {band.gain.setValue(clamp(band.gain.getValue() - 0.5, -12, 12))}
            else if (action === "gain+") {band.gain.setValue(clamp(band.gain.getValue() + 0.5, -12, 12))}
            else if ((action === "wide" || action === "narrow") && "q" in band) {
                const bell = band as {q: {getValue(): number, setValue(value: number): void}}
                bell.q.setValue(clamp(bell.q.getValue() * (action === "wide" ? 0.8 : 1.25), 0.3, 8))
            }
            eq.enabled.setValue(true)
            })
            drawEq()
        }))
    drawEq()
    const eqTimer = window.setInterval(drawEq, 1500)
    lifecycle.own({terminate: () => window.clearInterval(eqTimer)})
    // EQ plugin window: the live graphic EQ moves out of the Inspector into
    // a floating VST-style window; closing returns it to its exact place.
    const eqPlaceholder = document.createComment("eq-section")
    const eqWindowState: {window?: HTMLElement, title?: HTMLElement} = {}
    const closeEqWindow = (): void => {
        if (!isDefined(eqWindowState.window)) {return}
        eqPlaceholder.replaceWith(eqSection)
        eqWindowState.window.remove()
        eqWindowState.window = undefined
        eqWindowState.title = undefined
    }
    const openEqWindow = (trackLabel: string): boolean => {
        if (!isDefined(context())) {return false}
        if (isDefined(eqWindowState.window)) {
            if (isDefined(eqWindowState.title)) {eqWindowState.title.textContent = `EQ — ${trackLabel}`}
            drawEq()
            return true
        }
        const win = document.createElement("div")
        win.className = `${className} tablet-eq-window`
        win.setAttribute("role", "dialog")
        win.setAttribute("aria-label", `EQ plugin for ${trackLabel}`)
        const head = document.createElement("div")
        head.className = "eq-window-head"
        const title = document.createElement("strong")
        title.textContent = `EQ — ${trackLabel}`
        const kind = document.createElement("span")
        kind.textContent = "Plugin"
        const close = document.createElement("button")
        close.className = "region-button"
        close.textContent = "✕ Close"
        close.onclick = closeEqWindow
        head.append(title, kind, close)
        let drag: Optional<{x: number, y: number, left: number, top: number}> = undefined
        head.onpointerdown = event => {
            if (event.target instanceof Element && event.target.closest("button") !== null) {return}
            drag = {x: event.clientX, y: event.clientY, left: win.offsetLeft, top: win.offsetTop}
            head.setPointerCapture(event.pointerId)
        }
        head.onpointermove = event => {
            if (!isDefined(drag)) {return}
            const clamped = MixSoundBehaviour.clampPluginWindow(
                drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y,
                window.innerWidth, window.innerHeight)
            win.style.left = `${clamped.left}px`
            win.style.top = `${clamped.top}px`
        }
        head.onpointerup = () => {drag = undefined}
        head.onpointercancel = () => {drag = undefined}
        eqSection.replaceWith(eqPlaceholder)
        win.append(head, eqSection)
        document.body.append(win)
        eqWindowState.window = win
        eqWindowState.title = title
        drawEq()
        return true
    }
    const onOpenEq = (event: Event): void => {
        const detail = (event as CustomEvent<{label?: string, handled?: boolean}>).detail
        const handled = openEqWindow(isDefined(detail?.label) && detail.label.length > 0
            ? detail.label : "Track")
        if (isDefined(detail)) {detail.handled = handled}
    }
    const onEqEscape = (event: KeyboardEvent): void => {
        if (event.key === "Escape" && isDefined(eqWindowState.window)) {
            event.preventDefault()
            closeEqWindow()
        }
    }
    window.addEventListener("tablet-open-eq", onOpenEq)
    window.addEventListener("keydown", onEqEscape)
    lifecycle.own({terminate: () => {
        window.removeEventListener("tablet-open-eq", onOpenEq)
        window.removeEventListener("keydown", onEqEscape)
        closeEqWindow()
    }})
    const applyMacroInner = (key: MacroKey, amount: number, create: boolean = true): void => {
        const current = context()
        if (!isDefined(current)) {return}
        const unit = current.host.audioUnitBoxAdapter().box
        switch (key) {
            case "tone": {
                const eq = create ? ensureEqBox(false) : findEqBox(false)
                if (isDefined(eq)) {
                    eq.enabled.setValue(true)
                    // Tone owns the top bands; Body owns the lows, so they never fight
                    eq.highShelf.gain.setValue(amount * 6)
                    eq.highBell.gain.setValue(amount * 3)
                }
                break
            }
            case "body": {
                const eq = create ? ensureEqBox(false) : findEqBox(false)
                if (isDefined(eq)) {
                    eq.enabled.setValue(true)
                    eq.lowShelf.gain.setValue(amount * 6)
                    eq.lowBell.gain.setValue(amount * 3)
                    eq.midBell.gain.setValue(amount * -1.5)
                }
                break
            }
            case "space": {
                const reverb = create ? ensureBox<ReverbDeviceBox>(ReverbDeviceBox, "Reverb", box => {
                    box.label.setValue("Room Reverb")
                    box.decay.setValue(0.45)
                }) : findBox<ReverbDeviceBox>(ReverbDeviceBox)
                if (isDefined(reverb)) {
                    reverb.enabled.setValue(amount > 0.01)
                    reverb.wet.setValue(amount <= 0.01 ? -60 : -36 + amount * 24)
                    reverb.decay.setValue(0.3 + amount * 0.45)
                }
                break
            }
            case "echo": {
                const delay = create ? ensureBox<DelayDeviceBox>(DelayDeviceBox, "Delay", box => {
                    box.label.setValue("Echo")
                    box.dry.setValue(0)
                }) : findBox<DelayDeviceBox>(DelayDeviceBox)
                if (isDefined(delay)) {
                    delay.enabled.setValue(amount > 0.01)
                    delay.wet.setValue(amount <= 0.01 ? -60 : -32 + amount * 20)
                    delay.feedback.setValue(0.2 + amount * 0.45)
                }
                break
            }
            case "punch": {
                const compressor = create ? ensureBox<CompressorDeviceBox>(CompressorDeviceBox, "Compressor", box => {
                    box.label.setValue("76 Punch")
                    box.mix.setValue(1)
                }) : findBox<CompressorDeviceBox>(CompressorDeviceBox)
                if (isDefined(compressor)) {
                    compressor.enabled.setValue(amount > 0.01)
                    compressor.threshold.setValue(-6 - amount * 24)
                    compressor.ratio.setValue(1 + amount * 11)
                    compressor.attack.setValue(0.1 + (1 - amount) * 2)
                    compressor.release.setValue(60 + amount * 140)
                    compressor.knee.setValue(2)
                    compressor.makeup.setValue(amount * 4)
                }
                break
            }
            case "warmth": {
                const sat = create ? ensureBox<WaveshaperDeviceBox>(WaveshaperDeviceBox, "Waveshaper", box => {
                    box.label.setValue("Opto Warmth")
                    box.equation.setValue("tanh")
                }) : findBox<WaveshaperDeviceBox>(WaveshaperDeviceBox)
                if (isDefined(sat)) {
                    sat.enabled.setValue(amount > 0.01)
                    sat.equation.setValue("tanh")
                    sat.inputGain.setValue(amount * 14)
                    sat.outputGain.setValue(amount * -7)
                    sat.mix.setValue(0.3 + amount * 0.5)
                }
                break
            }
            case "air": {
                const eq = create ? ensureEqBox(true) : findEqBox(true)
                if (isDefined(eq)) {
                    eq.enabled.setValue(amount > 0.01)
                    eq.highShelf.gain.setValue(amount * 8)
                }
                break
            }
            case "volume":
                unit.volume.setValue(amount)
                break
            case "pan":
                unit.panning.setValue(amount)
                break
        }
    }
    // Pass 61: a drag is ONE undo step - modify(..., false) while moving,
    // mark() when the finger lifts (same pattern as the volume slider).
    const applyMacro = (key: MacroKey, amount: number, create: boolean = true, mark: boolean = true): void => {
        const current = context(true)
        if (!isDefined(current)) {
            RuntimeNotifier.notify({icon: "Info", message: "Select a track first, then tap a channel strip preset."})
            return
        }
        try {
            current.project.editing.modify(() => applyMacroInner(key, amount, create), mark)
        } catch (error) {
            console.warn("Studio Channel Strip", error)
            RuntimeNotifier.notify({icon: "Info", message: "Channel strip could not apply to this track - select an instrument or audio track and try again."})
        }
    }

    const applyMacros = (values: Readonly<Record<string, number>>, mark: boolean): void => {
        const current = context(true)
        if (!isDefined(current)) {
            RuntimeNotifier.notify({icon: "Info", message: "Select a track first, then use Morph."})
            return
        }
        try {
            current.project.editing.modify(() => Object.entries(values)
                .forEach(([key, amount]) => applyMacroInner(key as MacroKey, amount)), mark)
        } catch (error) {
            console.warn("Studio Channel Strip", error)
            RuntimeNotifier.notify({icon: "Info", message: "Morph could not apply to this track - select an instrument or audio track and try again."})
        }
    }
    const markUndoStep = (): void => {context()?.project.editing.mark()}
    const inOneUndoStep = (action: () => void): void => {
        const current = context(true)
        if (!isDefined(current)) {
            RuntimeNotifier.notify({icon: "Info", message: "Select a track first, then tap a channel strip preset."})
            return
        }
        current.project.editing.modify(action)
    }

    // Morph/wood positions belong to a track: restore them on switch so
    // the first drag does not jump the new track to the old track's shape.
    const morphWood: {key: string, morph: number, wood: number,
        morphInput?: HTMLInputElement, woodInput?: HTMLInputElement} =
        {key: "", morph: 0, wood: 0.5}
    const morphSection = element.querySelector<HTMLElement>("[data-morph-perf]")
    if (isDefined(morphSection)) {
        const heading = document.createElement("span")
        heading.className = "name"; heading.textContent = "Morph · Piano wood · Performance FX"
        const hint = document.createElement("span")
        hint.className = "region-summary"
        hint.textContent = "Piano wood: left cleaner, right more hammer and woody body. Morph: Intimate (left) to Big worship (right). Hold an FX button to throw it, release restores your sound exactly."
        const morph = document.createElement("input")
        morph.type = "range"; morph.min = "0"; morph.max = "1"; morph.step = "any"; morph.value = "0"
        morph.style.cssText = "width:100%;min-height:3rem"
        morph.setAttribute("aria-label", "Morph Intimate to Big")
        morph.addEventListener("pointerdown", () => {context()?.project.editing.mark()})
        morphWood.morphInput = morph
        morph.addEventListener("input", () => {
            morphWood.morph = morph.valueAsNumber
            applyMacros(TabletBehaviour.morphMacros(morph.valueAsNumber), false)
            refresh()
        })
        morph.addEventListener("change", markUndoStep)
        const fxRow = document.createElement("div"); fxRow.className = "region-buttons"
        // Pass 71: snapshot the exact device fields, restore them on the
        // SAME track even if selection moved, seal undo at both boundaries
        // so a hold never merges into the next edit, restore on teardown.
        type FxField = {getValue(): number | boolean, setValue(value: never): void}
        const fxFields = (host: DeviceHost, macro: MacroKey): Array<FxField> => {
            const boxes = host.audioEffects.mapOr(chain => chain.adapters(), [])
                .map(adapter => adapter.box)
            const pick = <T,>(clazz: Class<T>): Optional<T> => {
                const found = boxes.find(box => box instanceof clazz)
                return isDefined(found) ? asInstanceOf(found, clazz) : undefined
            }
            switch (macro) {
                case "space": {
                    const box = pick(ReverbDeviceBox)
                    return isDefined(box) ? [box.enabled, box.wet, box.decay] as Array<FxField> : []
                }
                case "echo": {
                    const box = pick(DelayDeviceBox)
                    return isDefined(box) ? [box.enabled, box.wet, box.feedback] as Array<FxField> : []
                }
                case "punch": {
                    const box = pick(CompressorDeviceBox)
                    return isDefined(box) ? [box.enabled, box.threshold, box.ratio,
                        box.attack, box.release, box.knee, box.makeup] as Array<FxField> : []
                }
                case "air": {
                    const box = boxes.filter(entry => entry instanceof RevampDeviceBox)
                        .find(entry => entry.label.getValue() === "Air EQ")
                    return isDefined(box)
                        ? [box.enabled, box.highShelf.gain] as Array<FxField> : []
                }
                default:
                    return []
            }
        }
        TabletBehaviour.PerformanceFx.forEach(fx => {
            const button = document.createElement("button")
            button.className = "region-button"; button.textContent = `Hold: ${fx.label}`
            button.style.touchAction = "none"
            let held: Optional<{project: Project, host: DeviceHost,
                fields: Array<FxField>, values: Array<number | boolean>}> = undefined
            const end = (): void => {
                if (!isDefined(held)) {return}
                const restore = held
                held = undefined
                // Fields may be empty if the device was created by the hold:
                // re-find it now and switch it off, leaving the track as found.
                const fields = restore.fields.length > 0
                    ? restore.fields : fxFields(restore.host, fx.macro as MacroKey)
                restore.project.editing.modify(() => fields.forEach((field, index) => {
                    const value = restore.values[index]
                    field.setValue((isDefined(value) ? value : false) as never)
                }), false)
                restore.project.editing.mark()
                button.classList.remove("active"); refresh()
            }
            const start = (event: PointerEvent): void => {
                event.preventDefault()
                if (isDefined(held)) {return}
                const current = context()
                if (!isDefined(current)) {return}
                current.project.editing.mark()
                const fields = fxFields(current.host, fx.macro as MacroKey)
                held = {project: current.project, host: current.host, fields,
                    values: fields.map(field => field.getValue())}
                button.setPointerCapture(event.pointerId)
                applyMacro(fx.macro as MacroKey, fx.amount, true, false)
                button.classList.add("active"); refresh()
            }
            button.addEventListener("pointerdown", start)
            button.addEventListener("pointerup", end)
            button.addEventListener("pointercancel", end)
            button.addEventListener("lostpointercapture", end)
            lifecycle.own({terminate: end})
            fxRow.append(button)
        })
        const woodLabel = document.createElement("span")
        woodLabel.className = "name"; woodLabel.textContent = "Piano wood — hammer & body"
        const wood = document.createElement("input")
        wood.type = "range"; wood.min = "0"; wood.max = "1"; wood.step = "any"; wood.value = "0.5"
        wood.style.cssText = "width:100%;min-height:3rem"
        wood.setAttribute("aria-label", "Piano wood cleaner to woody")
        wood.addEventListener("pointerdown", () => {context()?.project.editing.mark()})
        morphWood.woodInput = wood
        wood.addEventListener("input", () => {
            morphWood.wood = wood.valueAsNumber
            applyMacros(TabletBehaviour.pianoWoodMacros(wood.valueAsNumber), false); refresh()})
        wood.addEventListener("change", markUndoStep)
        const woodRow = document.createElement("div"); woodRow.className = "region-buttons"
        ;[["Cleaner", 0], ["Natural wood", 0.5], ["More wood", 1]].forEach(([label, value]) => {
            const button = document.createElement("button")
            button.className = "region-button"; button.textContent = String(label)
            button.onclick = () => {wood.value = String(value); morphWood.wood = Number(value)
                applyMacros(TabletBehaviour.pianoWoodMacros(Number(value)), true); refresh()
                RuntimeNotifier.notify({icon: "Info", message: `Piano wood: ${label}. One Undo restores.`})}
            woodRow.append(button)
        })
        const morphLabel = document.createElement("span")
        morphLabel.className = "name"; morphLabel.textContent = "Morph — Intimate ↔ Big worship"
        morphSection.append(heading, hint, woodLabel, wood, woodRow, morphLabel, morph, fxRow)
    }
    // Pass 71: plugin-window preset chips land here and actually apply
    const onPreset = (event: Event): void => {
        const detail = (event as CustomEvent<{label: string, preset: string}>).detail
        if (!isDefined(detail)) {return}
        applyMacros(TabletBehaviour.presetMacros(detail.preset), true)
        refresh()
        RuntimeNotifier.notify({icon: "Info",
            message: `${detail.preset} applied to ${detail.label} - Tone/Space/Punch/Warmth/Air set, sliders still adjust it. One Undo restores.`})
    }
    const onMic = (event: Event): void => {
        const detail = (event as CustomEvent<{label: string, mic: string}>).detail
        if (!isDefined(detail)) {return}
        applyMacros(TabletBehaviour.micMacros(detail.mic), true); refresh()
        RuntimeNotifier.notify({icon: "Info", message: `Mic: ${detail.mic} - room and body set. One Undo restores.`})
    }
    window.addEventListener("tablet-mic", onMic)
    lifecycle.own({terminate: () => window.removeEventListener("tablet-mic", onMic)})
    const wheelSnapshot: {pitch?: Record<string, number>, mod?: Record<string, number>} = {}
    const onWheel = (event: Event): void => {
        const detail = (event as CustomEvent<{kind: string, value: number}>).detail
        if (!isDefined(detail)) {return}
        const kind = detail.kind === "pitch" ? "pitch" : "mod"
        const action = MixSoundBehaviour.wheelAction(isDefined(wheelSnapshot[kind]), detail.value)
        if (action === "ignore") {return}
        if (action === "restore") {
            const snapshot = wheelSnapshot[kind]
            wheelSnapshot[kind] = undefined
            if (isDefined(snapshot)) {applyMacros(snapshot, true)}
            refresh()
            return
        }
        if (action === "snapshot") {
            wheelSnapshot[kind] = kind === "pitch"
                ? {tone: readMacro("tone"), air: readMacro("air")}
                : {echo: readMacro("echo"), space: readMacro("space")}
            context()?.project.editing.mark()
        }
        if (kind === "pitch") {applyMacros({tone: detail.value, air: Math.max(0, detail.value)}, false)}
        else {applyMacros({echo: detail.value * 0.7, space: detail.value * 0.6}, false)}
        refresh()
    }
    window.addEventListener("tablet-wheel", onWheel)
    lifecycle.own({terminate: () => window.removeEventListener("tablet-wheel", onWheel)})
    window.addEventListener("tablet-preset", onPreset)
    lifecycle.own({terminate: () => window.removeEventListener("tablet-preset", onPreset)})
    const readMacro = (key: MacroKey): number => {
        const current = context()
        if (!isDefined(current)) {return 0}
        const unit = current.host.audioUnitBoxAdapter().box
        switch (key) {
            case "tone": {
                const eq = findEqBox(false)
                return isDefined(eq) && eq.enabled.getValue() ? clamp(eq.highShelf.gain.getValue() / 6, -1, 1) : 0
            }
            case "body": {
                const eq = findEqBox(false)
                return isDefined(eq) && eq.enabled.getValue() ? clamp(eq.lowShelf.gain.getValue() / 6, -1, 1) : 0
            }
            case "space": {
                const reverb = findBox<ReverbDeviceBox>(ReverbDeviceBox)
                return isDefined(reverb) && reverb.enabled.getValue()
                    ? clamp((reverb.wet.getValue() + 36) / 24, 0, 1) : 0
            }
            case "echo": {
                const delay = findBox<DelayDeviceBox>(DelayDeviceBox)
                return isDefined(delay) && delay.enabled.getValue()
                    ? clamp((delay.wet.getValue() + 32) / 20, 0, 1) : 0
            }
            case "punch": {
                const compressor = findBox<CompressorDeviceBox>(CompressorDeviceBox)
                return isDefined(compressor) && compressor.enabled.getValue()
                    ? clamp((compressor.ratio.getValue() - 1) / 11, 0, 1) : 0
            }
            case "warmth": {
                const sat = findBox<WaveshaperDeviceBox>(WaveshaperDeviceBox)
                return isDefined(sat) && sat.enabled.getValue() ? clamp(sat.inputGain.getValue() / 14, 0, 1) : 0
            }
            case "air": {
                const eq = findEqBox(true)
                return isDefined(eq) && eq.enabled.getValue() ? clamp(eq.highShelf.gain.getValue() / 8, 0, 1) : 0
            }
            case "volume":
                return clamp(unit.volume.getValue(), -96, 6)
            case "pan":
                return clamp(unit.panning.getValue(), -1, 1)
        }
    }
    const formatValue = (macro: Macro, amount: number): string => {
        switch (macro.key) {
            case "volume":
                return `${amount >= 0 ? "+" : ""}${amount.toFixed(1)} dB`
            case "pan":
                return Math.abs(amount) < 0.03 ? "Centre"
                    : amount < 0 ? `L ${Math.round(-amount * 100)}` : `R ${Math.round(amount * 100)}`
            case "tone":
                return Math.abs(amount) < 0.03 ? "Flat"
                    : amount < 0 ? `Warm ${Math.round(-amount * 100)}` : `Bright ${Math.round(amount * 100)}`
            case "body":
                return Math.abs(amount) < 0.03 ? "Flat"
                    : amount < 0 ? `Thin ${Math.round(-amount * 100)}` : `Full ${Math.round(amount * 100)}`
            default:
                return amount <= 0.01 ? "Off" : `${Math.round(amount * 100)}%`
        }
    }
    const active: {key: Nullable<MacroKey>} = {key: null}
    const fieldLifetime = lifecycle.own(new Terminator())
    const subscribed: {key: string} = {key: ""}
    const refresh = (): void => {
        const current = context()
        element.classList.toggle("hidden", !isDefined(current))
        if (!isDefined(current)) {return}
        const adapter = current.host.audioUnitBoxAdapter()
        const trackKey = adapter.box.address.toString()
        if (morphWood.key !== trackKey) {
            morphWood.key = trackKey
            morphWood.morph = 0
            morphWood.wood = 0.5
            if (isDefined(morphWood.morphInput)) {morphWood.morphInput.valueAsNumber = 0}
            if (isDefined(morphWood.woodInput)) {morphWood.woodInput.valueAsNumber = 0.5}
        }
        const name = adapter.label.length > 0 ? adapter.label : "Track"
        if (isDefined(eqWindowState.title)) {eqWindowState.title.textContent = `EQ — ${name}`}
        const volume = readMacro("volume")
        const pan = readMacro("pan")
        summary.textContent = `${name} · ${formatValue(macroOf("volume"), volume)} · ${formatValue(macroOf("pan"), pan)}`
        macros.forEach(macro => {
            const amount = readMacro(macro.key)
            if (active.key !== macro.key) {macro.input.valueAsNumber = amount}
            macro.value.textContent = formatValue(macro, active.key === macro.key ? macro.input.valueAsNumber : amount)
        })
        const pluginRow = element.querySelector<HTMLElement>("[data-plugin-buttons]")
        if (isDefined(pluginRow)) {
            const signature = current.host.audioEffects.mapOr(chain => chain.adapters(), [])
                .map(entry => `${entry.uuid.toString()}:${(entry.box as any).label.getValue()}`).join("|")
                + (current.host.audioUnitBoxAdapter().input.adapter()
                    .mapOr(input => `${input.uuid.toString()}:${input.labelField.getValue()}`, ""))
            if (pluginRow.dataset.signature !== signature) {
                pluginRow.dataset.signature = signature
                pluginRow.replaceChildren()
                const addPlugin = (label: string, device: any, kind: "instrument" | "effect",
                                   isEq: boolean = false): void => {
                    const button = document.createElement("button")
                    button.className = "region-button"
                    button.textContent = `Open ${label} plugin`
                    button.onclick = () => {
                        if (isEq) {
                            openEqWindow(name)
                            return
                        }
                        if (MixSoundBehaviour.pluginButtonOpensWindow(kind)) {
                            window.dispatchEvent(new CustomEvent("tablet-open-instrument"))
                        }
                        DeviceNavigation.reveal(service, current.host.audioUnitBoxAdapter(), device)
                    }
                    pluginRow.append(button)
                }
                current.host.audioUnitBoxAdapter().input.adapter().ifSome(input =>
                    addPlugin(MixSoundBehaviour.deviceLabel(input.labelField.getValue(), "Instrument"), input, "instrument"))
                current.host.audioEffects.ifSome(chain => chain.adapters().forEach(entry =>
                    addPlugin(MixSoundBehaviour.deviceLabel((entry.box as any).label.getValue(), entry.box.name),
                        entry, "effect",
                        MixSoundBehaviour.isEqPlugin((entry.box as any).label.getValue(), entry.box.name))))
                if (pluginRow.childElementCount === 0) {
                    pluginRow.textContent = "No plugins yet - use Add plugin below."
                }
            }
        }
        const boxes = current.host.audioEffects.mapOr(chain => chain.adapters(), [])
            .map(adapterEntry => adapterEntry.box)
        const identity = [adapter.box.address.toString(),
            ...boxes.map(box => box.address.toString())].join("|")
        if (identity === subscribed.key) {return}
        subscribed.key = identity
        fieldLifetime.terminate()
        const watch = (field: ObservableValue<number> | ObservableValue<boolean>): void => {
            fieldLifetime.own(field.subscribe(refresh))
        }
        watch(adapter.box.volume)
        watch(adapter.box.panning)
        boxes.forEach(box => {
            if (box instanceof RevampDeviceBox) {
                watch(box.highShelf.gain); watch(box.lowShelf.gain); watch(box.enabled)
            }
            if (box instanceof WaveshaperDeviceBox) {watch(box.inputGain); watch(box.enabled)}
            if (box instanceof ReverbDeviceBox) {watch(box.wet); watch(box.enabled)}
            if (box instanceof DelayDeviceBox) {watch(box.wet); watch(box.enabled)}
            if (box instanceof CompressorDeviceBox) {watch(box.ratio); watch(box.enabled)}
        })
        current.host.audioEffects.ifSome(chain => fieldLifetime.own(chain.catchupAndSubscribe({
            onAdd: () => refresh(),
            onRemove: () => refresh(),
            onReorder: () => refresh()
        })))
    }
    macros.forEach(macro => {
        lifecycle.ownAll(
            Events.subscribe(macro.input, "pointerdown", () => {
                active.key = macro.key
                context()?.project.editing.mark()
            }),
            Events.subscribe(macro.input, "input", () => {
                active.key = macro.key
                if (macro.min < 0 && macro.key !== "volume") {
                    macro.input.valueAsNumber = TabletBehaviour.snapCentre(macro.input.valueAsNumber)
                }
                applyMacro(macro.key, macro.input.valueAsNumber, true, false)
                macro.value.textContent = formatValue(macro, macro.input.valueAsNumber)
                refresh()
            }),
            Events.subscribe(macro.input, "change", () => {
                active.key = null
                markUndoStep()
                refresh()
            })
        )
    })
    lifecycle.own(Events.subscribe(resetButton, "click", () => inOneUndoStep(() => {
        applyMacro("tone", 0, false)
        applyMacro("space", 0, false)
        applyMacro("echo", 0, false)
        applyMacro("punch", 0, false)
        applyMacro("warmth", 0, false)
        applyMacro("body", 0, false)
        applyMacro("air", 0, false)
        applyMacro("pan", 0)
        morphWood.morph = 0
        morphWood.wood = 0.5
        if (isDefined(morphWood.morphInput)) {morphWood.morphInput.valueAsNumber = 0}
        if (isDefined(morphWood.woodInput)) {morphWood.woodInput.valueAsNumber = 0.5}
        refresh()
    })))
    stripButtons.forEach(button => lifecycle.own(Events.subscribe(button, "click", () => inOneUndoStep(() => {
        switch (button.dataset.strip) {
            case "strip": applyMacro("punch", 0.45); applyMacro("warmth", 0.4); applyMacro("air", 0.35); break
            case "punch": applyMacro("punch", 0.65); break
            case "warmth": applyMacro("warmth", 0.55); applyMacro("punch", 0.25); break
            case "air": applyMacro("air", 0.5); break
            case "vocal":
                applyMacro("body", -0.25); applyMacro("tone", 0.3); applyMacro("air", 0.45)
                applyMacro("punch", 0.5); applyMacro("warmth", 0.3)
                applyMacro("echo", 0.25); applyMacro("space", 0.4); break
            case "piano":
                applyMacro("body", 0.2); applyMacro("tone", 0.1); applyMacro("air", 0.25)
                applyMacro("punch", 0.2); applyMacro("warmth", 0.2)
                applyMacro("echo", 0); applyMacro("space", 0.45); break
            case "drums":
                applyMacro("body", 0.35); applyMacro("tone", 0.25); applyMacro("air", 0.3)
                applyMacro("punch", 0.65); applyMacro("warmth", 0.35)
                applyMacro("echo", 0); applyMacro("space", 0.2); break
            case "bass":
                applyMacro("body", 0.5); applyMacro("tone", -0.2); applyMacro("air", 0)
                applyMacro("punch", 0.45); applyMacro("warmth", 0.4)
                applyMacro("echo", 0); applyMacro("space", 0); break
            case "pad":
                applyMacro("body", 0.1); applyMacro("tone", -0.15); applyMacro("air", 0.35)
                applyMacro("punch", 0.15); applyMacro("warmth", 0.45)
                applyMacro("echo", 0.45); applyMacro("space", 0.75); break
            case "sub":
                applyMacro("body", 0.6); applyMacro("tone", -0.4); applyMacro("air", 0)
                applyMacro("punch", 0.35); applyMacro("warmth", 0.55)
                applyMacro("echo", 0); applyMacro("space", 0); break
        }
        const current = context()
        RuntimeNotifier.notify({icon: "Info", message: isDefined(current)
            ? `Studio Channel Strip applied to ${current.host.audioUnitBoxAdapter().label || "track"} - Punch/Warmth/Air/EQ are in its chain below.`
            : "Select a track first, then tap a channel strip preset."})
        refresh()
    }))))
    const selectedNotes = () => {
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {return {project: undefined, notes: [] as Array<any>}}
        const {project} = profile.unwrap()
        const notes: Array<any> = []
        project.regionSelection.selected().forEach(region => {
            if (region.isNoteRegion()) {
                region.optCollection.ifSome(collection =>
                    collection.events.asArray().forEach(event => notes.push(event)))
            }
        })
        return {project, notes}
    }
    const refreshRegion = (): void => {
        const {project, notes} = selectedNotes()
        const regions = isDefined(project) ? project.regionSelection.selected().length : 0
        regionSummary.textContent = regions === 0 ? "Tap a region to edit its notes here"
            : notes.length === 0 ? `${regions} region selected · no notes`
            : `${regions} region · ${notes.length} notes · avg velocity ${Math.round(notes.reduce((sum, note) => sum + note.velocity, 0) / notes.length * 100)}%`
        regionButtons.forEach(button => {button.disabled = notes.length === 0})
    }
    regionButtons.forEach(button => lifecycle.own(Events.subscribe(button, "click", () => {
        const {project, notes} = selectedNotes()
        if (!isDefined(project) || notes.length === 0) {return}
        const shifts = new Map<number, number>()
        project.editing.modify(() => notes.forEach(note => {
            switch (button.dataset.action) {
                case "quantize": note.box.position.setValue(Math.round(note.position / 240) * 240); break
                case "down": note.box.pitch.setValue(Math.max(0, note.pitch - 1)); break
                case "up": note.box.pitch.setValue(Math.min(127, note.pitch + 1)); break
                case "softer": note.box.velocity.setValue(Math.max(0.05, note.velocity - 0.1)); break
                case "louder": note.box.velocity.setValue(Math.min(1, note.velocity + 0.1)); break
                case "humanise": {
                    const shift = shifts.get(note.position) ?? Math.round((Math.random() + Math.random() - 1) * 28)
                    shifts.set(note.position, shift)
                    note.box.position.setValue(Math.max(0, note.position + shift))
                    break
                }
            }
        }))
        refreshRegion()
    })))
    const profileLifetime = lifecycle.own(new Terminator())
    lifecycle.own(service.projectProfileService.catchupAndSubscribe((profile: Option<ProjectProfile>) => {
        profileLifetime.terminate()
        subscribed.key = ""
        profile.ifSome(({project}) => profileLifetime.ownAll(
            project.userEditingManager.audioUnit.catchupAndSubscribe(() => {
                subscribed.key = ""
                refresh()
            }),
            project.regionSelection.catchupAndSubscribe({
                onSelected: () => refreshRegion(), onDeselected: () => refreshRegion()
            })))
        refresh()
    }))
    refresh()
    refreshRegion()
    return element
}
