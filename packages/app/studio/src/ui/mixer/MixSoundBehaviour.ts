// Pure Mix + Sound decisions, kept testable without the DOM (pass 81 audit).
export namespace MixSoundBehaviour {
    const clamp = (value: number, min: number, max: number): number =>
        Math.min(max, Math.max(min, value))
    export const eqVisualLabel = (hasEq: boolean, enabled: boolean): string =>
        !hasEq ? "EQ · tap to add" : enabled ? "EQ · tap to edit" : "EQ off · tap to edit"
    export const eqVisualSignature = (points: string, hasEq: boolean, enabled: boolean): string =>
        `${points}|${hasEq ? enabled ? "on" : "off" : "none"}`
    export const deviceLabel = (label: string, boxName: string): string => {
        if (label.trim().length > 0) {return label}
        const name = boxName.replace(/DeviceBox$/, "")
        return name === "Revamp" ? "EQ" : name.length > 0 ? name : "Plugin"
    }
    export const removeSendLabel = (targetLabel: string | undefined): string =>
        targetLabel === undefined || targetLabel.trim().length === 0
            ? "Remove Send" : `Remove Send '${targetLabel}'`
    export const masteringColumn = (outputIndex: number): number | undefined =>
        outputIndex < 0 ? undefined : outputIndex + 3
    export const clampPluginWindow = (left: number, top: number,
                                      viewportWidth: number, viewportHeight: number): {left: number, top: number} => ({
        left: clamp(left, 0, Math.max(0, viewportWidth - 160)),
        top: clamp(top, 0, Math.max(0, viewportHeight - 96))
    })
    export const storedUnitValue = (raw: string | null, fallback: number): number => {
        if (raw === null) {return fallback}
        const parsed = parseFloat(raw)
        return Number.isFinite(parsed) ? clamp(parsed, 0, 1) : fallback
    }
    export type WheelAction = "snapshot" | "apply" | "restore" | "ignore"
    export const wheelAction = (active: boolean, value: number): WheelAction =>
        Math.abs(value) < 0.02 ? active ? "restore" : "ignore" : active ? "apply" : "snapshot"
    export const pluginButtonOpensWindow = (kind: "instrument" | "effect"): boolean => kind === "instrument"
    export const eqBandHasWidth = (bandIndex: number): boolean => bandIndex > 0 && bandIndex < 4
    export const nextSendIndex = (indices: ReadonlyArray<number>): number =>
        indices.length === 0 ? 0 : Math.max(...indices) + 1
    export const fallbackTrackIndex = (isOutput: ReadonlyArray<boolean>, selectedIndex: number): number =>
        selectedIndex >= 0 && selectedIndex < isOutput.length && !isOutput[selectedIndex]
            ? selectedIndex : isOutput.findIndex(output => !output)
    // Inspector top bar: dragging up (smaller clientY) grows the panel.
    export const inspectorHeightFromDrag = (startHeight: number, startY: number,
                                            currentY: number, viewport: number): number =>
        Math.round(clamp(startHeight + startY - currentY, 200, Math.max(200, viewport * 0.85)))
    export const inspectorToggleHeight = (current: number, viewport: number): number =>
        inspectorHeightFromDrag(current < viewport * 0.55 ? viewport * 0.72 : 340, 0, 0, viewport)
    export const inspectorTapToggles = (movedPx: number): boolean => Math.abs(movedPx) <= 8
    export type EqOpenRoute = "plugin-window" | "inspector-fallback"
    export const eqOpenRoute = (windowHandled: boolean): EqOpenRoute =>
        windowHandled ? "plugin-window" : "inspector-fallback"
    export const isEqPlugin = (label: string, boxName: string): boolean =>
        label.trim() === "EQ" || (label.trim().length === 0 && boxName === "RevampDeviceBox")
    export const eqVisualHeight = 54
    export const eqVisualPoints = (gains: ReadonlyArray<number>): string =>
        gains.map((gain, index) =>
            `${8 + index * 21},${26 - clamp(gain, -12, 12) / 12 * 18}`).join(" ")
    export const knobLabel = (kind: "gain" | "pan"): string => kind === "gain" ? "Gain" : "Pan"
}
