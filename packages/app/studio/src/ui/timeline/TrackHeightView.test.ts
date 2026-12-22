import {describe, expect, it} from "vitest"
import {TrackHeightView} from "@/ui/timeline/TrackHeightView"

describe("TrackHeightView", () => {
    it("defaults to normal for missing or unknown stored values", () => {
        expect(TrackHeightView.parse(null)).toBe("normal")
        expect(TrackHeightView.parse("huge")).toBe("normal")
        expect(TrackHeightView.parse("tall")).toBe("tall")
        expect(TrackHeightView.parse("extra-tall")).toBe("extra-tall")
    })

    it("steps taller and shorter, stopping at both ends", () => {
        expect(TrackHeightView.step("normal", 1)).toBe("tall")
        expect(TrackHeightView.step("tall", 1)).toBe("extra-tall")
        expect(TrackHeightView.step("extra-tall", 1)).toBe("extra-tall")
        expect(TrackHeightView.step("normal", -1)).toBe("compact")
        expect(TrackHeightView.step("compact", -1)).toBe("compact")
    })

    it("gives every preset a bigger lane than the one before, on touch and desktop", () => {
        for (const coarse of [true, false]) {
            const heights = TrackHeightView.Presets.map(preset =>
                parseFloat(TrackHeightView.cssHeight(preset.value, coarse)))
            expect(heights).toEqual([...heights].sort((a, b) => a - b))
            expect(new Set(heights).size).toBe(heights.length)
        }
        expect(parseFloat(TrackHeightView.cssHeight("tall", true)))
            .toBeGreaterThan(parseFloat(TrackHeightView.cssHeight("normal", true)))
    })

    it("labels presets in plain words", () => {
        expect(TrackHeightView.Presets.map(preset => preset.label))
            .toEqual(["Compact", "Normal", "Tall", "Extra tall"])
        expect(TrackHeightView.labelOf("extra-tall")).toBe("Extra tall")
    })
})
