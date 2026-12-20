import css from "./TabletViewBar.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Exec, Lifecycle} from "@opendaw/lib-std"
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
    const togglePanel = (type: PanelType) => {
        if (!service.hasProfile) {return}
        if (service.layout.screen.getValue() !== "default") {
            service.switchScreen("default")
            setTimeout(() => service.panelLayout.showIfAvailable(type), 80)
            return
        }
        service.panelLayout.getByType(type).toggleMinimize()
    }
    const bar: HTMLElement = (
        <nav className={className} data-tablet-view-bar>
            {make("tracks", "Tracks", () => {
                if (!service.hasProfile) {return}
                if (service.layout.screen.getValue() !== "default") {service.switchScreen("default")}
                // Tracks is the plain view: close Editor/Inspector panels if they are open
                ;[PanelType.ContentEditor, PanelType.DevicePanel].forEach(type => {
                    const panel = service.panelLayout.getByType(type)
                    if (panel.isVisible) {panel.toggleMinimize()}
                })
            })}
            {make("editor", "Editor", () => togglePanel(PanelType.ContentEditor))}
            {make("mixer", "Mixer", () => {
                if (!service.hasProfile) {return}
                service.switchScreen(service.layout.screen.getValue() === "mixer" ? "default" : "mixer")
            })}
            {make("keyboard", "Keyboard", () => {
                lastKeyboardKey = "keyboard"
                service.toggleSoftwareKeyboard()
            })}
            {make("pads", "Pads", () => {
                lastKeyboardKey = "pads"
                service.toggleSoftwareKeyboard()
            })}
            {make("inspector", "Inspector", () => togglePanel(PanelType.DevicePanel))}
            {make("library", "Library", () => {if (service.hasProfile) {CreateTrack.instrument(service)}})}
        </nav>
    )
    refresh()
    return bar
}
