import css from "./TabletViewBar.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Exec, isDefined, Lifecycle, RuntimeNotifier} from "@opendaw/lib-std"
import {EffectFactories} from "@opendaw/studio-core"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {PanelType} from "@/ui/workspace/PanelType.ts"
import {CreateTrack} from "@/ui/browse/CreateTrackButtons"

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
    const bar: HTMLElement = (
        <nav className={className} data-tablet-view-bar>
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
            {make("library", "Library", () => {if (service.hasProfile) {CreateTrack.instrument(service)}})}
        </nav>
    )
    refresh()
    return bar
}
