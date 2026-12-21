import {describe, expect, it} from "vitest"
import {TrackColours} from "./TrackColours"

describe("TrackColours", () => {
    it("gives neighbouring tracks distinct hues and wraps the palette", () => {
        const hues = Array.from({length: 12}, (_, index) => TrackColours.hueForIndex(index))
        expect(new Set(hues).size).toBe(12)
        expect(TrackColours.hueForIndex(12)).toBe(hues[0])
        expect(TrackColours.hueForIndex(-1)).toBe(hues[11])
    })
    it("colours song sections by name", () => {
        expect(TrackColours.hueForMarker("Chorus")).not.toBe(TrackColours.hueForMarker("Verse"))
        expect(TrackColours.hueForMarker("Bridge")).toBe(265)
        expect(TrackColours.hueForMarker("Something else")).toBe(190)
    })
})
