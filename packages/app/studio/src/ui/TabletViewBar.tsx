import css from "./TabletViewBar.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {asInstanceOf, Exec, isDefined, Lifecycle, Optional, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {EffectFactories} from "@opendaw/studio-core"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {PanelType} from "@/ui/workspace/PanelType.ts"
import {CreateTrack} from "@/ui/browse/CreateTrackButtons"
import {
    AudioUnitGroups, Devices, InstrumentFactories, RegionEditing, SamplerZones,
    TrackBoxAdapter, TrackType, TunerDeviceBoxAdapter
} from "@opendaw/studio-adapters"
import {TunerDeviceEditor} from "@/ui/devices/audio-effects/TunerDeviceEditor"
import {AudioUnitBox, MarkerBox, NoteRegionBox, SamplerDeviceBox, SamplerGroupBox} from "@opendaw/studio-boxes"
import {TrackColours} from "@/ui/timeline/TrackColours"
import {TabletBehaviour} from "@/ui/TabletBehaviour"
import {Bounces} from "@/service/Bounces"
import {AudioContentFactory} from "@opendaw/studio-core"
import {TimelineDragAndDrop} from "@/ui/timeline/tracks/audio-unit/TimelineDragAndDrop"

const className = Html.adoptStyleSheet(css, "TabletViewBar")
const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TabletViewBar = ({lifecycle, service}: Construct): HTMLElement => {
    if (!coarsePointer) {return <div className="hidden"/>}
    const buttons = new Map<string, HTMLButtonElement>()
    let lastKeyboardKey = TabletBehaviour.validPlayMode(sessionStorage.getItem("tablet-play-mode") ?? "")
    window.addEventListener("tablet-play-mode", event => {
        lastKeyboardKey = TabletBehaviour.validPlayMode((event as CustomEvent<string>).detail)
    })
    const panelVisible = (type: PanelType): boolean =>
        service.hasProfile && service.layout.screen.getValue() === "default"
        && service.panelLayout.getByType(type).isVisible
    const captureState = {available: false}
    const needSong = (): boolean => {
        if (service.hasProfile) {return false}
        RuntimeNotifier.notify({message: "Open or start a song first, then tap that again.", icon: "Info"})
        return true
    }
    const playBarState = {open: false}
    const morphState = {open: false}
    const refresh = () => {
        const active = TabletBehaviour.viewBarActive({
            screen: service.layout.screen.getValue() ?? "",
            editorVisible: panelVisible(PanelType.ContentEditor),
            inspectorVisible: panelVisible(PanelType.DevicePanel),
            keyboardVisible: service.isSoftwareKeyboardVisible(),
            lastKeyboardKey,
            tunerOpen: document.querySelector("[data-tablet-tuner]") !== null,
            takesOn: service.hasProfile
                && service.engine.preferences.settings.recording.allowTakes,
            captureAvailable: captureState.available,
            stepsOpen: document.querySelector("[data-tablet-kind=\"steps\"]") !== null,
            morphOpen: morphState.open && panelVisible(PanelType.DevicePanel)
        })
        buttons.forEach((button, key) => {
            const isActive = active[key] ?? false
            button.classList.toggle("active", isActive)
            button.setAttribute("aria-pressed", String(isActive))
        })
        const playButton = buttons.get("play")
        if (playButton !== undefined && playBarState.open) {
            playButton.classList.add("active")
            playButton.setAttribute("aria-pressed", "true")
        }
        TabletBehaviour.PlayModes.forEach(key =>
            buttons.get(key)?.classList.toggle("last-used", key === lastKeyboardKey))
        const tunerButton = buttons.get("tuner")
        if (tunerButton !== undefined) {
            tunerButton.textContent = TabletBehaviour.tunerLabel(active.tuner)
        }
    }
    lifecycle.own(service.layout.screen.subscribe(refresh))
    const make = (key: string, label: string, action: Exec): HTMLButtonElement => {
        const button: HTMLButtonElement = <button onclick={() => {
            action()
            setTimeout(refresh, 60)
            setTimeout(refresh, 220)
        }}>{label}</button>
        button.dataset.key = key
        buttons.set(key, button)
        return button
    }
    const closePanels = (except?: PanelType) => {
        ;[PanelType.ContentEditor, PanelType.DevicePanel].forEach(type => {
            if (type === except) {return}
            const panel = service.panelLayout.getByType(type)
            if (panel.isVisible) {panel.toggleMinimize()}
        })
    }
    const togglePanel = (type: PanelType) => {
        if (needSong()) {return}
        if (service.isSoftwareKeyboardVisible()) {service.toggleSoftwareKeyboard()}
        closePanels(type)
        if (service.layout.screen.getValue() !== "default") {
            service.switchScreen("default")
            setTimeout(() => service.panelLayout.showIfAvailable(type), 80)
            return
        }
        service.panelLayout.getByType(type).toggleMinimize()
    }
    const toggleKeyboard = () => {
        if (needSong()) {return}
        if (!service.isSoftwareKeyboardVisible()) {closePanels()}
        if (service.layout.screen.getValue() !== "default") {service.switchScreen("default")}
        service.toggleSoftwareKeyboard()
    }

    // Tablet DAW fork: touch Tools palette - plain-language region tools, big buttons.
    // Every tool is one undo step and says what it needs instead of failing silently.
    const notify = (message: string): void =>
        RuntimeNotifier.notify({message, icon: "Info"})
    const selectedRegions = () => service.hasProfile ? service.project.regionSelection.selected() : []
    const toolButton = (label: string, action: Exec): HTMLButtonElement =>
        <button onclick={action}>{label}</button>

    // Pro Tools-style clip gain: audio regions move in dB, note regions scale velocity
    const regionGain = (step: number): void => {
        const regions = selectedRegions()
        if (regions.length === 0) {notify("Tap a region first, then Region gain."); return}
        service.project.editing.modify(() => regions.forEach(region => {
            if (region.isAudioRegion()) {
                region.gain.setValue(Math.min(12, Math.max(-24, region.gain.getValue() + step)))
            } else if (region.isNoteRegion()) {
                region.optCollection.ifSome(collection => collection.events.asArray().forEach(note =>
                    note.box.velocity.setValue(Math.min(1, Math.max(0.05, note.velocity + step * 0.08)))))
            }
        }))
        const audio = regions.find(region => region.isAudioRegion())
        notify(audio !== undefined && audio.isAudioRegion()
            ? `Region gain ${audio.gain.getValue().toFixed(0)} dB.`
            : step > 0 ? "Notes louder." : "Notes softer.")
    }
    // memory-location style jump between section markers
    const jumpMarker = (direction: number): void => {
        if (!service.hasProfile) {return}
        const {project} = service
        const markers = project.timelineBoxAdapter.markerTrack.events.asArray()
        if (markers.length === 0) {notify("No markers yet - Add marker first."); return}
        const at = project.engine.position.getValue()
        const target = direction > 0
            ? markers.find(marker => marker.position > at + 1) ?? markers[0]
            : [...markers].reverse().find(marker => marker.position < at - 1) ?? markers[markers.length - 1]
        service.timeline.primaryVisibility.markers.setValue(true)
        project.engine.setPosition(target.position)
        notify(`Jumped to "${target.label}".`)
    }
    // Touch marquee: one-shot overlay, drag a box over the timeline, regions inside select live.
    // Rows come from the [data-unit] track elements, time from the timeline range, so no
    // timeline internals are needed. A tap (or cancel) restores the previous selection.
    const marquee: {overlay?: HTMLElement} = {}
    const startMarquee = (): void => {
        if (isDefined(marquee.overlay)) {
            marquee.overlay.remove()
            marquee.overlay = undefined
            notify("Marquee off.")
            return
        }
        if (!service.hasProfile) {return}
        const regionsElement = document.querySelector<HTMLElement>("[data-scope=\"regions\"]")
        if (!isDefined(regionsElement)) {
            notify("Open Tracks first, then Marquee select.")
            return
        }
        const {project} = service
        const previous = [...selectedRegions()]
        const overlay = document.createElement("div")
        overlay.style.cssText = "position:fixed;inset:0;z-index:9999;touch-action:none;" +
            "background:rgba(0,0,0,0.08);cursor:crosshair"
        const hint = document.createElement("div")
        hint.textContent = "Drag a box around the regions you want — tap to cancel"
        hint.style.cssText = "position:absolute;top:1rem;left:50%;transform:translateX(-50%);" +
            "padding:0.6em 1.2em;border-radius:2em;background:hsla(145,45%,22%,0.92);color:white;" +
            "font-size:1em;pointer-events:none;white-space:nowrap"
        const rectangle = document.createElement("div")
        rectangle.style.cssText = "position:absolute;display:none;border:2px solid hsl(145,65%,55%);" +
            "background:hsla(145,65%,55%,0.18);border-radius:0.3em;pointer-events:none"
        overlay.append(hint, rectangle)
        document.body.append(overlay)
        marquee.overlay = overlay
        const drag = {active: false, startX: 0, startY: 0, lastKey: ""}
        const finish = (restore: boolean, message: string): void => {
            if (restore) {
                project.regionSelection.deselectAll()
                previous.forEach(region => project.regionSelection.select(region))
            }
            overlay.remove()
            if (marquee.overlay === overlay) {marquee.overlay = undefined}
            notify(message)
        }
        const applySelection = (clientX: number, clientY: number): number => {
            const xMin = Math.min(drag.startX, clientX)
            const xMax = Math.max(drag.startX, clientX)
            const yMin = Math.min(drag.startY, clientY)
            const yMax = Math.max(drag.startY, clientY)
            rectangle.style.display = "block"
            rectangle.style.left = `${xMin}px`
            rectangle.style.top = `${yMin}px`
            rectangle.style.width = `${xMax - xMin}px`
            rectangle.style.height = `${yMax - yMin}px`
            const regionsRect = regionsElement.getBoundingClientRect()
            const {range} = service.timeline
            const unitMin = Math.max(0, range.xToUnit(xMin - regionsRect.left))
            const unitMax = Math.max(0, range.xToUnit(xMax - regionsRect.left))
            const rowUuids = new Set(Array.from(document.querySelectorAll<HTMLElement>("[data-unit]"))
                .filter(row => {
                    const bounds = row.getBoundingClientRect()
                    return bounds.height > 0 && bounds.bottom > yMin && bounds.top < yMax
                })
                .map(row => row.dataset.unit))
            const enclosed = xMax < regionsRect.left || xMin > regionsRect.right ? []
                : project.rootBoxAdapter.audioUnits.adapters()
                    .filter(unit => rowUuids.has(UUID.toString(unit.uuid)))
                    .flatMap(unit => [...unit.tracks.values()]
                        .flatMap(track => track.regions.collection.asArray()))
                    .filter(region => region.position < unitMax && region.complete > unitMin)
            const key = enclosed.map(region => UUID.toString(region.uuid)).join(",")
            if (key !== drag.lastKey) {
                drag.lastKey = key
                project.regionSelection.deselectAll()
                enclosed.forEach(region => project.regionSelection.select(region))
            }
            return enclosed.length
        }
        overlay.addEventListener("pointerdown", event => {
            drag.active = true
            drag.startX = event.clientX
            drag.startY = event.clientY
            overlay.setPointerCapture(event.pointerId)
            event.preventDefault()
        })
        overlay.addEventListener("pointermove", event => {
            if (drag.active) {applySelection(event.clientX, event.clientY)}
        })
        overlay.addEventListener("pointerup", event => {
            if (!drag.active) {finish(true, "Marquee cancelled."); return}
            drag.active = false
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 12) {
                finish(true, "Marquee cancelled - drag a box around regions to select them together.")
                return
            }
            const count = applySelection(event.clientX, event.clientY)
            finish(false, count === 0 ? "No regions in that box - nothing selected."
                : `${count} region${count === 1 ? "" : "s"} selected. Tools actions now apply to all of them.`)
        })
        overlay.addEventListener("pointercancel", () => finish(true, "Marquee cancelled."))
        notify("Marquee: drag a box around regions on the timeline.")
    }
    // Track grouping: real group buses (project.grouping), plus group-aware mute/solo/volume
    // acting on every member track so the headers show the state, Logic-group style.
    const selectedUnits = (): ReadonlyArray<AudioUnitBox> =>
        service.hasProfile ? service.project.audioUnitSelection.selected() : []
    const resolveGroup = (): Optional<AudioUnitBox> => {
        const selected = selectedUnits().at(0)
        if (!isDefined(selected)) {return undefined}
        return AudioUnitGroups.isGroup(selected) ? selected
            : AudioUnitGroups.parent(selected).unwrapOrUndefined()
    }
    const groupMembers = (group: AudioUnitBox): Array<AudioUnitBox> =>
        AudioUnitGroups.subtree(service.project.rootBox, group)
            .filter(unit => unit !== group && !AudioUnitGroups.isGroup(unit))
    const groupLabel = (group: AudioUnitBox): string =>
        AudioUnitGroups.bus(group).mapOr(bus => bus.label.getValue(), "Group")
    const needGroup = (): Optional<AudioUnitBox> => {
        const group = resolveGroup()
        if (!isDefined(group)) {
            notify("Select a grouped track (or its group) first - or select tracks and tap Group tracks.")
        }
        return group
    }
    const groupToggle = (field: "mute" | "solo"): void => {
        const group = needGroup()
        if (!isDefined(group)) {return}
        const members = groupMembers(group)
        if (members.length === 0) {notify(`"${groupLabel(group)}" has no tracks in it yet.`); return}
        const target = !members.every(unit => unit[field].getValue())
        service.project.editing.modify(() => members.forEach(unit => unit[field].setValue(target)))
        notify(`${groupLabel(group)}: ${members.length} tracks ${field === "mute"
            ? target ? "muted" : "unmuted" : target ? "soloed" : "unsoloed"}.`)
    }
    const groupVolume = (step: number): void => {
        const group = needGroup()
        if (!isDefined(group)) {return}
        const members = groupMembers(group)
        if (members.length === 0) {notify(`"${groupLabel(group)}" has no tracks in it yet.`); return}
        service.project.editing.modify(() => members.forEach(unit =>
            unit.volume.setValue(Math.min(6, Math.max(-60, unit.volume.getValue() + step)))))
        notify(`${groupLabel(group)} volume ${step > 0 ? "+" : "−"}1 dB on ${members.length} tracks - balance kept.`)
    }
    // Take lanes / playlist picker: overlapping "Take N" regions on one track, in take order.
    const takePattern = /^(★ )?Take (\d+)/
    const allRegions = () => service.project.rootBoxAdapter.audioUnits.adapters()
        .flatMap(unit => [...unit.tracks.values()]
            .flatMap(track => track.regions.collection.asArray()))
    const takeLane = () => {
        const takes = allRegions().filter(region => takePattern.test(region.label))
        if (takes.length < 2) {return undefined}
        const anchor = selectedRegions().find(region => takes.includes(region))
            ?? takes.find(region => !region.mute)
            ?? takes.find(region => region.label.startsWith("★"))
            ?? takes[0]
        const anchorTrack = anchor.trackBoxAdapter.unwrapOrUndefined()
        const overlapping = takes.filter(region =>
            region.trackBoxAdapter.unwrapOrUndefined() === anchorTrack
            && region.position < anchor.complete && region.complete > anchor.position)
        const group = (overlapping.length > 1 ? overlapping : takes
            .filter(region => region.trackBoxAdapter.unwrapOrUndefined() === anchorTrack))
            .toSorted((left, right) =>
                Number(takePattern.exec(left.label)?.[2] ?? 0) - Number(takePattern.exec(right.label)?.[2] ?? 0)
                || left.position - right.position)
        return group.length < 2 ? undefined : {group, anchor}
    }
    const needTakeLane = () => {
        const lane = takeLane()
        if (!isDefined(lane)) {
            notify("Record in a cycle with Takes on first - then the take picker auditions each pass.")
        }
        return lane
    }
    const cycleTake = (direction: number): void => {
        if (!service.hasProfile) {return}
        const lane = needTakeLane()
        if (!isDefined(lane)) {return}
        const {project} = service
        const current = lane.group.findIndex(region => !region.mute)
        const anchorIndex = lane.group.indexOf(lane.anchor)
        const nextIndex = current < 0 ? anchorIndex
            : (current + direction + lane.group.length) % lane.group.length
        const next = lane.group[nextIndex]
        project.editing.modify(() => lane.group.forEach(region =>
            region.box.mute.setValue(region !== next)))
        project.regionSelection.deselectAll()
        project.regionSelection.select(next)
        notify(`Comp: take ${nextIndex + 1} of ${lane.group.length} - hearing "${next.label}". ` +
            "Prev/Next take to audition, ★ marks the keeper. Others stay muted, nothing deleted.")
    }
    const playlistStep = (direction: number): void => {
        if (!service.hasProfile) {return}
        const {project} = service
        const selected = selectedRegions().at(0)
        const track = selected?.trackBoxAdapter.unwrapOrUndefined()
        const pool = (isDefined(track) ? track.regions.collection.asArray()
            : selectedUnits().length > 0 ? allRegions().filter(region => {
                const owner = region.trackBoxAdapter.unwrapOrUndefined()
                return isDefined(owner) && [...project.rootBoxAdapter.audioUnits.adapters()]
                    .filter(unit => selectedUnits().includes(unit.box))
                    .some(unit => [...unit.tracks.values()].includes(owner))
            }) : allRegions())
            .toSorted((left, right) => left.position - right.position)
        if (pool.length === 0) {notify("No regions yet - record or add one first."); return}
        const at = project.engine.position.getValue()
        const current = isDefined(selected) ? pool.indexOf(selected)
            : direction > 0 ? pool.findIndex(region => region.position > at) - 1
                : pool.findLastIndex(region => region.position < at) + 1
        const nextIndex = Math.min(pool.length - 1, Math.max(0, current + direction))
        const next = pool[nextIndex]
        project.regionSelection.deselectAll()
        project.regionSelection.select(next)
        project.engine.setPosition(next.position)
        notify(`Playlist: region ${nextIndex + 1} of ${pool.length} - "${next.label}", playhead moved there.` +
            (nextIndex === current ? direction > 0 ? " That is the last one." : " That is the first one." : ""))
    }

    // Pass 61: sampler-lite + chop-to-pads as real sampler zones (Logic Quick
    // Sampler style). The original region stays put, the transport is never
    // hijacked, and pads/keys play only the new sampler track.
    const samplerBusy = {busy: false}
    const makeSamplerInner = async (slices: number, lazyTapPositions: ReadonlyArray<number> = []): Promise<boolean> => {
        const region = selectedRegions().find(candidate => candidate.isAudioRegion())
        if (!isDefined(region) || !region.isAudioRegion()) {
            notify(slices > 1
                ? "Tap an audio region first, then Chop to pads slices it for the pads."
                : slices === 0
                ? "Tap an audio region first (a chord, a vocal, a guitar harmonic), then One-sample pad turns it into a playable pad sound."
                : "Tap an audio region first, then Make playable sampler plays it from the keys.")
            return false
        }
        const file = region.optFile.unwrapOrUndefined()
        if (!isDefined(file)) {notify("That region has no audio file yet - wait for it to load, then try again."); return false}
        const info = await file.audioData.catch(() => undefined)
        if (!isDefined(info) || !service.hasProfile) {
            notify("That audio could not be loaded for sampling - play the region once so it loads, then try again.")
            return false
        }
        const {project} = service
        const range = TabletBehaviour.regionFileRange({
            timeBase: region.timeBase,
            waveformOffset: region.waveformOffset.getValue(),
            loopOffset: region.box.loopOffset.getValue(),
            loopOffsetSeconds: project.tempoMap.intervalToSeconds(
                region.position, region.position + region.box.loopOffset.getValue()),
            durationSeconds: project.tempoMap.intervalToSeconds(region.position, region.complete),
            fileSeconds: file.endInSeconds,
            warpMarkers: region.optWarpMarkers.mapOr(collection => collection.asArray()
                .map(marker => ({position: marker.position, seconds: marker.seconds})), [])
        })
        const padPlan = slices === 0
            ? TabletBehaviour.oneSamplePadPlan(range.start, range.end, info.sampleRate) : undefined
        const zones = isDefined(padPlan)
            ? [{label: "Pad", keyLow: padPlan.keyLow, keyHigh: padPlan.keyHigh,
                rootKey: padPlan.rootKey, startFrame: padPlan.startFrame,
                endFrame: padPlan.endFrame, oneShot: padPlan.oneShot}]
            : lazyTapPositions.length > 0
            ? TabletBehaviour.lazyChopZonePlan(range.start, range.end,
                lazyTapPositions.map(position => range.start
                    + project.tempoMap.intervalToSeconds(region.position, position)), info.sampleRate)
            : TabletBehaviour.samplerZonePlan(range.start, range.end, info.sampleRate, slices)
        if (zones.length === 0) {
            notify("Tap at least one Chop point inside the region while it plays, then Make slices.")
            return false
        }
        const name = slices > 1 ? `Slices: ${region.label}`
            : slices === 0 ? `Pad: ${region.label}` : `Sampler: ${region.label}`
        const product = project.editing.modify(() => {
            const created = project.api.createInstrumentAt(
                InstrumentFactories.Sampler, project.api.insertionAfterSelection())
            created.instrumentBox.label.setValue(name)
            const samplerBox = asInstanceOf(created.instrumentBox, SamplerDeviceBox)
            const groupPointer = [...samplerBox.groups.pointerHub.incoming()].at(0)
            const group = isDefined(groupPointer)
                ? asInstanceOf(groupPointer.box, SamplerGroupBox)
                : SamplerZones.createGroup(project.boxGraph, samplerBox, name)
            zones.forEach(plan => {
                const zone = SamplerZones.create(project.boxGraph, samplerBox, group, file.box)
                zone.keyLow.setValue(plan.keyLow)
                zone.keyHigh.setValue(plan.keyHigh)
                zone.rootKey.setValue(plan.rootKey)
                zone.sampleStart.setValue(plan.startFrame)
                zone.sampleEnd.setValue(plan.endFrame)
                zone.oneShot.setValue(plan.oneShot)
                if (isDefined(padPlan)) {
                    zone.loopMode.setValue(1)
                    zone.loopStart.setValue(padPlan.loopStart)
                    zone.loopEnd.setValue(padPlan.loopEnd)
                }
                zone.gain.setValue(Math.min(12, Math.max(-24, region.gain.getValue())))
            })
            return created
        }).unwrapOrUndefined()
        if (!isDefined(product)) {notify("Could not make a sampler from that region."); return false}
        project.trackFocus.focus(project.boxAdapters.adapterFor(product.trackBox, TrackBoxAdapter))
        const mode = slices > 1 ? "pads" : "keyboard"
        sessionStorage.setItem("tablet-chop-pads", slices > 1 ? "1" : "0")
        sessionStorage.setItem("tablet-slice-unit", UUID.toString(product.audioUnitBox.address.uuid))
        sessionStorage.setItem("tablet-slice-count", String(zones.length))
        localStorage.removeItem("tablet-chop-slices")
        lastKeyboardKey = mode
        sessionStorage.setItem("tablet-play-mode", mode)
        window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: mode}))
        if (!service.isSoftwareKeyboardVisible()) {toggleKeyboard()}
        notify(slices > 1
            ? `Chopped into ${zones.length} slices on a new Slices track - tap the pads, each plays its slice. Original region untouched. Undo removes the Slices track.`
            : slices === 0
            ? `One-sample pad made from "${region.label}" - the middle of the sound loops into a pad you play across the keyboard, middle C is the original pitch. Add Space/Warmth in Inspector to make it worship. Undo removes it.`
            : `Sampler track made from "${region.label}" - play it on the keyboard, middle C is the original pitch. Undo removes it.`)
        refresh()
        return true
    }
    // Pass 71: double-tap while audio loads made two sampler tracks
    const makeSampler = async (slices: number, lazyTapPositions: ReadonlyArray<number> = []): Promise<boolean> => {
        if (!TabletBehaviour.samplerMayStart(samplerBusy.busy)) {
            notify("Already making that sampler - one moment.")
            return false
        }
        samplerBusy.busy = true
        try {
            return await makeSamplerInner(slices, lazyTapPositions)
        } finally {
            samplerBusy.busy = false
        }
    }
    const chopToPads = (slices: number): void => {void makeSampler(slices)}
    // Pass 59: beat breaker - first 16th stutters across the bar (audio + notes)
    const beatBreaker = (): void => {
        const region = selectedRegions().at(0)
        if (!isDefined(region)) {
            notify("Tap a region first, then Beat breaker stutters its first slice.")
            return
        }
        const plan = TabletBehaviour.stutterPlan(region.duration)
        if (plan.length < 2) {notify("That region is too short to stutter - pick at least a beat."); return}
        const {project} = service
        if (region.isAudioRegion()) {
            const start = region.position
            const baseGain = region.gain.getValue()
            project.editing.modify(() => {
                const parts = [region]
                ;[...plan.slice(1)].reverse().forEach(step =>
                    RegionEditing.cut(region, start + step.offset, true)
                        .ifSome(right => parts.push(right)))
                const ordered = parts.toSorted((left, right) => left.position - right.position)
                const first = ordered[0]
                ordered.slice(1, plan.length).forEach((part, index) => {
                    const at = part.position
                    part.box.delete()
                    const copy = first.copyTo({position: at})
                    copy.box.label.setValue(`Stutter ${index + 2}`)
                    copy.gain.setValue(baseGain + plan[index + 1].gainDb)
                    copy.fading.inField.setValue(0)
                    copy.fading.outField.setValue(0)
                })
                first.box.label.setValue("Stutter 1")
                first.fading.outField.setValue(0)
            })
            notify(`Beat breaker: first slice stutters ${plan.length} times across the first bar only - the rest of the region is untouched. Undo restores the original bar.`)
        } else if (region.isNoteRegion()) {
            const done = {value: false}
            project.editing.modify(() => region.optCollection.ifSome(collection => {
                const start = region.loopOffset
                const source = collection.events.asArray()
                    .filter(note => note.position >= start
                        && note.position < start + TabletBehaviour.StutterStep)
                if (source.length === 0) {return}
                const barEnd = start + plan.length * TabletBehaviour.StutterStep
                collection.events.asArray()
                    .filter(note => note.position >= start + TabletBehaviour.StutterStep
                        && note.position < barEnd)
                    .forEach(note => {
                        const noteEnd = note.position + note.duration
                        if (noteEnd > barEnd) {
                            note.copyTo({position: barEnd, duration: noteEnd - barEnd})
                        }
                        note.box.delete()
                    })
                plan.slice(1).forEach(step => source.forEach(note => note.copyTo({
                    position: note.position + step.offset,
                    duration: Math.min(note.duration, TabletBehaviour.StutterStep),
                    velocity: Math.min(1, note.velocity * step.velocityScale)
                })))
                done.value = true
            }))
            notify(done.value
                ? `Beat breaker: the first slice of notes stutters ${plan.length} times across the first bar only. Undo restores the original bar.`
                : "No notes in the first slice of that region - move notes to its start, then stutter.")
        } else {
            notify("Beat breaker works on audio and note regions.")
        }
    }
    // Pass 59: ? help overlay, plain tips, one tap to close
    const showHelp = (): void => {
        document.querySelector("[data-tablet-help]")?.remove()
        const overlay = document.createElement("div")
        overlay.dataset.tabletHelp = ""
        overlay.className = "tablet-help-overlay"
        const card = document.createElement("div")
        card.className = "tablet-help-card"
        const title = document.createElement("h2")
        title.textContent = "Quick help"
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

    // Pass 60: Capture Keep that - always visible, lights up when playable
    const captureAvailable = (): boolean => {
        if (!service.hasProfile) {return false}
        let available = false
        service.project.subscribeMidiCaptureAvailable(value => {available = value}).terminate()
        return available
    }
    const keepThat = (): void => {
        if (!service.hasProfile) {notify("Open a song first, play something, then Keep that."); return}
        if (!captureAvailable()) {notify(TabletBehaviour.captureHint(false)); return}
        service.project.commitMidiCapture()
        notify("Kept - what you just played is now a region. Undo removes it.")
        refresh()
    }
    // Resample: bounce what I hear (selected regions, else cycle range)
    const resample = (): void => {
        if (!service.hasProfile) {return}
        const {project} = service
        const selected = selectedRegions()
        const loop = project.timelineBox.loopArea
        const source = TabletBehaviour.resampleSource(selected.length, loop.enabled.getValue())
        if (source === "selected") {
            notify("Resampling the selected region(s) to audio - choose tap/tail, then Bounce.")
            Bounces.bounceRegions(service, selected).catch(() =>
                notify("Resample could not bounce that selection - try one audio or note region."))
        } else if (source === "cycle") {
            const units = project.rootBoxAdapter.audioUnits.adapters()
                .filter(unit => !unit.isOutput)
            const tracks = units.flatMap(unit => [...unit.tracks.values()])
            notify("Resampling the cycle - what you hear becomes a new audio track.")
            Bounces.bounceRange(service,
                {position: loop.from.getValue(), complete: loop.to.getValue(), rows: UUID.newSet<UUID.Bytes>(uuid => uuid), global: false},
                {tracks, units}).catch(() =>
                notify("Resample could not bounce the cycle - select a region and try again."))
        } else {
            notify("Select a region, or turn Loop on over the part you hear, then Resample bounces it to audio.")
        }
    }
    // Duplicate-and-vary: copy after original, humanise + lift ending
    const duplicateVary = (): void => {
        const regions = selectedRegions().filter(region => region.isNoteRegion())
        if (regions.length === 0) {notify("Tap a note region first, then Duplicate & vary makes a musical variation after it."); return}
        const {project} = service
        let made = 0
        project.editing.modify(() => regions.forEach(region => {
            project.api.duplicateRegion(region).ifSome(copy => {
                made++
                copy.box.label.setValue(`${region.label} (variation)`)
                if (copy.isNoteRegion()) {
                    copy.optCollection.ifSome(collection => {
                        const notes = collection.events.asArray()
                        const varied = TabletBehaviour.varyNotes(notes.map(note => ({
                            position: note.position, pitch: note.pitch,
                            velocity: note.velocity, duration: note.duration})), made + notes.length)
                        notes.forEach((note, index) => {
                            note.box.position.setValue(varied[index].position)
                            note.box.pitch.setValue(varied[index].pitch)
                            note.box.velocity.setValue(varied[index].velocity)
                            note.box.duration.setValue(varied[index].duration)
                        })
                    })
                }
            })
        }))
        notify(made === 0 ? "Could not duplicate that region."
            : `Variation made after the original - timing/velocity varied, ending lifted. Undo removes it.`)
    }
    // Pass 62 Tier 2: step sequencer, undo history, big buttons, follow, presets
    const readJson = <T,>(key: string, fallback: T): T => {
        try {
            const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null")
            return parsed === null ? fallback : parsed as T
        } catch {return fallback}
    }
    const overlayCard = (title: string, onClose?: () => void, kind?: string): {overlay: HTMLElement, card: HTMLElement} => {
        const previous = document.querySelector("[data-tablet-tier2]") as
            (HTMLElement & {tabletOnClose?: () => void}) | null
        previous?.tabletOnClose?.()
        previous?.remove()
        const overlay = document.createElement("div")
        overlay.dataset.tabletTier2 = ""
        if (kind !== undefined) {overlay.dataset.tabletKind = kind}
        ;(overlay as HTMLElement & {tabletOnClose?: () => void}).tabletOnClose = onClose
        overlay.className = "tablet-help-overlay"
        const card = document.createElement("div")
        card.className = "tablet-help-card tablet-tier2-card"
        const heading = document.createElement("h2")
        heading.textContent = title
        const close = document.createElement("button")
        close.textContent = "Done"
        close.className = "tablet-help-close"
        close.onclick = () => {onClose?.(); overlay.remove()}
        card.append(heading, close)
        overlay.append(card)
        overlay.addEventListener("pointerdown", event => {
            if (event.target === overlay) {onClose?.(); overlay.remove()}
        })
        document.body.append(overlay)
        return {overlay, card}
    }
    const cardButton = (label: string, action: Exec): HTMLButtonElement => {
        const button = document.createElement("button")
        button.textContent = label
        button.className = "tablet-tier2-button"
        button.onclick = action
        return button
    }
    // Pass 65: lazy chop - tap slice points by ear while the loop plays
    const showLazyChop = (): void => {
        const region = selectedRegions().find(candidate => candidate.isAudioRegion())
        if (!isDefined(region)) {
            notify("Tap an audio region first, then Lazy chop - play it and tap Chop point in time.")
            return
        }
        const taps: Array<number> = []
        const {overlay, card} = overlayCard("Lazy chop - tap Chop point in time")
        const hint = document.createElement("p")
        hint.textContent = "Press Play, then tap the big button on each slice you hear. " +
            "Make slices puts them on the pads in tap order. Original region untouched."
        const status = document.createElement("p")
        status.textContent = "No chop points yet."
        const tap = cardButton("✂ Chop point", () => {
            const position = service.project.engine.position.getValue()
            if (position <= region.position || position >= region.complete) {
                status.textContent = "That tap was outside the region - play through it and tap inside."
                return
            }
            taps.push(position)
            status.textContent = `${taps.length} chop point${taps.length === 1 ? "" : "s"} - keep tapping, then Make slices.`
        })
        tap.style.cssText = "min-height:6rem;font-size:1.4rem;width:100%"
        const make = cardButton("Make slices on pads", () => {
            if (taps.length === 0) {
                status.textContent = "Tap at least one Chop point inside the region first."
                return
            }
            status.textContent = "Making slices..."
            void makeSampler(Math.min(12, taps.length + 1), taps).then(made => {
                if (made) {overlay.remove()}
                else {status.textContent = "Those points were too close to the edges - tap inside the region and try again. Your points are kept."}
            })
        })
        const clear = cardButton("Clear points", () => {
            taps.length = 0
            status.textContent = "Cleared. Play it again and tap Chop point in time."
        })
        card.append(hint, tap, status, make, clear)
    }
    // Pass 65: audio capture, opt-in only - mic starts only on Start, Discard stops it
    const showAudioCapture = (): void => {
        if (!service.hasProfile) {notify("Open a song first, then Audio capture."); return}
        const bpm = service.project.timelineBox.bpm.getValue()
        const plan = TabletBehaviour.audioCapturePlan(false, bpm, 8)
        const state: {stream?: MediaStream, recorder?: MediaRecorder, chunks: Array<Blob>,
            timer?: number, keep: boolean, starting: boolean, closed: boolean, finishing: boolean} =
            {chunks: [], keep: false, starting: false, closed: false, finishing: false}
        const stopStream = (): void => {
            if (state.timer !== undefined) {window.clearTimeout(state.timer); state.timer = undefined}
            state.stream?.getTracks().forEach(track => track.stop())
            state.stream = undefined
        }
        const discardCapture = (): void => {
            state.closed = true
            state.keep = false
            state.chunks = []
            if (isDefined(state.recorder) && state.recorder.state !== "inactive") {
                state.recorder.onstop = () => stopStream()
                state.recorder.stop()
            } else {stopStream()}
        }
        const {overlay, card} = overlayCard("Audio capture - opt-in", discardCapture)
        const hint = document.createElement("p")
        hint.textContent = `${plan.label}. Nothing is recorded or kept until you tap Keep. ` +
            `Max ${plan.maxSeconds} seconds (8 bars).`
        const status = document.createElement("p")
        status.textContent = "Mic is off."
        const finish = async (): Promise<void> => {
            if (state.finishing) {return}
            state.finishing = true
            stopStream()
            if (!state.keep) {
                status.textContent = state.chunks.length > 0
                    ? "Stopped at 8 bars - mic off. Tap Keep capture to keep it, or Discard."
                    : "Discarded - mic off, nothing kept."
                state.finishing = false
                return
            }
            if (state.chunks.length === 0) {
                status.textContent = "Nothing captured yet - tap Start listening first."
                state.finishing = false
                return
            }
            const blob = new Blob(state.chunks, {type: state.recorder?.mimeType || "audio/webm"})
            const file = new File([blob], "Audio capture.webm", {type: blob.type})
            status.textContent = "Keeping your capture as a new audio track..."
            const resolved = await TimelineDragAndDrop.resolveSamples(service,
                {type: "file", files: [file], entries: []}).catch(() => [])
            if (state.closed) {return}
            if (resolved.length === 0 || !service.hasProfile) {
                status.textContent = "That capture could not be imported - mic is off, nothing kept."
                state.finishing = false
                return
            }
            const {project} = service
            const position = Math.max(0, Math.floor(project.engine.position.getValue() / 3840) * 3840)
            project.editing.modify(() => resolved.forEach(({sample, audioFileBoxFactory}) => {
                const {trackBox} = project.api.createInstrument(InstrumentFactories.Tape,
                    {name: "Audio capture"})
                AudioContentFactory.createNotStretchedRegion({boxGraph: project.boxGraph,
                    targetTrack: trackBox, audioFileBox: audioFileBoxFactory(), sample, position})
            }))
            overlay.remove()
            notify("Audio capture kept on a new track at the nearest bar. Undo removes it.")
        }
        const start = cardButton("● Start listening", () => {
            if (!TabletBehaviour.audioCapturePlan(true, bpm, 8).allowed) {return}
            if (!isDefined(navigator.mediaDevices?.getUserMedia) || typeof MediaRecorder === "undefined") {
                status.textContent = "This browser cannot record audio here - mic stayed off."
                return
            }
            if (!TabletBehaviour.captureMayStart(state.closed, state.starting,
                isDefined(state.recorder) && state.recorder.state !== "inactive")) {
                status.textContent = "Already listening - tap Keep capture or Discard."
                return
            }
            state.starting = true
            navigator.mediaDevices.getUserMedia({audio: true}).then(stream => {
                state.starting = false
                if (state.closed) {stream.getTracks().forEach(track => track.stop()); return}
                state.stream = stream
                state.chunks = []
                state.keep = false
                let recorder: MediaRecorder
                try {recorder = new MediaRecorder(stream)} catch {
                    stopStream()
                    status.textContent = "Recording could not start - mic off, nothing kept."
                    return
                }
                state.recorder = recorder
                recorder.ondataavailable = event => {
                    if (event.data.size > 0) {state.chunks.push(event.data)}
                }
                recorder.onstop = () => {void finish()}
                recorder.onerror = () => {
                    stopStream()
                    status.textContent = "Recording hit a problem - mic off, nothing kept. Try Start listening again."
                }
                recorder.start()
                status.textContent = TabletBehaviour.audioCapturePlan(true, bpm, 8).label
                state.timer = window.setTimeout(() => {
                    if (recorder.state !== "inactive") {recorder.stop()}
                }, plan.maxSeconds * 1000)
            }).catch(() => {
                state.starting = false
                status.textContent = "Mic permission was not given - nothing recorded."
            })
        })
        const keep = cardButton("Keep capture", () => {
            state.keep = true
            if (isDefined(state.recorder) && state.recorder.state !== "inactive") {
                state.recorder.stop()
            } else if (state.chunks.length > 0) {
                void finish()
            } else {
                state.keep = false
                status.textContent = "Tap Start listening first, play or sing, then Keep capture."
            }
        })
        const discard = cardButton("Discard - mic off", () => {
            discardCapture()
            overlay.remove()
        })
        card.append(hint, status, start, keep, discard)
    }
    // Undo history: named steps recorded from Tools taps, tap a step to jump
    // Session-only: named steps must never undo edits in a different song
    const historyState = {entries: [] as ReadonlyArray<TabletBehaviour.HistoryEntry>, pointer: 0}
    lifecycle.own(service.projectProfileService.subscribe(() => {
        historyState.entries = []
        historyState.pointer = 0
    }))
    const saveHistory = (): void => {
        historyState.pointer = Math.min(historyState.entries.length, Math.max(0, historyState.pointer))
    }
    const recordHistory = (label: string): void => {
        const clean = TabletBehaviour.historyLabelForTool(label)
        if (/^(close tools|more tools|fewer tools|history|undo history|help|step sequencer|lazy chop|audio capture|track presets|one-sample pad|undo history.*)$/i.test(clean)) {return}
        historyState.entries = TabletBehaviour.pushHistory(
            historyState.entries.slice(0, historyState.pointer), clean, Date.now())
        historyState.pointer = historyState.entries.length
        saveHistory()
    }
    const showHistory = (): void => {
        const {card} = overlayCard("Undo history - tap a step to jump there")
        if (historyState.entries.length === 0) {
            const hint = document.createElement("p")
            hint.textContent = "No named steps yet - use Tools (Split, Glue, Chop...) and they will be listed here. Undo/Redo buttons still work for everything."
            card.append(hint)
        }
        historyState.entries.forEach((entry, index) => {
            const target = index + 1
            const button = cardButton(`${target === historyState.pointer ? "● " : ""}${index + 1}. ${entry.label}`, () => {
                if (!service.hasProfile) {return}
                const jump = TabletBehaviour.historyJump(historyState.pointer, target)
                let moved = 0
                for (let count = 0; count < jump.undo; count++) {
                    if (service.project.editing.undo()) {moved++}
                }
                for (let count = 0; count < jump.redo; count++) {
                    if (service.project.editing.redo()) {moved++}
                }
                historyState.pointer = jump.undo > 0
                    ? Math.max(0, historyState.pointer - moved)
                    : Math.min(historyState.entries.length, historyState.pointer + moved)
                saveHistory()
                notify(moved === 0 ? "Already there." : `Jumped to "${entry.label}".`)
                showHistory()
            })
            card.append(button)
        })
        const start = cardButton("↩ Back to start (undo all listed)", () => {
            if (!service.hasProfile) {return}
            let moved = 0
            while (moved < historyState.pointer && service.project.editing.undo()) {moved++}
            historyState.pointer = Math.max(0, historyState.pointer - moved)
            saveHistory()
            notify(moved === 0 ? "Nothing listed to undo." : `Undid ${moved} step${moved === 1 ? "" : "s"}.`)
            showHistory()
        })
        card.append(start)
    }
    // Step sequencer: 8 drum rows x 16 steps, p-locks, writes ordinary MIDI
    const stepState = {
        pattern: readJson<Array<Array<TabletBehaviour.StepCell>>>(
            "tablet-step-pattern", TabletBehaviour.defaultStepPattern()),
        mode: "tap" as "tap" | "velocity" | "probability" | "ratchet",
        swing: readJson<number>("tablet-step-swing", 0)
    }
    if (stepState.pattern.length !== TabletBehaviour.StepRows.length
        || stepState.pattern.some(row => !Array.isArray(row) || row.length !== TabletBehaviour.StepCount)) {
        stepState.pattern = TabletBehaviour.defaultStepPattern()
    }
    const saveSteps = (): void => {
        localStorage.setItem("tablet-step-pattern", JSON.stringify(stepState.pattern))
        localStorage.setItem("tablet-step-swing", JSON.stringify(stepState.swing))
    }
    const writeSteps = (): void => {
        if (!service.hasProfile) {notify("Open a song first, then write the step pattern."); return}
        const {project} = service
        const units = project.rootBoxAdapter.audioUnits.adapters().filter(unit => !unit.isOutput)
        const drum = units.find(unit => TabletBehaviour.isDrumLabel(unit.label))
            ?? units.find(unit => [...unit.tracks.values()].some(track => track.type === TrackType.Notes))
        const track = isDefined(drum)
            ? [...drum.tracks.values()].find(candidate => candidate.type === TrackType.Notes)
            : undefined
        if (!isDefined(drum) || !isDefined(track)) {
            notify("Add a drum track first (Library > Drums), then Write steps puts the pattern on it.")
            return
        }
        const notes = TabletBehaviour.stepNotes(stepState.pattern, stepState.swing)
        if (notes.length === 0) {notify("Pattern is empty - tap some steps on first."); return}
        const at = Math.max(0, Math.floor(project.engine.position.getValue() / 3840) * 3840)
        const made = project.editing.modify(() => {
            const region = project.api.createTrackRegion(track.box, at, 3840,
                {name: "Step pattern"}).unwrapOrUndefined()
            if (!isDefined(region)) {return false}
            notes.forEach(note => project.api.createNoteEvent({
                owner: asInstanceOf(region, NoteRegionBox),
                position: note.position, duration: note.duration,
                pitch: note.pitch, velocity: note.velocity}))
            return true
        }).unwrapOrUndefined()
        if (made === true) {recordHistory("Write step pattern")}
        notify(made === true
            ? `Step pattern written on "${drum.label}" at bar ${at / 3840 + 1} - ordinary MIDI notes, Logic sees the same hits. Undo removes it.`
            : "Could not write the pattern there - move the playhead to a free bar and try again.")
    }
    const showSteps = (): void => {
        const {card} = overlayCard("Step sequencer - tap steps, p-locks underneath", undefined, "steps")
        const modes = document.createElement("div")
        modes.className = "tablet-tier2-row"
        ;(["tap", "velocity", "probability", "ratchet"] as const).forEach(mode => {
            const button = cardButton(mode === "tap" ? "Tap on/off"
                : mode === "velocity" ? "Velocity lock"
                : mode === "probability" ? "Chance lock" : "Ratchet lock", () => {
                stepState.mode = mode
                showSteps()
            })
            button.classList.toggle("active", stepState.mode === mode)
            modes.append(button)
        })
        const swing = cardButton(`Swing ${Math.round(stepState.swing * 100)}%`, () => {
            stepState.swing = stepState.swing >= 0.5 ? 0 : stepState.swing + 0.25
            saveSteps()
            showSteps()
        })
        modes.append(swing)
        card.append(modes)
        const grid = document.createElement("div")
        grid.className = "tablet-step-grid"
        TabletBehaviour.StepRows.forEach(([name], row) => {
            const label = document.createElement("span")
            label.textContent = name
            label.className = "tablet-step-row-label"
            grid.append(label)
            stepState.pattern[row].forEach((cell, step) => {
                const button = document.createElement("button")
                button.className = "tablet-step-cell"
                button.classList.toggle("on", cell.on)
                button.classList.toggle("beat", step % 4 === 0)
                button.textContent = TabletBehaviour.stepCellLabel(cell)
                button.title = `${name} step ${step + 1}`
                button.onclick = () => {
                    stepState.pattern = stepState.mode === "tap"
                        ? TabletBehaviour.toggleStep(stepState.pattern, row, step)
                        : TabletBehaviour.cycleStepLock(stepState.pattern, row, step, stepState.mode)
                    saveSteps()
                    showSteps()
                }
                grid.append(button)
            })
        })
        card.append(grid)
        const actions = document.createElement("div")
        actions.className = "tablet-tier2-row"
        actions.append(
            cardButton("▶ Write steps to drum track", () => {writeSteps()}),
            cardButton("Clear pattern", () => {
                stepState.pattern = TabletBehaviour.StepRows.map(() =>
                    Array.from({length: TabletBehaviour.StepCount},
                        () => ({on: false, velocity: 0.85, probability: 1, ratchet: 1})))
                saveSteps()
                showSteps()
            }),
            cardButton("Reset groove", () => {
                stepState.pattern = TabletBehaviour.defaultStepPattern()
                saveSteps()
                showSteps()
            }))
        card.append(actions)
        const hint = document.createElement("p")
        hint.textContent = "Velocity lock cycles soft/medium/loud. Chance lock cycles 100/75/50%. Ratchet cycles 1/2/3 hits. Write steps makes a one-bar MIDI region at the playhead bar."
        card.append(hint)
    }
    // Pass 72: Morph findable from bottom bar - opens Inspector at slider
    const openMorph = (): void => {
        if (!service.hasProfile) {notify("Open a song first, then Morph shapes the selected track."); return}
        morphState.open = true
        const reveal = (): void => {
            const section = document.querySelector<HTMLElement>("[data-morph-perf]")
            section?.scrollIntoView({block: "center", behavior: "smooth"})
            if (section !== null) {
                section.style.outline = "3px solid hsl(42, 70%, 65%)"
                window.setTimeout(() => {section.style.outline = ""}, 1600)
            }
        }
        if (!panelVisible(PanelType.DevicePanel)) {togglePanel(PanelType.DevicePanel)}
        window.setTimeout(reveal, 350)
        notify("Morph: drag Intimate to Big worship. Piano wood is just above it.")
    }
    // Custom big buttons: pinned strip that survives panel changes
    const bigState: {pinned: ReadonlyArray<string>} = {
        pinned: readJson<ReadonlyArray<string>>("tablet-big-buttons",
            TabletBehaviour.BigButtonLayouts["Playing Along"]).filter(id => id !== "capture")
    }
    const bigStrip = document.createElement("div")
    bigStrip.className = "tablet-big-strip"
    const runBigButton = (id: string): void => {
        if (id === "next-section") {jumpMarker(1); return}
        if (id === "prev-section") {jumpMarker(-1); return}
        if (id === "history") {showHistory(); return}
        if (id === "undo") {
            if (service.hasProfile && service.project.editing.undo()) {
                historyState.pointer = Math.max(0, historyState.pointer - 1)
                saveHistory()
                notify("Undone.")
            } else {notify("Nothing to undo.")}
            return
        }
        if (id === "steps") {showSteps(); return}
        if (id === "morph") {openMorph(); return}
        const key = id
        buttons.get(key)?.click()
    }
    const renderBigStrip = (): void => {
        bigStrip.replaceChildren(...bigState.pinned.map(id => {
            const button = document.createElement("button")
            button.textContent = TabletBehaviour.bigButtonLabel(id)
            button.onclick = () => runBigButton(id)
            return button
        }))
        bigStrip.classList.toggle("hidden", bigState.pinned.length === 0 || localStorage.getItem("tablet-big-buttons") === null)
    }
    const showBigButtons = (): void => {
        const {card} = overlayCard("Big buttons - pin up to 6, they stay on screen")
        const layouts = document.createElement("div")
        layouts.className = "tablet-tier2-row"
        Object.keys(TabletBehaviour.BigButtonLayouts).forEach(name => {
            layouts.append(cardButton(name, () => {
                bigState.pinned = TabletBehaviour.BigButtonLayouts[name]
                localStorage.setItem("tablet-big-buttons", JSON.stringify(bigState.pinned))
                renderBigStrip()
                showBigButtons()
            }))
        })
        card.append(layouts)
        TabletBehaviour.BigButtons.forEach(({id, label}) => {
            const pinned = bigState.pinned.includes(id)
            card.append(cardButton(`${pinned ? "●" : "○"} ${label}`, () => {
                bigState.pinned = TabletBehaviour.togglePinnedButton(bigState.pinned, id)
                localStorage.setItem("tablet-big-buttons", JSON.stringify(bigState.pinned))
                renderBigStrip()
                showBigButtons()
            }))
        })
    }
    // Follow-action-lite: loop a section N times, then advance or stop
    const followState = {on: false, repeats: 2, action: "next" as TabletBehaviour.FollowAction,
        section: -1, loops: 0, lastPosition: 0, timer: 0,
        originalPlays: {} as Record<string, number>}
    const followMarkers = () => service.project.timelineBoxAdapter.markerTrack.events.asArray()
        .toSorted((left, right) => left.position - right.position)
    // Pass 71: restore each marker's ORIGINAL plays (user repeats survive)
    const restoreFollowPlays = (): void => {
        if (!service.hasProfile) {return}
        const snapshot = followState.originalPlays
        followState.originalPlays = {}
        service.project.editing.modify(() => followMarkers().forEach(marker =>
            marker.box.plays.setValue(TabletBehaviour.followRestorePlays(
                snapshot, UUID.toString(marker.box.address.uuid)))), false)
        service.project.editing.mark()
    }
    const followSections = (): ReadonlyArray<TabletBehaviour.Section> => {
        if (!service.hasProfile) {return []}
        const markers = service.project.timelineBoxAdapter.markerTrack.events.asArray()
            .toSorted((left, right) => left.position - right.position)
        const end = service.project.timelineBox.durationInPulses.getValue()
        return markers.map((marker, index) => ({label: marker.label, from: marker.position,
            to: markers[index + 1]?.position ?? Math.max(end, marker.position + 3840)}))
    }
    const setFollowLoop = (index: number): void => {
        const sections = followSections()
        const section = sections[index]
        if (!isDefined(section) || !service.hasProfile) {return}
        const loop = service.project.timelineBox.loopArea
        loop.from.setValue(section.from)
        loop.to.setValue(section.to)
        loop.enabled.setValue(true)
        followState.section = index
        followState.loops = 0
        service.project.engine.setPosition(section.from)
        notify(TabletBehaviour.followCountdown(section.label,
            Math.max(1, Math.round((section.to - section.from) / 3840)) * followState.repeats,
            followState.action))
    }
    const followTick = (): void => {
        if (!followState.on || !service.hasProfile) {return}
        const sections = followSections()
        const section = sections[followState.section]
        if (!isDefined(section)) {return}
        const position = service.project.engine.position.getValue()
        const last = sections[sections.length - 1]
        if (followState.action === "stop" && position >= last.to - 120
            && followState.lastPosition < last.to - 120) {
            followState.on = false
            window.clearInterval(followState.timer)
            service.project.engine.stop()
            restoreFollowPlays()
            notify(`Follow: ${last.label} done - stopped. Tap Follow sections to run it again.`)
        } else if (followState.lastPosition > section.to - 480 && position < section.from + 480) {
            followState.loops++
            const decision = TabletBehaviour.followDecision(followState.loops,
                followState.repeats, followState.action,
                followState.section + 1 >= sections.length)
            if (decision === "advance") {setFollowLoop(followState.section + 1)}
            else if (decision === "stop") {
                followState.on = false
                window.clearInterval(followState.timer)
                service.project.engine.stop()
                restoreFollowPlays()
                notify(`Follow: ${section.label} done - stopped. Tap Follow sections to run it again.`)
            } else if (decision === "loop-section") {
                followState.loops = 0
                notify(`Follow: ${section.label} again.`)
            }
        }
        followState.lastPosition = position
    }
    const toggleFollow = (): void => {
        if (followState.on) {
            followState.on = false
            window.clearInterval(followState.timer)
            restoreFollowPlays()
            notify("Follow off - your section repeats are back as they were, you are driving.")
            return
        }
        const sections = followSections()
        if (sections.length === 0) {
            notify("Add section markers first (Tools > Add marker: Intro, Verse, Chorus), then Follow plays them hands-free.")
            return
        }
        followState.on = true
        const at = service.project.engine.position.getValue()
        const index = Math.max(0, sections.findLastIndex(section => section.from <= at))
        // Native engine repeats: marker plays is sample-accurate, no watcher
        // needed for next/repeat. Stop still needs the position watcher.
        const markers = followMarkers()
        followState.originalPlays = Object.fromEntries(markers.map(marker =>
            [UUID.toString(marker.box.address.uuid), marker.box.plays.getValue()]))
        service.project.editing.modify(() => markers.forEach((marker, markerIndex) =>
            marker.box.plays.setValue(followState.action === "repeat" && markerIndex === index
                ? 0 : followState.repeats)))
        followState.section = index
        followState.loops = 0
        notify(followState.action === "repeat"
            ? `Follow: "${sections[index].label}" repeats until you tap Follow sections again.`
            : `Follow: each section plays x${followState.repeats}, then ${followState.action === "stop" ? "stops at the end" : "moves to the next section"} - hands-free.`)
        window.clearInterval(followState.timer)
        if (followState.action === "stop") {
            followState.timer = window.setInterval(followTick, 250)
            lifecycle.own({terminate: () => window.clearInterval(followState.timer)})
        }
    }
    const cycleFollowSetting = (): void => {
        if (followState.repeats < 4) {followState.repeats++}
        else if (followState.action === "next") {followState.action = "repeat"; followState.repeats = 1}
        else if (followState.action === "repeat") {followState.action = "stop"; followState.repeats = 1}
        else {followState.action = "next"; followState.repeats = 1}
        notify(`Follow setting: each section ×${followState.repeats}, then ${followState.action}. Tap Follow sections to start/stop.`)
        if (followState.on) {toggleFollow(); toggleFollow()}
    }
    // Track presets: whole sound (name + level/pan) saved on the tablet
    const presetState = {
        presets: readJson<ReadonlyArray<TabletBehaviour.TrackPreset>>("tablet-track-presets", [])
    }
    const saveTrackPreset = (): void => {
        const unit = selectedUnits().at(0)
        if (!isDefined(unit)) {notify("Select a track first, then Save track preset keeps its whole sound."); return}
        const inputBox = unit.input.pointerHub.incoming().at(0)?.box
        if (isDefined(inputBox)) {
            // Whole sound: instrument + effects + level/pan as a rack preset
            service.presets.saveAsRackPreset(UUID.toString(inputBox.address.uuid), [])
                .then(() => notify("Track sound saved as a rack preset - recall it from Tools > Track presets or Library, in any song."))
                .catch(() => notify("Could not save that track sound - try again."))
            return
        }
        const adapter = service.project.rootBoxAdapter.audioUnits.adapters()
            .find(candidate => candidate.box === unit)
        const label = adapter?.label ?? "My sound"
        const preset = TabletBehaviour.clampTrackPreset({name: label, instrument: label,
            volumeDb: unit.volume.getValue(), pan: unit.panning.getValue() * 2 - 1, macros: {}})
        presetState.presets = TabletBehaviour.upsertTrackPreset(presetState.presets, preset)
        localStorage.setItem("tablet-track-presets", JSON.stringify(presetState.presets))
        notify(`Track preset "${preset.name}" saved - recall it any time from Tools > Track presets.`)
    }
    const showTrackPresets = (): void => {
        const {card} = overlayCard("Track presets - tap a saved sound to load it as a new track")
        const racks = service.hasProfile
            ? service.presets.presets().filter(entry => entry.category === "audio-unit" && entry.source === "user")
            : []
        racks.forEach(entry => {
            card.append(cardButton(`★ ${entry.name} · whole track sound`, () => {
                service.presets.activatePreset(entry)
                    .then(() => notify(`"${entry.name}" loaded as a new track - instrument, effects and level included.`))
                    .catch(() => notify("Could not load that track sound."))
            }))
        })
        if (presetState.presets.length === 0 && racks.length === 0) {
            const hint = document.createElement("p")
            hint.textContent = "None saved yet. Dial in a track you love (Sunday Piano), select it, Tools > Save track preset."
            card.append(hint)
        }
        presetState.presets.forEach(preset => {
            card.append(cardButton(TabletBehaviour.trackPresetLabel(preset), () => {
                const unit = selectedUnits().at(0)
                if (!isDefined(unit)) {notify("Select the track to apply it to first."); return}
                service.project.editing.modify(() => {
                    unit.volume.setValue(preset.volumeDb)
                    unit.panning.setValue((preset.pan + 1) / 2)
                })
                recordHistory(`Track preset ${preset.name}`)
                notify(`"${preset.name}" applied: level ${preset.volumeDb.toFixed(1)} dB, pan ${preset.pan.toFixed(2)}. Undo restores. Instrument itself stays - load ${preset.instrument} from Library if this is a new song.`)
            }))
        })
    }
    const toolsRow: HTMLElement = (
        <div className="tools hidden">
            {toolButton("▦ Select all", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                const regions = project.rootBoxAdapter.audioUnits.adapters()
                    .flatMap(unit => [...unit.tracks.values()]
                        .flatMap(track => track.regions.collection.asArray()))
                project.regionSelection.deselectAll()
                regions.forEach(region => project.regionSelection.select(region))
                notify(regions.length === 0 ? "No regions yet - record or add one first."
                    : `${regions.length} regions selected.`)
            })}
            {toolButton("▭ Marquee select", startMarquee)}
            {toolButton("✂ Split at playhead", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, move the playhead, then Split."); return}
                const at = Math.round(service.project.engine.position.getValue())
                const cut = {count: 0}
                service.project.editing.modify(() => regions.forEach(region =>
                    RegionEditing.cut(region, at, true).ifSome(() => {cut.count++})))
                notify(cut.count === 0 ? "The playhead is not inside the selected region."
                    : `Split ${cut.count} region${cut.count === 1 ? "" : "s"} at the playhead.`)
            })}
            {toolButton("⧉ Glue", () => {
                const regions = selectedRegions().filter(region => region.isNoteRegion())
                if (regions.length < 2) {notify("Select two or more note regions on one track, then Glue."); return}
                const first = regions[0]
                const glued = {done: false}
                service.project.editing.modify(() => {
                    glued.done = first.isNoteRegion() && first.flatten(regions).nonEmpty()
                })
                notify(glued.done ? "Glued into one region." : "Those regions cannot glue - same track, notes only.")
            })}
            {toolButton("⊘ Mute", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, then Mute."); return}
                const unmute = regions.every(region => region.mute)
                service.project.editing.modify(() =>
                    regions.forEach(region => region.box.mute.setValue(!unmute)))
                notify(unmute ? "Region unmuted." : "Region muted - it stays, but stays silent.")
            })}
            {toolButton("⧉ Duplicate", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, then Duplicate."); return}
                service.project.editing.modify(() =>
                    regions.forEach(region => service.project.api.duplicateRegion(region)))
                notify("Duplicated after the original.")
            })}
            {toolButton("⧉ Duplicate & vary", duplicateVary)}
            {toolButton("● Resample - bounce what I hear", resample)}
            {toolButton("✕ Delete", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, then Delete."); return}
                service.project.editing.modify(() => regions.forEach(region => region.box.delete()))
                notify("Deleted. Undo brings it back.")
            })}
            {toolButton("✂ Chop to pads ×8", () => chopToPads(8))}
            {toolButton("✂ Chop to pads ×12", () => chopToPads(12))}
            {toolButton("✂ Lazy chop - tap in time", showLazyChop)}
            {toolButton("● Audio capture (opt-in)", showAudioCapture)}
            {toolButton("♪ Make playable sampler", () => {void makeSampler(1)})}
            {toolButton("↯ Beat breaker stutter", beatBreaker)}
            {toolButton("▦ Step sequencer", showSteps)}
            {toolButton("♪ One-sample pad", () => {void makeSampler(0)})}
            {toolButton("↩ Undo history", showHistory)}
            {toolButton("⬢ Big buttons", showBigButtons)}
            {toolButton("▶ Follow sections", toggleFollow)}
            {toolButton("Follow setting", cycleFollowSetting)}
            {toolButton("Save track preset", saveTrackPreset)}
            {toolButton("Track presets", showTrackPresets)}
            {toolButton("? Help", showHelp)}
            {toolButton("Colour tracks", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                const units = project.rootBoxAdapter.audioUnits.adapters()
                    .filter(unit => !unit.isOutput)
                let coloured = 0
                project.editing.modify(() => units.forEach((unit, index) => {
                    const hue = TrackColours.hueForIndex(index)
                    ;[...unit.tracks.values()].forEach(track =>
                        track.regions.collection.asArray().forEach(region => {
                            region.box.hue.setValue(hue)
                            coloured++
                        }))
                }))
                notify(coloured === 0 ? "No regions to colour yet - track headers already show their colours."
                    : `Coloured ${coloured} regions to match their track headers.`)
            })}
            {toolButton("Group tracks", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                const units = selectedUnits()
                if (units.length === 0) {
                    notify("Select the tracks to group first (tap their headers), then Group tracks.")
                    return
                }
                const created = project.editing.modify(() => {
                    const group = project.grouping.create(units).unwrapOrUndefined()
                    if (isDefined(group)) {
                        project.audioUnitSelection.deselectAll()
                        project.audioUnitSelection.select(group)
                    }
                    return group
                }).unwrapOrUndefined()
                notify(isDefined(created)
                    ? `Grouped into "${groupLabel(created)}" - Group mute/solo/vol now act on all its tracks. Undo ungroups.`
                    : "Those tracks cannot be grouped - the output track cannot join a group.")
            })}
            {toolButton("Ungroup", () => {
                if (!service.hasProfile) {return}
                const group = needGroup()
                if (!isDefined(group)) {return}
                const {project} = service
                const label = groupLabel(group)
                const members = AudioUnitGroups.children(project.rootBox, group)
                project.editing.modify(() => {
                    project.grouping.ungroup(group)
                    project.audioUnitSelection.deselectAll()
                    members.forEach(member => project.audioUnitSelection.select(member))
                })
                notify(`Ungrouped "${label}" - tracks kept, group bus removed. Undo brings it back.`)
            })}
            {toolButton("Group mute", () => groupToggle("mute"))}
            {toolButton("Group solo", () => groupToggle("solo"))}
            {toolButton("Group vol −", () => groupVolume(-1))}
            {toolButton("Group vol +", () => groupVolume(1))}
            {toolButton("Region gain −", () => regionGain(-1))}
            {toolButton("Region gain +", () => regionGain(1))}
            {toolButton("Fade in/out", () => {
                const regions = selectedRegions().filter(region => region.isAudioRegion())
                if (regions.length === 0) {notify("Tap an audio region first, then Fade in/out."); return}
                service.project.editing.modify(() => regions.forEach(region => {
                    if (!region.isAudioRegion()) {return}
                    const fade = region.fading.in > 0 || region.fading.out > 0 ? 0 : 240
                    region.fading.inField.setValue(Math.min(fade, region.duration / 2))
                    region.fading.outField.setValue(Math.min(fade, region.duration / 2))
                }))
                notify("Fades toggled on the selected audio region.")
            })}
            {toolButton("Add marker", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                const at = Math.round(project.engine.position.getValue())
                const names = ["Intro", "Verse", "Pre-Chorus", "Chorus", "Bridge", "Outro"]
                const existing = project.timelineBoxAdapter.markerTrack.events.asArray()
                const label = names.find(name => !existing.some(marker => marker.label === name))
                    ?? `Section ${existing.length + 1}`
                service.timeline.primaryVisibility.markers.setValue(true)
                project.editing.modify(() => MarkerBox.create(project.boxGraph, UUID.generate(), box => {
                    box.track.refer(project.timelineBox.markerTrack.markers)
                    box.position.setValue(at)
                    box.label.setValue(label)
                    box.hue.setValue(TrackColours.hueForMarker(label))
                }))
                notify(`Marker "${label}" added. Tap it in the marker strip to jump there; ` +
                    "long-press it to rename.")
            })}
            {toolButton("◀ Prev marker", () => jumpMarker(-1))}
            {toolButton("Next marker ▶", () => jumpMarker(1))}
            {toolButton("Swap section ▶", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                const markers = project.timelineBoxAdapter.markerTrack.events.asArray()
                    .toSorted((a, b) => a.position - b.position)
                if (markers.length < 2) {notify("Add at least two section markers first (Intro, Verse, Chorus...), then Swap section reorders them."); return}
                const at = project.engine.position.getValue()
                const index = Math.max(0, markers.findLastIndex(marker => marker.position <= at))
                if (index + 1 >= markers.length) {notify("Playhead is in the last section - move it into an earlier section to swap."); return}
                const end = project.timelineBox.durationInPulses.getValue()
                const sections = markers.map((marker, i) => ({label: marker.label, from: marker.position,
                    to: markers[i + 1]?.position ?? Math.max(end, marker.position + 3840)}))
                const swapped = TabletBehaviour.swapSections(sections, index)
                project.editing.modify(() => {
                    allRegions().forEach(region => {
                        const shift = TabletBehaviour.sectionShift(sections, index, region.position)
                        if (shift !== 0) {region.box.position.setValue(region.position + shift)}
                    })
                    markers.forEach((marker, i) => {
                        marker.box.position.setValue(swapped[i].from)
                        marker.box.label.setValue(swapped[i].label)
                    })
                })
                notify(`Arrangement: "${sections[index + 1].label}" now plays before "${sections[index].label}". Undo restores.`)
            })}
            {toolButton("Sends / Buses", () => {
                if (!service.hasProfile) {return}
                service.switchScreen("mixer")
                notify("Mixer sends: each strip sends to " + TabletBehaviour.sendTargets.join(", ") +
                    ". Tap a send knob on a strip to add reverb, delay or parallel punch; bus strips sit on the right.")
            })}
            {toolButton("◀ Prev take (comp)", () => cycleTake(-1))}
            {toolButton("Next take (comp)", () => cycleTake(1))}
            {toolButton("★ Mark best take", () => {
                if (!service.hasProfile) {return}
                const lane = needTakeLane()
                if (!isDefined(lane)) {return}
                const best = lane.group.find(region => !region.mute) ?? lane.anchor
                const starred = best.label.startsWith("★ ")
                service.project.editing.modify(() => lane.group.forEach(region =>
                    region.box.label.setValue(region === best && !starred
                        ? `★ ${region.label}` : region.label.replace(/^★ /, ""))))
                notify(starred ? `Best-take star removed from "${best.label.replace(/^★ /, "")}".`
                    : `"${best.label}" marked ★ best take - the star moves if you mark another.`)
            })}
            {toolButton("Hear all takes", () => {
                if (!service.hasProfile) {return}
                const lane = needTakeLane()
                if (!isDefined(lane)) {return}
                service.project.editing.modify(() => lane.group.forEach(region =>
                    region.box.mute.setValue(false)))
                notify(`Hearing all ${lane.group.length} takes layered - Next take goes back to one at a time.`)
            })}
            {toolButton("Delete other takes", () => {
                if (!service.hasProfile) {return}
                const lane = needTakeLane()
                if (!isDefined(lane)) {return}
                const {project} = service
                const keep = lane.group.find(region => !region.mute)
                    ?? lane.group.find(region => region.label.startsWith("★")) ?? lane.anchor
                const others = lane.group.filter(region => region !== keep)
                project.editing.modify(() => {
                    keep.box.mute.setValue(false)
                    others.forEach(region => region.box.delete())
                })
                project.regionSelection.deselectAll()
                project.regionSelection.select(keep)
                notify(`Kept "${keep.label}", deleted ${others.length} other take${others.length === 1 ? "" : "s"}. Undo restores them.`)
            })}
            {toolButton("◀ Prev region", () => playlistStep(-1))}
            {toolButton("Next region ▶", () => playlistStep(1))}
            {toolButton("Record guard on/off", () => {
                if (!service.hasProfile) {notify("Open a song first, then Record guard."); return}
                const {recording} = service.engine.preferences.settings
                recording.allowTakes = !recording.allowTakes
                notify(recording.allowTakes
                    ? "Record guard on: recording in a cycle keeps every pass as a take."
                    : "Record guard off: a new cycle pass replaces the last one.")
            })}
        </div>
    )
    // Pass 46: Logic-style Tools list - seven main tools with symbols,
    // the rest behind More tools. List drops beside the transport/playhead.
    const moreTools: HTMLButtonElement = <button onclick={() => {
        const expanded = toolsRow.classList.toggle("expanded")
        moreTools.textContent = expanded ? "▴ Fewer tools" : "▾ More tools…"
    }}>▾ More tools…</button>
    toolsRow.append(moreTools)
    const bar: HTMLElement = (
        <nav className="bar" data-tablet-view-bar>
            {make("tracks", "▦ Tracks", () => {
                if (needSong()) {return}
                if (service.layout.screen.getValue() !== "default") {service.switchScreen("default")}
                if (service.isSoftwareKeyboardVisible()) {service.toggleSoftwareKeyboard()}
                document.querySelector("[data-tablet-tuner]")?.remove()
                closePanels()
            })}
            {make("editor", "✎ Edit", () => togglePanel(PanelType.ContentEditor))}
            {make("mixer", "▥ Mix", () => {
                if (needSong()) {return}
                if (service.isSoftwareKeyboardVisible()) {service.toggleSoftwareKeyboard()}
                closePanels()
                service.switchScreen(service.layout.screen.getValue() === "mixer" ? "default" : "mixer")
            })}
            {make("keyboard", "♬ Keyboard", () => {
                const wasOpen = service.isSoftwareKeyboardVisible() && lastKeyboardKey === "keyboard"
                lastKeyboardKey = "keyboard"
                sessionStorage.setItem("tablet-play-mode", "keyboard")
                window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: "keyboard"}))
                if (!wasOpen && !service.isSoftwareKeyboardVisible()) {toggleKeyboard()}
                else if (wasOpen) {toggleKeyboard()}
            })}
            {make("pads", "⊞ Pads", () => {
                const wasOpen = service.isSoftwareKeyboardVisible() && lastKeyboardKey === "pads"
                lastKeyboardKey = "pads"
                sessionStorage.setItem("tablet-play-mode", "pads")
                window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: "pads"}))
                if (!wasOpen && !service.isSoftwareKeyboardVisible()) {toggleKeyboard()}
                else if (wasOpen) {toggleKeyboard()}
            })}
            {make("fretboard", "♯ Fret", () => {
                const wasOpen = service.isSoftwareKeyboardVisible() && lastKeyboardKey === "fretboard"
                lastKeyboardKey = "fretboard"
                sessionStorage.setItem("tablet-play-mode", "fretboard")
                window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: "fretboard"}))
                if (!wasOpen && !service.isSoftwareKeyboardVisible()) {toggleKeyboard()}
                else if (wasOpen) {toggleKeyboard()}
            })}
            {make("chords", "♫ Chords", () => {
                const wasOpen = service.isSoftwareKeyboardVisible() && lastKeyboardKey === "chords"
                lastKeyboardKey = "chords"
                sessionStorage.setItem("tablet-play-mode", "chords")
                window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: "chords"}))
                if (!wasOpen && !service.isSoftwareKeyboardVisible()) {toggleKeyboard()}
                else if (wasOpen) {toggleKeyboard()}
            })}
            {make("sketch", "∿ Sketch", () => {
                const wasOpen = service.isSoftwareKeyboardVisible() && lastKeyboardKey === "sketch"
                lastKeyboardKey = "sketch"
                sessionStorage.setItem("tablet-play-mode", "sketch")
                window.dispatchEvent(new CustomEvent("tablet-play-mode", {detail: "sketch"}))
                if (!wasOpen && !service.isSoftwareKeyboardVisible()) {toggleKeyboard()}
                else if (wasOpen) {toggleKeyboard()}
            })}
            {make("inspector", "◎ Inspector", () => {morphState.open = false; togglePanel(PanelType.DevicePanel)})}
            {make("steps", "▦ Steps", showSteps)}
            {make("morph", "◐ Morph", openMorph)}
            {make("tuner", "▲ Tuner", () => {
                morphState.open = false
                const openStrip = document.querySelector("[data-tablet-tuner]")
                if (openStrip !== null) {openStrip.remove(); refresh(); return}
                if (!service.hasProfile) {return}
                const {project} = service
                const selected = project.audioUnitSelection.selected().at(0)
                const unit = isDefined(selected) ? selected
                    : project.rootBoxAdapter.audioUnits.adapters().find(adapter => !adapter.isOutput)?.box
                if (!isDefined(unit)) {
                    RuntimeNotifier.notify({message: "Add or select a track first, then tap Tuner.", icon: "Info"})
                    return
                }
                const hasTuner = [...unit.audioEffects.pointerHub.incoming()]
                    .some(pointer => pointer.box.name === "TunerDeviceBox")
                if (!hasTuner) {
                    project.editing.modify(() =>
                        project.api.insertEffect(unit.audioEffects, EffectFactories.AudioNamed.Tuner, 0))
                }
                project.audioUnitSelection.deselectAll()
                project.audioUnitSelection.select(unit)
                // Pass 46: tuner slides up/down over the tracks, not in Inspector
                const tunerButton = buttons.get("tuner")
                tunerButton?.classList.add("active")
                if (tunerButton !== undefined) {tunerButton.textContent = "▼ Tuner"}
                const tunerBox = [...unit.audioEffects.pointerHub.incoming()]
                    .find(pointer => pointer.box.name === "TunerDeviceBox")?.box
                if (!isDefined(tunerBox)) {return}
                const strip = document.createElement("div")
                strip.dataset.tabletTuner = ""
                strip.className = "tablet-tuner-card"
                strip.setAttribute("role", "dialog")
                strip.setAttribute("aria-label", "Tuner")
                const head = document.createElement("div")
                head.className = "tablet-tuner-head"
                const title = document.createElement("strong")
                title.textContent = "Tuner"
                const subtitle = document.createElement("span")
                subtitle.textContent = "Play one note"
                const close = document.createElement("button")
                close.textContent = "✕ Close"
                close.className = "tablet-tuner-close"
                close.onclick = () => {
                    strip.remove()
                    refresh()
                }
                head.append(title, subtitle, close)
                let tunerDrag: {x: number, y: number, left: number, top: number} | undefined
                head.onpointerdown = event => {
                    if (event.target instanceof Element && event.target.closest("button") !== null) {return}
                    const bounds = strip.getBoundingClientRect()
                    strip.style.transform = "none"
                    strip.style.left = `${bounds.left}px`
                    strip.style.top = `${bounds.top}px`
                    strip.style.bottom = "auto"
                    tunerDrag = {x: event.clientX, y: event.clientY, left: bounds.left, top: bounds.top}
                    head.setPointerCapture(event.pointerId)
                }
                head.onpointermove = event => {
                    if (tunerDrag === undefined) {return}
                    strip.style.left = `${Math.min(Math.max(8, tunerDrag.left + event.clientX - tunerDrag.x),
                        Math.max(8, window.innerWidth - strip.offsetWidth - 8))}px`
                    strip.style.top = `${Math.min(Math.max(8, tunerDrag.top + event.clientY - tunerDrag.y),
                        Math.max(8, window.innerHeight - strip.offsetHeight - 8))}px`
                }
                head.onpointerup = () => {tunerDrag = undefined}
                head.onpointercancel = () => {tunerDrag = undefined}
                const tunerEditor = TunerDeviceEditor({
                    lifecycle, service,
                    adapter: project.boxAdapters.adapterFor(tunerBox, TunerDeviceBoxAdapter),
                    deviceHost: project.boxAdapters.adapterFor(unit, Devices.isHost)
                })
                tunerEditor.classList.add("tablet-tuner-editor")
                strip.append(head, tunerEditor)
                document.body.append(strip)
            })}
            {make("capture", TabletBehaviour.captureLabel(false), keepThat)}
            {make("library", "▤ Library", () => {if (!needSong()) {CreateTrack.instrument(service)}})}
        </nav>
    )
    const playBar = document.createElement("div")
    playBar.className = "tablet-subbar play-subbar hidden"
    playBar.setAttribute("role", "group")
    playBar.setAttribute("aria-label", "Play options: Keyboard, Pads, Fret, Chords, Sketch, Steps")
    TabletBehaviour.PlayModes.forEach(key => {const button = buttons.get(key); if (button !== undefined) {playBar.append(button)}})
    const soundBar = document.createElement("div")
    soundBar.className = "tablet-subbar sound-subbar hidden"
    TabletBehaviour.SoundTools.forEach(key => {const button = buttons.get(key); if (button !== undefined) {soundBar.append(button)}})
    const tracksButton = buttons.get("tracks")
    if (tracksButton !== undefined) {tracksButton.textContent = "▦ Tracks"}
    const hideSubBars = (): void => {
        playBarState.open = false
        playBar.classList.add("hidden"); soundBar.classList.add("hidden")
        playPrimary.setAttribute("aria-expanded", "false")
        soundPrimary.setAttribute("aria-expanded", "false")
    }
    const playPrimary = make("play", "▶ Play", () => {
        const opening = playBar.classList.contains("hidden")
        hideSubBars()
        if (opening) {
            playBarState.open = true
            playBar.classList.remove("hidden")
            playPrimary.setAttribute("aria-expanded", "true")
        }
        refresh()
    })
    playPrimary.setAttribute("aria-haspopup", "true")
    playPrimary.setAttribute("aria-expanded", "false")
    playPrimary.title = "Show Keyboard, Pads, Fret, Chords, Sketch and Steps" 
    const soundPrimary = make("sound", "♪ Sound", () => {
        const opening = !panelVisible(PanelType.DevicePanel) || soundBar.classList.contains("hidden")
        const wasVisible = panelVisible(PanelType.DevicePanel)
        hideSubBars()
        if (opening) {
            soundBar.classList.remove("hidden")
            soundPrimary.setAttribute("aria-expanded", "true")
            if (!wasVisible) {buttons.get("inspector")?.click()}
        } else {closePanels()}
    })
    const editorButton = buttons.get("editor")
    if (editorButton !== undefined) {bar.insertBefore(playPrimary, editorButton)}
    const libraryButton = buttons.get("library")
    if (libraryButton !== undefined) {bar.insertBefore(soundPrimary, libraryButton)}
    const captureButton = buttons.get("capture")
    if (captureButton !== undefined) {bar.append(captureButton)}
    ;["tracks", "editor", "mixer", "library"].forEach(key =>
        buttons.get(key)?.addEventListener("click", hideSubBars))
    refresh()
    const captureTimer = window.setInterval(() => {
        captureState.available = captureAvailable()
        const button = buttons.get("capture")
        if (button !== undefined) {
            button.textContent = TabletBehaviour.captureLabel(captureState.available)
            button.title = TabletBehaviour.captureHint(captureState.available)
        }
        refresh()
    }, 900)
    lifecycle.own({terminate: () => window.clearInterval(captureTimer)})
    const toolsButton: HTMLButtonElement = <button className="tools-top" aria-expanded="false"
        onclick={() => setToolsOpen(toolsRow.classList.contains("hidden"))}>✂ Tools</button>
    const setToolsOpen = (open: boolean): void => {
        toolsRow.classList.toggle("hidden", !open)
        toolsButton.setAttribute("aria-expanded", String(open))
        toolsButton.classList.toggle("active", open)
    }
    const toolsClose: HTMLButtonElement = <button className="tools-close" title="Close tools"
        onclick={() => setToolsOpen(false)}>✕ Close tools</button>
    toolsRow.prepend(toolsClose)
    toolsRow.addEventListener("click", event => {
        const target = event.target as HTMLElement
        if (target.tagName === "BUTTON") {
            recordHistory(target.textContent ?? "")
            if (TabletBehaviour.toolsListAction(target.textContent ?? "") === "close") {
                setToolsOpen(false)
            }
        }
    })
    const closeToolsOutside = (event: PointerEvent): void => {
        const target = event.target as Node
        if (!toolsRow.classList.contains("hidden")
            && !toolsRow.contains(target) && !toolsButton.contains(target)) {
            setToolsOpen(false)
        }
    }
    document.addEventListener("pointerdown", closeToolsOutside)
    lifecycle.own({terminate: () => document.removeEventListener("pointerdown", closeToolsOutside)})
    const onHelp = (): void => showHelp()
    window.addEventListener("tablet-help", onHelp)
    lifecycle.own({terminate: () => window.removeEventListener("tablet-help", onHelp)})
    renderBigStrip()
    return (
        <div className={className}>
            {toolsButton}
            {toolsRow}
            {bigStrip}
            {playBar}
            {soundBar}
            {bar}
        </div>
    )
}
