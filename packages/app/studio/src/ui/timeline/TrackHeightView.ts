import {isDefined, Nullable, tryCatch} from "@opendaw/lib-std"

export namespace TrackHeightView {
    export type Preset = "compact" | "normal" | "tall" | "extra-tall"

    export const StorageKey = "tablet-track-height"
    export const Presets: ReadonlyArray<{value: Preset, label: string}> = [
        {value: "compact", label: "Compact"},
        {value: "normal", label: "Normal"},
        {value: "tall", label: "Tall"},
        {value: "extra-tall", label: "Extra tall"}
    ]

    const Heights: Record<Preset, {coarse: string, fine: string, knobCoarse: string, knobFine: string}> = {
        "compact": {coarse: "4.25rem", fine: "3.5rem", knobCoarse: "2.2rem", knobFine: "1.5rem"},
        "normal": {coarse: "5.5rem", fine: "4.25rem", knobCoarse: "2.6rem", knobFine: "1.9rem"},
        "tall": {coarse: "7.5rem", fine: "5.75rem", knobCoarse: "3rem", knobFine: "2.4rem"},
        "extra-tall": {coarse: "9.5rem", fine: "7.25rem", knobCoarse: "3.2rem", knobFine: "2.9rem"}
    }

    export const parse = (stored: Nullable<string>): Preset =>
        Presets.find(preset => preset.value === stored)?.value ?? "normal"

    export const labelOf = (preset: Preset): string =>
        Presets.find(entry => entry.value === preset)?.label ?? "Normal"

    export const step = (preset: Preset, direction: 1 | -1): Preset => {
        const index = Presets.findIndex(entry => entry.value === preset)
        const next = Math.min(Presets.length - 1, Math.max(0, index + direction))
        return Presets[next].value
    }

    export const cssHeight = (preset: Preset, coarse: boolean): string =>
        coarse ? Heights[preset].coarse : Heights[preset].fine

    export const cssKnobSize = (preset: Preset, coarse: boolean): string =>
        coarse ? Heights[preset].knobCoarse : Heights[preset].knobFine

    export const load = (): Preset => {
        const {status, value} = tryCatch(() => localStorage.getItem(StorageKey))
        return parse(status === "success" ? value : null)
    }

    export const apply = (preset: Preset): void => {
        const coarse = isDefined(window.matchMedia) && window.matchMedia("(pointer: coarse)").matches
        const root = document.documentElement
        root.style.setProperty("--track-min-height", cssHeight(preset, coarse))
        root.style.setProperty("--track-header-knob", cssKnobSize(preset, coarse))
        root.dataset.trackHeight = preset
        tryCatch(() => localStorage.setItem(StorageKey, preset))
    }
}
