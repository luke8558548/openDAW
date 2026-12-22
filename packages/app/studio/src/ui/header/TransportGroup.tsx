import css from "./TransportGroup.sass?inline"
import {Icon} from "@/ui/components/Icon.tsx"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService"
import {Button} from "@/ui/components/Button.tsx"
import {DefaultObservableValue, isDefined, isInstanceOf, Lifecycle, Option, Optional, Terminator} from "@opendaw/lib-std"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Checkbox} from "@/ui/components/Checkbox"
import {Surface} from "@/ui/surface/Surface"
import {CountIn} from "@/ui/header/CountIn"
import {Html} from "@opendaw/lib-dom"
import {Capture, ContextMenu, MenuItem, Project, ProjectProfile} from "@opendaw/studio-core"
import {AudioUnitBoxAdapter} from "@opendaw/studio-adapters"
import {CaptureMidiBox} from "@opendaw/studio-boxes"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {ShortcutTooltip} from "@/ui/shortcuts/ShortcutTooltip"

const className = Html.adoptStyleSheet(css, "TransportGroup")

// Tablet DAW fork: one-tap record readiness on touch, plain state, visible click/count-in
const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TransportGroup = ({lifecycle, service}: Construct) => {
    const {engine, projectProfileService} = service
    const {preferences: {settings}} = engine
    const {playback} = settings
    const loop = new DefaultObservableValue(false)
    const recordState: HTMLElement = <span className="record-state"/>
    const clickButton: HTMLButtonElement = (
        <button className="record-toggle" onclick={() => {
            engine.preferences.settings.metronome.enabled = !engine.preferences.settings.metronome.enabled
            refreshRecordState()
        }}>Click</button>)
    const loopButton: HTMLButtonElement = (
        <button className="record-toggle loop-toggle" onclick={() => {
            loop.setValue(!loop.getValue())
            refreshRecordState()
        }}>Loop</button>)
    const countInButton: HTMLButtonElement = (
        <button className="record-toggle" onclick={() => {
            engine.preferences.settings.recording.countInBars = engine.preferences.settings.recording.countInBars >= 2 ? 1 : 2
            refreshRecordState()
        }}>Count-in</button>)
    const targetCapture = (project: Project): Optional<Capture> => {
        const captures = project.captureDevices.allCaptures()
        const focusedUuid = project.trackFocus.track
            .mapOr(track => track.optAudioUnit.mapOr(unit => unit.address.uuid, null), null)
        return captures.find(capture => focusedUuid !== null && capture.uuid.join() === focusedUuid.join())
            ?? captures.find(capture => capture.armed.getValue())
            ?? captures.find(capture => isInstanceOf(capture.captureBox, CaptureMidiBox))
            ?? captures[0]
    }
    const autoArm = (project: Project): boolean => {
        const target = targetCapture(project)
        if (!isDefined(target)) {return false}
        project.captureDevices.allCaptures()
            .forEach(capture => capture.armed.setValue(capture === target))
        return true
    }
    const refreshRecordState = (): void => {
        if (!coarsePointer) {return}
        clickButton.classList.toggle("active", engine.preferences.settings.metronome.enabled)
        loopButton.classList.toggle("active", loop.getValue())
        loopButton.textContent = loop.getValue() ? "Loop On" : "Loop"
        clickButton.textContent = engine.preferences.settings.metronome.enabled ? "Click On" : "Click Off"
        countInButton.textContent = `Count-in ${engine.preferences.settings.recording.countInBars}`
        const recordLabel = recordButton.querySelector(".record-label")
        if (isDefined(recordLabel)) {
            recordLabel.textContent = engine.isRecording.getValue() || engine.isCountingIn.getValue() ? "Stop" : "Record"
        }
        projectProfileService.getValue().match({
            none: () => {recordState.textContent = ""},
            some: ({project}) => {
                const target = targetCapture(project)
                if (!isDefined(target)) {
                    recordState.textContent = "Add a track to record"
                    return
                }
                const label = project.boxAdapters.adapterFor(target.audioUnitBox, AudioUnitBoxAdapter).label
                const name = label.length > 0 ? label : "Track"
                recordState.textContent = engine.isCountingIn.getValue()
                    ? `Counting in… get ready, ${name}`
                    : engine.isRecording.getValue()
                        ? `● Recording ${name} — tap Stop to finish`
                        : `Ready: ${name} · ${engine.preferences.settings.recording.countInBars} bar count-in · Click ${engine.preferences.settings.metronome.enabled ? "on" : "off"}`
            }
        })
    }
    const recordButton: HTMLElement = (
        <Button lifecycle={lifecycle} className="record-button"
                appearance={{
                    color: Colors.shadow,
                    activeColor: Colors.red,
                    tooltip: ShortcutTooltip.create("Start Recording", GlobalShortcuts["start-recording"].shortcut)
                }}
                onClick={event => {
                    service.runIfProject(project => {
                        if (project.isRecording()) {
                            project.stopRecording()
                        } else if (!coarsePointer || autoArm(project)) {
                            project.startRecording(!event.shiftKey)
                            document.querySelector<HTMLElement>("[data-scope=\"regions\"]")?.focus()
                        }
                        refreshRecordState()
                    })
                }}><Icon symbol={IconSymbol.Record}/>{coarsePointer && <span className="record-label">Record</span>}</Button>)
    const playButton: HTMLElement = (
        <Button lifecycle={lifecycle} className="play-button"
                appearance={{
                    color: Colors.shadow,
                    activeColor: Colors.green,
                    tooltip: ShortcutTooltip.create("Play", GlobalShortcuts["toggle-playback"].shortcut)
                }}
                onClick={() => {
                    if (engine.isPlaying.getValue()) {
                        engine.stop()
                    } else {
                        engine.play()
                    }
                }}><Icon symbol={IconSymbol.Play}/><span className="play-label">Play</span></Button>
    )
    const loopLifecycle = lifecycle.own(new Terminator())
    const countInLifecycle = lifecycle.own(new Terminator())
    const recordRuntime = lifecycle.own(new Terminator())
    const recordingObserver = () => {
        recordButton.classList.toggle("active",
            engine.isCountingIn.getValue() || engine.isRecording.getValue())
        refreshRecordState()
    }
    const stopButton: HTMLElement = (
        <Button lifecycle={lifecycle} className="stop-button"
                onClick={() => {engine.stop(true)}}
                appearance={{
                    color: Colors.shadow,
                    activeColor: Colors.bright,
                    tooltip: ShortcutTooltip.create("Stop", GlobalShortcuts["stop-playback"].shortcut)
                }}>
            <Icon symbol={IconSymbol.Stop}/>
        </Button>
    )
    lifecycle.ownAll(
        engine.transportLocked.catchupAndSubscribe(owner => [recordButton, playButton, stopButton]
            .forEach(button => button.classList.toggle("locked", owner.getValue()))),
        engine.isPlaying.subscribe(owner => {
            playButton.classList.toggle("active", owner.getValue())
            const label = playButton.querySelector(".play-label")
            if (label) {label.textContent = owner.getValue() ? "Pause" : "Play"}
        }),
        engine.isCountingIn.subscribe(recordingObserver),
        engine.isRecording.subscribe(recordingObserver),
        loop.subscribe(refreshRecordState),
        engine.preferences.subscribe(refreshRecordState, "metronome", "enabled"),
        engine.preferences.subscribe(refreshRecordState, "recording", "countInBars"),
        engine.isCountingIn.subscribe(owner => {
            if (owner.getValue()) {
                Surface.get(recordButton).body.appendChild(CountIn({lifecycle: countInLifecycle, engine}))
            } else {
                countInLifecycle.terminate()
            }
        }),
        ContextMenu.subscribe(playButton, collector => collector
            .addItems(
                MenuItem.default({
                    label: "Start playback from last start position",
                    checked: playback.timestampEnabled
                }).setTriggerProcedure(() => playback.timestampEnabled = !playback.timestampEnabled),
                MenuItem.default({
                    label: "Pause playback on loop end if loop is disabled",
                    checked: playback.pauseOnLoopDisabled
                }).setTriggerProcedure(() => playback.pauseOnLoopDisabled = !playback.pauseOnLoopDisabled)
            )),
        projectProfileService.catchupAndSubscribe((optProfile: Option<ProjectProfile>) => {
            recordRuntime.terminate()
            optProfile.ifSome(({project}) => {
                const armedRuntime = recordRuntime.own(new Terminator())
                const rebuildArmed = (): void => {
                    armedRuntime.terminate()
                    project.captureDevices.allCaptures()
                        .forEach(capture => armedRuntime.own(capture.armed.subscribe(refreshRecordState)))
                    refreshRecordState()
                }
                recordRuntime.ownAll(
                    project.trackFocus.track.subscribe(refreshRecordState),
                    project.captureDevices.subscribeChanges(rebuildArmed)
                )
                rebuildArmed()
            })
            refreshRecordState()
        }),
        projectProfileService.catchupAndSubscribe((optProfile: Option<ProjectProfile>) => {
            loopLifecycle.terminate()
            optProfile.match({
                none: () => loop.setValue(false),
                some: ({project}) => {
                    const {editing, timelineBox: {loopArea: {enabled}}} = project
                    loop.setValue(enabled.getValue())
                    loopLifecycle.ownAll(
                        loop.subscribe(owner => {
                            editing.modify(() => enabled.setValue(owner.getValue()))
                        }),
                        enabled.subscribe(owner => loop.setValue(owner.getValue()))
                    )
                }
            })
        })
    )
    refreshRecordState()
    return (
        <div className={className} data-transport>
            {recordButton}
            {playButton}
            {stopButton}
            <Checkbox lifecycle={lifecycle}
                      model={loop}
                      appearance={{
                          color: Colors.shadow,
                          activeColor: Colors.white,
                          tooltip: ShortcutTooltip.create("Loop", GlobalShortcuts["toggle-loop"].shortcut)
                      }}>
                <Icon symbol={IconSymbol.Loop}/>
            </Checkbox>
            {coarsePointer && loopButton}
            {coarsePointer && clickButton}
            {coarsePointer && countInButton}
            {coarsePointer && recordState}
        </div>
    )
}
