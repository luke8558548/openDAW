import {describe, expect, it} from "vitest"
import {TimelineGrid} from "@/ui/timeline/TimelineGrid"

const alphaOf = (color: string): number => parseFloat(color.split(",")[3])

describe("TimelineGrid", () => {
    it("draws white lines, bars strongest and widest", () => {
        const bar = TimelineGrid.line(true, true)
        const beat = TimelineGrid.line(false, true)
        const subdivision = TimelineGrid.line(false, false)
        for (const line of [bar, beat, subdivision]) {
            expect(line.color).toContain("255, 255, 255")
            expect(alphaOf(line.color)).toBeGreaterThan(0.1)
        }
        expect(alphaOf(bar.color)).toBeGreaterThan(alphaOf(beat.color))
        expect(alphaOf(beat.color)).toBeGreaterThan(alphaOf(subdivision.color))
        expect(bar.width).toBeGreaterThan(beat.width)
    })

    it("keeps editor snap lines white and visible", () => {
        expect(alphaOf(TimelineGrid.snapLine(true).color)).toBeGreaterThan(0.5)
        expect(alphaOf(TimelineGrid.snapLine(false).color)).toBeGreaterThan(0.25)
    })
})
