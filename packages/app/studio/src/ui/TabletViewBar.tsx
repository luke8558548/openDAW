import css from "./TabletViewBar.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Exec, isDefined, Lifecycle, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {EffectFactories} from "@opendaw/studio-core"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {PanelType} from "@/ui/workspace/PanelType.ts"
import {CreateTrack} from "@/ui/browse/CreateTrackButtons"
import {RegionEditing} from "@opendaw/studio-adapters"
import {MarkerBox} from "@opendaw/studio-boxes"
import {TrackColours} from "@/ui/timeline/TrackColours"

const className = Html.adoptStyleSheet(css, "TabletViewBar")
const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TabletViewBar = ({lifecycle, service}: Construct): HTMLElement => {
    if (!coarsePointer) {return <div className="hidden"/>}
    const buttons = new Map<string, HTMLButtonElement>()
    let lastKeyboardKey = "keyboard"
    const panelVisible = (type: PanelType): boolean =>
        service.hasProfile && service.layout.screen.getValue() === "default"
        && service.panelLayout.getByType(type).isVisible
    const refresh = () => {
        const screen = service.layout.screen.getValue()
        const keyboardVisible = service.isSoftwareKeyboardVisible()
        buttons.forEach((button, key) => {
            const isActive = (key === "tracks" && screen === "default" && !panelVisible(PanelType.ContentEditor)
                    && !panelVisible(PanelType.DevicePanel))
                || (key === "editor" && panelVisible(PanelType.ContentEditor))
                || (key === "inspector" && panelVisible(PanelType.DevicePanel))
                || (key === "mixer" && screen === "mixer")
                || (key === lastKeyboardKey && (key === "keyboard" || key === "pads") && keyboardVisible)
            button.classList.toggle("active", isActive)
            button.setAttribute("aria-pressed", String(isActive))
        })
    }
    lifecycle.own(service.layout.screen.subscribe(refresh))
    const make = (key: string, label: string, action: Exec): HTMLButtonElement => {
        const button: HTMLButtonElement = <button onclick={() => {
            action()
            setTimeout(refresh, 60)
            setTimeout(refresh, 220)
        }}>{label}</button>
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
        if (!service.hasProfile) {return}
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
        if (!service.hasProfile) {return}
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
    const toolsRow: HTMLElement = (
        <div className="tools hidden">
            {toolButton("Select all regions", () => {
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
            {toolButton("Glue regions", () => {
                const regions = selectedRegions().filter(region => region.isNoteRegion())
                if (regions.length < 2) {notify("Select two or more note regions on one track, then Glue."); return}
                const first = regions[0]
                const glued = {done: false}
                service.project.editing.modify(() => {
                    glued.done = first.isNoteRegion() && first.flatten(regions).nonEmpty()
                })
                notify(glued.done ? "Glued into one region." : "Those regions cannot glue - same track, notes only.")
            })}
            {toolButton("Mute region", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, then Mute."); return}
                const unmute = regions.every(region => region.mute)
                service.project.editing.modify(() =>
                    regions.forEach(region => region.box.mute.setValue(!unmute)))
                notify(unmute ? "Region unmuted." : "Region muted - it stays, but stays silent.")
            })}
            {toolButton("Duplicate region", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, then Duplicate."); return}
                service.project.editing.modify(() =>
                    regions.forEach(region => service.project.api.duplicateRegion(region)))
                notify("Duplicated after the original.")
            })}
            {toolButton("Delete region", () => {
                const regions = selectedRegions()
                if (regions.length === 0) {notify("Tap a region first, then Delete."); return}
                service.project.editing.modify(() => regions.forEach(region => region.box.delete()))
                notify("Deleted. Undo brings it back.")
            })}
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
            {toolButton("● Capture what I just played", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                let available = false
                project.subscribeMidiCaptureAvailable(value => {available = value}).terminate()
                if (!available) {
                    notify("Nothing captured yet - play some notes on the keyboard or pads first, " +
                        "then Capture turns them into a region. No need to press Record.")
                    return
                }
                project.commitMidiCapture()
                notify("Captured - what you just played is now a region on the track.")
            })}
            {toolButton("Next take (comp)", () => {
                if (!service.hasProfile) {return}
                const {project} = service
                const all = project.rootBoxAdapter.audioUnits.adapters()
                    .flatMap(unit => [...unit.tracks.values()]
                        .flatMap(track => track.regions.collection.asArray()))
                const takes = all.filter(region => /^Take \d+/.test(region.label))
                if (takes.length < 2) {
                    notify("Record in a cycle with Takes on first - then Next take auditions each pass.")
                    return
                }
                const selected = selectedRegions().find(region => takes.includes(region))
                const anchor = selected ?? takes.find(region => !region.mute) ?? takes[0]
                const overlapping = takes.filter(region =>
                    region.position < anchor.complete && region.complete > anchor.position)
                const group = overlapping.length > 1 ? overlapping : takes
                const current = group.findIndex(region => !region.mute)
                const next = group[(current + 1) % group.length]
                project.editing.modify(() => group.forEach(region =>
                    region.box.mute.setValue(region !== next)))
                project.regionSelection.deselectAll()
                project.regionSelection.select(next)
                notify(`Comp: hearing "${next.label}" - tap Next take to audition the next pass. ` +
                    "The others stay muted, nothing is deleted.")
            })}
            {toolButton("Record guard", () => {
                if (!service.hasProfile) {return}
                const {recording} = service.engine.preferences.settings
                recording.allowTakes = true
                notify("Record guard on: recording in a cycle keeps every pass as a take, " +
                    "so a stray tap never wipes the part you had. Undo also restores.")
            })}
        </div>
    )
    const bar: HTMLElement = (
        <nav className="bar" data-tablet-view-bar>
            {make("tracks", "Tracks", () => {
                if (!service.hasProfile) {return}
                if (service.layout.screen.getValue() !== "default") {service.switchScreen("default")}
                if (service.isSoftwareKeyboardVisible()) {service.toggleSoftwareKeyboard()}
                closePanels()
            })}
            {make("editor", "Editor", () => togglePanel(PanelType.ContentEditor))}
            {make("mixer", "Mixer", () => {
                if (!service.hasProfile) {return}
                if (service.isSoftwareKeyboardVisible()) {service.toggleSoftwareKeyboard()}
                closePanels()
                service.switchScreen(service.layout.screen.getValue() === "mixer" ? "default" : "mixer")
            })}
            {make("keyboard", "Keyboard", () => {
                lastKeyboardKey = "keyboard"
                toggleKeyboard()
            })}
            {make("pads", "Pads", () => {
                lastKeyboardKey = "pads"
                toggleKeyboard()
            })}
            {make("inspector", "Inspector", () => togglePanel(PanelType.DevicePanel))}
            {make("takes", "Takes", () => {
                if (!service.hasProfile) {return}
                const {recording} = service.engine.preferences.settings
                recording.allowTakes = !recording.allowTakes
                RuntimeNotifier.notify({
                    message: recording.allowTakes
                        ? "Takes on: record in a cycle and each pass is kept as its own take to choose from."
                        : "Takes off: one continuous recording, even in a cycle.",
                    icon: "Info"
                })
            })}
            {make("tuner", "Tuner", () => {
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
                togglePanel(PanelType.DevicePanel)
                RuntimeNotifier.notify({
                    message: "Tuner is on the selected track in the Inspector. Play one note at a time.",
                    icon: "Info"
                })
            })}
            {make("tools", "Tools", () => toolsRow.classList.toggle("hidden"))}
            {make("library", "Library", () => {if (service.hasProfile) {CreateTrack.instrument(service)}})}
        </nav>
    )
    refresh()
    return (
        <div className={className}>
            {toolsRow}
            {bar}
        </div>
    )
}
