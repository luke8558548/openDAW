import {MenuItem} from "@opendaw/studio-core"
import {Optional, Procedure} from "@opendaw/lib-std"
import {TrackColours} from "@/ui/timeline/TrackColours"

export namespace ColorMenu {
    // Tablet DAW fork: the full Logic-style track palette, named in plain words
    const Colors: ReadonlyArray<{ label: string, hue: number }> =
        [...TrackColours.Palette].sort((left, right) => left.hue - right.hue)

    export const createPalette = (procedure: Procedure<number>, currentHue: Optional<number>) =>
        MenuItem.colorPalette({colors: Colors.map(({label, hue}) => ({
            label, color: `hsl(${hue}, 75%, 55%)`, checked: currentHue === hue,
            select: () => procedure(hue)
        }))})
}