import {describe, expect, it} from "vitest"
import {MixSoundBehaviour} from "./MixSoundBehaviour"

describe("mix + sound audit (pass 81)", () => {
    it("EQ visual says add / off / edit and redraws on enable toggle", () => {
        expect(MixSoundBehaviour.eqVisualLabel(false, false)).toContain("tap to add")
        expect(MixSoundBehaviour.eqVisualLabel(true, false)).toContain("EQ off")
        expect(MixSoundBehaviour.eqVisualLabel(true, true)).toContain("tap to edit")
        const flat = "8,38 29,38"
        expect(MixSoundBehaviour.eqVisualSignature(flat, true, true))
            .not.toBe(MixSoundBehaviour.eqVisualSignature(flat, true, false))
        expect(MixSoundBehaviour.eqVisualSignature(flat, false, false))
            .not.toBe(MixSoundBehaviour.eqVisualSignature(flat, true, false))
    })
    it("unlabelled devices and orphan sends still get plain names", () => {
        expect(MixSoundBehaviour.deviceLabel("", "RevampDeviceBox")).toBe("EQ")
        expect(MixSoundBehaviour.deviceLabel("  ", "ReverbDeviceBox")).toBe("Reverb")
        expect(MixSoundBehaviour.deviceLabel("Room Reverb", "ReverbDeviceBox")).toBe("Room Reverb")
        expect(MixSoundBehaviour.removeSendLabel(undefined)).toBe("Remove Send")
        expect(MixSoundBehaviour.removeSendLabel("Reverb Bus")).toBe("Remove Send 'Reverb Bus'")
    })
    it("mastering panel never overlaps the first strip when output is gone", () => {
        expect(MixSoundBehaviour.masteringColumn(-1)).toBeUndefined()
        expect(MixSoundBehaviour.masteringColumn(0)).toBe(3)
        expect(MixSoundBehaviour.masteringColumn(4)).toBe(7)
    })
    it("plugin window header stays reachable and stored zero stays zero", () => {
        expect(MixSoundBehaviour.clampPluginWindow(-50, -10, 1400, 900)).toEqual({left: 0, top: 0})
        expect(MixSoundBehaviour.clampPluginWindow(5000, 5000, 1400, 900)).toEqual({left: 1240, top: 804})
        expect(MixSoundBehaviour.storedUnitValue("0", 0.5)).toBe(0)
        expect(MixSoundBehaviour.storedUnitValue(null, 0.5)).toBe(0.5)
        expect(MixSoundBehaviour.storedUnitValue("junk", 0.5)).toBe(0.5)
        expect(MixSoundBehaviour.storedUnitValue("2", 0.5)).toBe(1)
    })
    it("wheels snapshot once, apply while held, restore at centre", () => {
        expect(MixSoundBehaviour.wheelAction(false, 0)).toBe("ignore")
        expect(MixSoundBehaviour.wheelAction(false, 0.8)).toBe("snapshot")
        expect(MixSoundBehaviour.wheelAction(true, 0.4)).toBe("apply")
        expect(MixSoundBehaviour.wheelAction(true, 0)).toBe("restore")
        expect(MixSoundBehaviour.wheelAction(true, -0.01)).toBe("restore")
    })
    it("only the instrument button opens the instrument window", () => {
        expect(MixSoundBehaviour.pluginButtonOpensWindow("instrument")).toBe(true)
        expect(MixSoundBehaviour.pluginButtonOpensWindow("effect")).toBe(false)
    })
    it("EQ width only applies to bell bands, not shelves", () => {
        expect([0, 1, 2, 3, 4].map(MixSoundBehaviour.eqBandHasWidth))
            .toEqual([false, true, true, true, false])
    })
    it("new send index never duplicates an existing send after a removal", () => {
        expect(MixSoundBehaviour.nextSendIndex([])).toBe(0)
        expect(MixSoundBehaviour.nextSendIndex([0, 2])).toBe(3)
        expect(MixSoundBehaviour.nextSendIndex([0, 1, 2])).toBe(3)
    })
    it("inspector top bar drag up grows, drag down shrinks, clamped to viewport", () => {
        expect(MixSoundBehaviour.inspectorHeightFromDrag(340, 500, 300, 1000)).toBe(540)
        expect(MixSoundBehaviour.inspectorHeightFromDrag(340, 500, 650, 1000)).toBe(200)
        expect(MixSoundBehaviour.inspectorHeightFromDrag(340, 500, -2000, 1000)).toBe(850)
        expect(MixSoundBehaviour.inspectorHeightFromDrag(340, 500, 500, 1000)).toBe(340)
        expect(MixSoundBehaviour.inspectorToggleHeight(340, 1000)).toBe(720)
        expect(MixSoundBehaviour.inspectorToggleHeight(720, 1000)).toBe(340)
        expect(MixSoundBehaviour.inspectorTapToggles(0)).toBe(true)
        expect(MixSoundBehaviour.inspectorTapToggles(8)).toBe(true)
        expect(MixSoundBehaviour.inspectorTapToggles(40)).toBe(false)
    })
    it("mixer EQ opens the plugin window, inspector only as fallback", () => {
        expect(MixSoundBehaviour.eqOpenRoute(true)).toBe("plugin-window")
        expect(MixSoundBehaviour.eqOpenRoute(false)).toBe("inspector-fallback")
        expect(MixSoundBehaviour.isEqPlugin("EQ", "RevampDeviceBox")).toBe(true)
        expect(MixSoundBehaviour.isEqPlugin("", "RevampDeviceBox")).toBe(true)
        expect(MixSoundBehaviour.isEqPlugin("Air EQ", "RevampDeviceBox")).toBe(false)
        expect(MixSoundBehaviour.isEqPlugin("Room Reverb", "ReverbDeviceBox")).toBe(false)
    })
    it("mixer EQ visual is shorter and its curve clamps extreme gains", () => {
        expect(MixSoundBehaviour.eqVisualHeight).toBeLessThan(84)
        expect(MixSoundBehaviour.eqVisualPoints([0, 0, 0, 0, 0]))
            .toBe("8,26 29,26 50,26 71,26 92,26")
        expect(MixSoundBehaviour.eqVisualPoints([24, 12, 0, -12, -24]))
            .toBe("8,8 29,8 50,26 71,44 92,44")
    })
    it("mixer knobs carry plain gain and pan labels", () => {
        expect(MixSoundBehaviour.knobLabel("gain")).toBe("Gain")
        expect(MixSoundBehaviour.knobLabel("pan")).toBe("Pan")
    })
    it("fallback track is never the output unless it is the only choice left out", () => {
        expect(MixSoundBehaviour.fallbackTrackIndex([false, false, true], 2)).toBe(0)
        expect(MixSoundBehaviour.fallbackTrackIndex([false, false, true], 1)).toBe(1)
        expect(MixSoundBehaviour.fallbackTrackIndex([true], 0)).toBe(-1)
        expect(MixSoundBehaviour.fallbackTrackIndex([], -1)).toBe(-1)
    })
})
