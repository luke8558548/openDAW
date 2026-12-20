import {Html} from "@opendaw/lib-dom"
import css from "./ProgressBar.sass?inline"
import {Lifecycle, ObservableValue, unitValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"

const className = Html.adoptStyleSheet(css, "ProgressBar")

type Construct = {
    lifecycle: Lifecycle
    progress: ObservableValue<unitValue>
}

export const ProgressBar = ({lifecycle, progress}: Construct) => {
    const label: HTMLElement = <span/>
    const element: HTMLElement = (
        <div className={className}>
            <div/>
            {label}
        </div>
    )
    const update = () => {
        const value = Math.min(1, Math.max(0, progress.getValue()))
        element.style.setProperty("--progress", value.toFixed(3))
        label.textContent = `${Math.round(value * 100)}%`
    }
    lifecycle.own(progress.subscribe(update))
    update()
    return element
}