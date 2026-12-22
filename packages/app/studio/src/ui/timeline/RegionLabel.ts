import {TabletBehaviour} from "@/ui/TabletBehaviour"

export namespace RegionLabel {
    const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
    export const fontSize = (): number => TabletBehaviour.regionLabelFontSize(coarse)
    export const labelHeight = (): number => Math.ceil(fontSize() * 1.5)
}
