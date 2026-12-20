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
    const refresh = () => {
        const screen = service.layout.screen.getValue()
        buttons.forEach((button, key) => button.classList.toggle("active",
            (key === "tracks" && screen === "default")
            || (key === "mixer" && screen === "mixer")
            || (key === "keyboard" && service.isSoftwareKeyboardVisible())))
    }
    lifecycle.own(service.layout.screen.subscribe(refresh))
    const make = (key: string, label: string, action: Exec): HTMLButtonElement => {
        const button: HTMLButtonElement = <button onclick={() => {action(); setTimeout(refresh, 60)}}>{label}</button>
        buttons.set(key, button)
        return button
    }
    const bar: HTMLElement = (
        <nav className={className} data-tablet-view-bar>
            {make("tracks", "Tracks", () => {if (service.hasProfile) {service.switchScreen("default")}})}
            {make("editor", "Editor", () => {
                if (!service.hasProfile) {return}
                service.switchScreen("default")
                setTimeout(() => service.panelLayout.showIfAvailable(PanelType.ContentEditor), 80)
            })}
            {make("mixer", "Mixer", () => {if (service.hasProfile) {service.switchScreen("mixer")}})}
            {make("keyboard", "Keyboard", () => service.toggleSoftwareKeyboard())}
            {make("pads", "Pads", () => service.toggleSoftwareKeyboard())}
            {make("inspector", "Inspector", () => {
                if (!service.hasProfile) {return}
                service.switchScreen("default")
                setTimeout(() => service.panelLayout.showIfAvailable(PanelType.DevicePanel), 80)
            })}
            {make("library", "Library", () => {if (service.hasProfile) {CreateTrack.instrument(service)}})}
        </nav>
    )
    refresh()
    return bar
}
