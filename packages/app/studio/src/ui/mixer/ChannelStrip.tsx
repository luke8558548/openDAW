import css from "./ChannelStrip.sass?inline"
import {EmptyExec, Lifecycle, MutableObservableValue, Terminable, UUID} from "@opendaw/lib-std"
import {AudioUnitBoxAdapter, AudioUnitGroups, ColorCodes} from "@opendaw/studio-adapters"
import {AudioUnitType, Colors, IconSymbol} from "@opendaw/studio-enums"
import {createElement, DomElement, Frag, Inject} from "@opendaw/lib-jsx"
import {VolumeSlider} from "@/ui/components/VolumeSlider.tsx"
import {TabletBehaviour} from "@/ui/TabletBehaviour"
import {PeakMeter} from "@/ui/components/PeakMeter.tsx"
import {Checkbox} from "@/ui/components/Checkbox.tsx"
import {Icon, IconCartridge} from "@/ui/components/Icon.tsx"
import {Knob} from "@/ui/components/Knob.tsx"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging.tsx"
import {SnapCenter} from "@/ui/configs"
import {StudioService} from "@/service/StudioService"
import {AutoEqAction} from "@/ui/mixer/AutoEqAction.tsx"
import {ChannelStripView, ContextMenu, EffectFactories, MenuItem} from "@opendaw/studio-core"
import {AuxSendGroup} from "@/ui/mixer/AuxSendGroup.tsx"
import {DblClckTextInput} from "@/ui/wrapper/DblClckTextInput.tsx"
import {ChannelOutputSelector} from "@/ui/mixer/ChannelOutputSelector.tsx"
import {EditWrapper} from "@/ui/wrapper/EditWrapper.ts"
import {ExclusiveSolo} from "@/ui/wrapper/ExclusiveSolo"
import {gainToDb} from "@opendaw/lib-dsp"
import {DebugMenus} from "@/ui/menu/debug.ts"
import {AutomationControl} from "../components/AutomationControl"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {Events, Html} from "@opendaw/lib-dom"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {AudioOutputSelector} from "./AudioOutputSelector"
import {MixerDeviceList} from "./MixerDeviceList"
import {DeviceNavigation} from "./DeviceNavigation"
import {PanelType} from "@/ui/workspace/PanelType"
import {MiniPeakMeter} from "./MiniPeakMeter"
import {RevampDeviceBox} from "@opendaw/studio-boxes"
import {MixSoundBehaviour} from "@/ui/mixer/MixSoundBehaviour"

const className = Html.adoptStyleSheet(css, "ChannelStrip")

const CompactVolumeHeight = 96

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: AudioUnitBoxAdapter
    compact: boolean
    mastering?: MutableObservableValue<boolean>
}

export const ChannelStrip = ({lifecycle, service, adapter, compact, mastering}: Construct) => {
    const {mute, panning, solo, volume} = adapter.namedParameter
    const {project} = service
    const {editing, mixer, rootBoxAdapter, liveStreamReceiver, midiLearning, userEditingManager: {viewStates}} = project
    const groupCollapsed = viewStates.groupCollapsed(adapter.box)
    const isGroup = AudioUnitGroups.isGroup(adapter.box)
    const isBus = adapter.type === AudioUnitType.Bus
    const isAux = adapter.type === AudioUnitType.Aux
    const isOutput = adapter.type === AudioUnitType.Output
    const inputLabel = lifecycle.own(Inject.value("No Input"))
    const inputElement: HTMLElement = <h5 className="input">{inputLabel}</h5>
    const peaks = new Float32Array(2)
    const volumeLabel: HTMLDivElement = <div className="value-display"/>
    const maxPeakLabel: HTMLDivElement = <div className="value-display peak valid">-∞</div>
    const updateVolumeLabel = () => volumeLabel.textContent = volume.stringMapping.x(volume.getControlledValue()).value
    updateVolumeLabel()
    let permanentPeak = Number.NEGATIVE_INFINITY
    lifecycle.own(liveStreamReceiver.subscribeFloats(adapter.address, array => {
        peaks[0] = gainToDb(array[0])
        peaks[1] = gainToDb(array[1])
        const maxPeak = Math.max(...peaks)
        if (permanentPeak <= maxPeak) {
            permanentPeak = maxPeak
            maxPeakLabel.textContent = Number.isFinite(permanentPeak) && permanentPeak > -96 ? permanentPeak.toFixed(1) : "-∞"
            maxPeakLabel.classList.toggle("valid", maxPeak <= 0.0)
            maxPeakLabel.classList.toggle("clipping", maxPeak > 0.0)
        }
    }))
    const tracks = adapter.tracks
    const volumeControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={volume}>
            <VolumeSlider lifecycle={lifecycle} editing={editing} parameter={volume}/>
        </AutomationControl>
    )
    const panningControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={panning}>
            <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={panning}
                                       options={SnapCenter}>
                <Knob lifecycle={lifecycle} color={Colors.cream} value={panning} anchor={0.5}/>
            </RelativeUnitValueDragging>
        </AutomationControl>
    )
    const muteModel = EditWrapper.forAutomatableParameter(editing, mute)
    const exclusiveSolo = ExclusiveSolo.create(editing, adapter, () => rootBoxAdapter.audioUnits.adapters())
    const muteControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={mute}>
            <Checkbox lifecycle={lifecycle}
                      model={muteModel}
                      className="mute"
                      onInit={element => {element.title = "Mute"; element.setAttribute("aria-label", "Mute")}}
                      appearance={{color: Colors.shadow, activeColor: Colors.orange, framed: true}}>
                <Icon symbol={IconSymbol.Mute}/>
            </Checkbox>
        </AutomationControl>
    )
    const soloControl = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={solo}>
            <Checkbox lifecycle={lifecycle}
                      model={exclusiveSolo.model}
                      className="solo"
                      onInit={element => {
                          exclusiveSolo.onInit(element)
                          element.title = "Solo"
                          element.setAttribute("aria-label", "Solo")
                      }}
                      appearance={{color: Colors.shadow, activeColor: Colors.yellow, framed: true}}>
                <Icon symbol={IconSymbol.Solo}/>
            </Checkbox>
        </AutomationControl>
    )
    const lockIcon: HTMLElement = <Icon symbol={IconSymbol.Lock} className="lock-icon"/>
    lockIcon.style.display = adapter.isInstrument && project.audioUnitFreeze.isFrozen(adapter) ? "" : "none"
    const iconElement: HTMLElement = <div className="icon-container"
                                          style={{cursor: adapter.isOutput ? "auto" : "grab"}}>
        <IconCartridge lifecycle={lifecycle} symbol={adapter.input.iconValue}
                       style={{
                           fontSize: "1.55em",
                           alignSelf: "center",
                           justifySelf: "center",
                           marginTop: "0.2em",
                           marginBottom: "0.2em",
                           color: ColorCodes.forAudioType(adapter.type).toString()
                       }}/>
        {adapter.isInstrument && lockIcon}
    </div>
    if (isGroup && !compact) {
        const folderToggle: HTMLButtonElement = <button className="folder-toggle" onclick={() => {
            editing.modify(() => groupCollapsed.setValue(!groupCollapsed.getValue()))
        }}/>
        lifecycle.own(groupCollapsed.catchupAndSubscribe(owner => {
            const collapsed = owner.getValue()
            folderToggle.textContent = collapsed ? "▸" : "▾"
            folderToggle.setAttribute("aria-expanded", String(!collapsed))
            folderToggle.setAttribute("aria-label", collapsed ? "Expand group bus" : "Collapse group bus")
            folderToggle.title = collapsed ? "Expand group bus" : "Collapse group bus"
        }))
        lifecycle.own(project.audioUnitLayout.value.catchupAndSubscribe(owner =>
            folderToggle.classList.toggle("hidden", !owner.getValue().hasMembers(adapter.box))))
        iconElement.appendChild(folderToggle)
    }
    const classList = Html.buildClassList(className,
        isGroup && "group", isAux && "aux", isBus && "bus", isOutput && "output", compact && "compact")
    const peakMeter: DomElement = (<PeakMeter lifecycle={lifecycle} peaks={peaks}/>)
    const miniPeakMeter: HTMLElement = <MiniPeakMeter lifecycle={lifecycle} peaks={peaks}/>
    const volumeKnobControl: HTMLElement = (
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={tracks} parameter={volume}>
            <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={volume}>
                <Knob lifecycle={lifecycle} value={volume} anchor={0.0}/>
            </RelativeUnitValueDragging>
        </AutomationControl>
    )
    volumeControl.classList.add("full")
    peakMeter.classList.add("full")
    miniPeakMeter.classList.add("meter")
    const labelledKnob = (control: HTMLElement, kind: "gain" | "pan"): HTMLElement => (
        <div className="knob-with-label">
            {control}
            <span className="knob-label">{MixSoundBehaviour.knobLabel(kind)}</span>
        </div>
    )
    const volumeLayout: HTMLElement = (
        <div className="twin-layout volume">
            {volumeLabel}
            {maxPeakLabel}
            {volumeControl}
            {peakMeter}
            <div className="compact-volume">
                {labelledKnob(volumeKnobControl, "gain")}
                {miniPeakMeter}
            </div>
        </div>
    )
    // Logic-style EQ visual at the top of every mixer strip; tap opens the
    // EQ plugin window over the mixer, not the Inspector.
    const eqVisual: HTMLElement = <div className="mixer-eq" title="EQ - tap to open EQ plugin window" role="button"
                                       tabIndex={0} aria-label="Open EQ plugin window"/>
    const drawEqVisual = (): void => {
        const chain = adapter.audioEffects
        const eq = chain.mapOr(effects => effects.adapters(), [])
            .map(entry => entry.box)
            .find(box => box instanceof RevampDeviceBox && box.label.getValue() !== "Air EQ") as RevampDeviceBox | undefined
        const enabled = eq !== undefined && eq.enabled.getValue()
        const gains = enabled
            ? [eq.lowShelf.gain.getValue(), eq.lowBell.gain.getValue(), eq.midBell.gain.getValue(),
               eq.highBell.gain.getValue(), eq.highShelf.gain.getValue()]
            : [0, 0, 0, 0, 0]
        const points = MixSoundBehaviour.eqVisualPoints(gains)
        const signature = MixSoundBehaviour.eqVisualSignature(points, eq !== undefined, enabled)
        if (eqVisual.dataset.signature === signature) {return}
        eqVisual.dataset.signature = signature
        eqVisual.innerHTML = `<svg viewBox="0 0 100 60" style="width:100%;height:${MixSoundBehaviour.eqVisualHeight}px;display:block">` +
            `<rect width="100" height="60" rx="6" fill="hsl(140,20%,10%)"/>` +
            `<line x1="4" y1="26" x2="96" y2="26" stroke="rgba(255,255,255,0.25)"/>` +
            `<polyline fill="none" stroke="${enabled ? "hsl(145,65%,55%)" : "rgba(255,255,255,0.35)"}" stroke-width="2.5" points="${points}"/>` +
            `<text x="50" y="54" fill="rgba(255,255,255,0.7)" font-size="10" text-anchor="middle">${MixSoundBehaviour.eqVisualLabel(eq !== undefined, enabled)}</text></svg>`
    }
    drawEqVisual()
    const eqTimer = window.setInterval(drawEqVisual, 1200)
    lifecycle.own({terminate: () => window.clearInterval(eqTimer)})
    const openEq = (): void => {
        let entry = adapter.audioEffects.mapOr(effects => effects.adapters(), [])
            .find(candidate => candidate.box instanceof RevampDeviceBox
                && candidate.box.label.getValue() !== "Air EQ")
        if (entry === undefined) {
            // No EQ yet: create one labelled EQ so the tap always lands somewhere real
            project.editing.modify(() => {
                const box = project.api.insertEffect(adapter.box.audioEffects,
                    EffectFactories.AudioNamed.Revamp, 0)
                if (box instanceof RevampDeviceBox) {box.label.setValue("EQ")}
            })
            entry = adapter.audioEffects.mapOr(effects => effects.adapters(), [])
                .find(candidate => candidate.box instanceof RevampDeviceBox
                    && candidate.box.label.getValue() !== "Air EQ")
            drawEqVisual()
        }
        project.userEditingManager.audioUnit.editIfDifferent(adapter.box.editing)
        drawEqVisual()
        const detail = {
            label: adapter.input.label.unwrapOrElse(isOutput ? "Output" : "Track"),
            handled: false
        }
        window.dispatchEvent(new CustomEvent("tablet-open-eq", {detail}))
        if (MixSoundBehaviour.eqOpenRoute(detail.handled) === "inspector-fallback") {
            if (service.layout.screen.getValue() !== "default") {service.switchScreen("default")}
            setTimeout(() => {
                service.panelLayout.showIfAvailable(PanelType.DevicePanel)
                if (entry !== undefined) {DeviceNavigation.reveal(service, adapter, entry)}
            }, 90)
        }
    }
    eqVisual.addEventListener("click", openEq)
    eqVisual.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {event.preventDefault(); openEq()}
    })
    const stripSymbol: HTMLElement = <div className="strip-symbol" aria-hidden="true">
        {TabletBehaviour.instrumentIcon(adapter.input.label.unwrapOrElse(isOutput ? "Output" : "Track"))}
    </div>
    const element: HTMLElement = (
        <div className={classList + (isOutput ? " output-strip" : "")} data-drag>
            <div className="unit-line"/>
            {!compact && stripSymbol}
            {!compact && eqVisual}
            {!compact && (
                <Frag>
                    {iconElement}
                    <MixerDeviceList lifecycle={lifecycle} service={service} unit={adapter} kind="midi"
                                     collapsed={viewStates.mixerEffectsCollapsed("midi")}/>
                    <DblClckTextInput resolversFactory={
                        () => {
                            const resolvers = Promise.withResolvers<string>()
                            resolvers.promise.then((value: string) => editing.modify(() => adapter.input.label = value), EmptyExec)
                            return resolvers
                        }
                    } provider={() => ({value: adapter.input.label.unwrap("input.label"), unit: ""})}>
                        {inputElement}
                    </DblClckTextInput>
                    <MixerDeviceList lifecycle={lifecycle} service={service} unit={adapter} kind="audio"
                                     collapsed={viewStates.mixerEffectsCollapsed("audio")}/>
                    <AuxSendGroup lifecycle={lifecycle} project={project} audioUnitAdapter={adapter}
                                  mastering={mastering}/>
                    {isOutput
                        ? <AudioOutputSelector lifecycle={lifecycle} output={service.audioDevices}/>
                        : <ChannelOutputSelector lifecycle={lifecycle} project={project} adapter={adapter}/>
                    }
                    {labelledKnob(panningControl, "pan")}
                </Frag>
            )}
            {volumeLayout}
            <div className="twin-layout mute-solo">
                {muteControl}
                {!isOutput && soloControl}
            </div>
        </div>
    )
    lifecycle.ownAll(
        mixer.registerChannelStrip(adapter, {
            silent: (value: boolean) => {
                peakMeter.classList.toggle("silent", value)
                miniPeakMeter.classList.toggle("silent", value)
            }
        } satisfies ChannelStripView),
        Html.watchResize(volumeLayout, () =>
            volumeLayout.classList.toggle("compact", volumeLayout.clientHeight < CompactVolumeHeight)),
        ContextMenu.subscribe(element, collector => {
            if (!project.audioUnitSelection.isSelected(adapter.box)) {TrackGrouping.selectTracks(project, [adapter.box])}
            collector.addItems(...TrackGrouping.groupingMenuItems(project, adapter.box))
            if (isGroup && project.audioUnitLayout.snapshot.hasMembers(adapter.box)) {
                collector.addItems(MenuItem.default({
                    label: groupCollapsed.getValue() ? "Expand Group Bus" : "Collapse Group Bus"
                }).setTriggerProcedure(() => editing.modify(() => groupCollapsed.setValue(!groupCollapsed.getValue()))))
            }
            if (adapter.isInstrument) {
                const isFrozen = project.audioUnitFreeze.isFrozen(adapter)
                collector.addItems(
                    MenuItem.default({
                        label: "Freeze AudioUnit",
                        hidden: isFrozen
                    }).setTriggerProcedure(() => project.audioUnitFreeze.freeze(adapter)),
                    MenuItem.default({
                        label: "Unfreeze AudioUnit",
                        hidden: !isFrozen
                    }).setTriggerProcedure(() => project.audioUnitFreeze.unfreeze(adapter)))
            }
            if (isOutput) {
                collector.addItems(
                    MenuItem.default({label: "Auto-EQ..."})
                        .setTriggerProcedure(() => AutoEqAction.run(service, adapter).catch(console.warn)))
            } else {
                collector.addItems(
                    MenuItem.default({label: "Duplicate AudioUnit", selectable: project.audioUnitSelection.nonEmpty()})
                        .setTriggerProcedure(() => TrackGrouping.duplicateSelectedTracks(project)),
                    MenuItem.default({label: `Delete '${adapter.input.label.unwrapOrElse("Untitled")}'`})
                        .setTriggerProcedure(() => editing.modify(() => project.api.deleteAudioUnit(adapter.box))))
            }
            collector.addItems(
                MenuItem.default({
                    label: "Reset Mute",
                    selectable: rootBoxAdapter.audioUnits.adapters().some(adapter => adapter.box.mute.getValue())
                }).setTriggerProcedure(() => editing.modify(() => rootBoxAdapter.audioUnits.adapters()
                    .forEach(adapter => adapter.box.mute.setValue(false)))),
                MenuItem.default({
                    label: "Reset Solo",
                    selectable: rootBoxAdapter.audioUnits.adapters().some(adapter => adapter.box.solo.getValue())
                }).setTriggerProcedure(() => editing.modify(() => rootBoxAdapter.audioUnits.adapters()
                    .forEach(adapter => adapter.box.solo.setValue(false)))),
                DebugMenus.debugBox(adapter.box, false)
            )
        }),
        adapter.input.catchupAndSubscribeLabelChange(option => {
            inputLabel.value = option.unwrapOrElse("No Input")
            stripSymbol.textContent = TabletBehaviour.instrumentIcon(
                option.unwrapOrElse(isOutput ? "Output" : "Track"))
        }),
        Events.subscribe(inputElement, "click", () =>
            adapter.input.adapter().ifSome(input => DeviceNavigation.reveal(service, adapter, input))),
        service.subscribeSignal(() => {
            permanentPeak = Number.NEGATIVE_INFINITY
            maxPeakLabel.textContent = "-∞"
            maxPeakLabel.classList.add("valid")
            maxPeakLabel.classList.remove("clipping")
        }, "reset-peaks"),
        Events.subscribe(maxPeakLabel, "pointerdown", (event) => {
            service.resetPeaks()
            event.stopPropagation()
            event.preventDefault()
        }),
        TextTooltip.default(maxPeakLabel, () => "Click to reset"),
        adapter.isOutput
            ? Terminable.Empty
            : TrackGrouping.installGroupTrackDrag(iconElement, project, adapter.box),
        volume.subscribe(updateVolumeLabel),
        adapter.isInstrument
            ? project.audioUnitFreeze.subscribe(uuid => {
                if (UUID.equals(uuid, adapter.uuid)) {
                    lockIcon.style.display = project.audioUnitFreeze.isFrozen(adapter) ? "" : "none"
                }
            })
            : Terminable.Empty
    )
    return element
}