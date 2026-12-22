import {TabletBehaviour} from "@/ui/TabletBehaviour"

const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches

export interface RegionPaintBucket {
    labelColor: string
    labelBackground: string
    contentColor: string
    contentBackground: string
    loopStrokeColor: string
    handleColor: string
}

export namespace RegionPaintBucket {
    export const create = ({hue, mute}: {
        hue: number,
        mute: boolean
    }, selected: boolean, forceMute: boolean): RegionPaintBucket => {
        const saturationFactor = mute || forceMute ? 0.05 : 1.0
        const fullSat = 100 * saturationFactor
        const normSat = 75 * saturationFactor
        const lessSat = 60 * saturationFactor
        const labelColor = selected || coarsePointer ? `hsl(${hue}, ${normSat}%, 10%)` : `hsl(${hue}, ${normSat}%, 68%)`
        const labelBackground = selected || coarsePointer ? `hsla(${hue}, ${fullSat}%, 60%, 0.92)` : `hsla(${hue}, ${lessSat}%, 55%, 0.5)`
        const contentColor = `hsl(${hue}, ${normSat}%, 55%)`
        const contentBackground = `hsla(${hue}, ${normSat}%, 55%, ${TabletBehaviour.regionFillAlpha(coarsePointer, selected)})`
        const loopStrokeColor = `hsl(${hue}, ${normSat}%, 58%)`
        const handleColor = `hsl(${hue}, ${normSat}%, 70%)`
        return {labelColor, labelBackground, contentColor, contentBackground, loopStrokeColor, handleColor}
    }
}