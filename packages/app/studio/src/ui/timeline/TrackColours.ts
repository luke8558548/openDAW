// Tablet DAW fork: Logic-style track colours. One distinct hue per track from a
// fixed palette, assigned by track order so header stripe and regions match.
export namespace TrackColours {
    export type Swatch = { readonly label: string, readonly hue: number }
    // ordered so a typical song (piano, drums, bass, pad, vocal...) lands sensibly
    export const Palette: ReadonlyArray<Swatch> = [
        {label: "Green", hue: 145}, {label: "Orange", hue: 28},
        {label: "Purple", hue: 265}, {label: "Blue", hue: 200},
        {label: "Pink", hue: 340}, {label: "Amber", hue: 45},
        {label: "Teal", hue: 180}, {label: "Red", hue: 8},
        {label: "Lime", hue: 95}, {label: "Magenta", hue: 320},
        {label: "Indigo", hue: 225}, {label: "Yellow", hue: 55}
    ]
    export const hueForIndex = (index: number): number =>
        Palette[((index % Palette.length) + Palette.length) % Palette.length].hue
    export const cssForIndex = (index: number): string => `hsl(${hueForIndex(index)}, 55%, 45%)`
    export const tintForIndex = (index: number): string =>
        `linear-gradient(90deg, hsl(${hueForIndex(index)}, 45%, 26%), hsl(140, 10%, 17%) 55%)`
    // section marker hues, Logic arrangement colours by name
    export const hueForMarker = (label: string): number => {
        switch (label.toLowerCase()) {
            case "intro": return 200
            case "verse": return 145
            case "pre-chorus": return 180
            case "chorus": return 28
            case "bridge": return 265
            case "outro": return 340
            default: return 190
        }
    }
}
