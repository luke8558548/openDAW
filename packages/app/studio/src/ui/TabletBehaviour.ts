// Pure tablet behaviour decisions, unit-tested (pass 53).
export namespace TabletBehaviour {
    export const DrumPads: ReadonlyArray<readonly [string, number]> = [
        ["Crash", 49], ["Ride", 51], ["High Tom", 50], ["Mid Tom", 47],
        ["Low Tom", 45], ["Floor Tom", 43], ["Open Hat", 46], ["Closed Hat", 42],
        ["Kick", 36], ["Snare", 38], ["Clap", 39], ["Rimshot", 37]
    ]
    export const padColumns = 4
    export const isDrumLabel = (label: string): boolean => /drum|kit|808|percussion/i.test(label)
    export const padTargetIndex = (labels: ReadonlyArray<string>, focused: number, armed: number): number => {
        const drum = labels.findIndex(isDrumLabel)
        if (drum >= 0) {return drum}
        if (focused >= 0) {return focused}
        if (armed >= 0) {return armed}
        return labels.length > 0 ? 0 : -1
    }
    // Library: tap selects only on touch; Add loads; Sample auditions.
    export const libraryAction = (coarse: boolean, via: "tap" | "add" | "sample"): "select" | "load" =>
        via === "tap" && coarse ? "select" : "load"
    export const zoomScale = (direction: "in" | "out"): number => direction === "in" ? 1.25 : 0.8
    export const tunerFullWidth = (viewport: number): number => Math.max(0, viewport - 32)
    export const eqOpenAction = (hasEq: boolean): "inspector-and-reveal" | "inspector" =>
        hasEq ? "inspector-and-reveal" : "inspector"
    export const stripMenuOptions = ["Studio Channel Strip", "76 Punch", "Opto Warmth", "Air",
        "Vocal", "Piano", "Drums", "Bass", "Worship Pad", "808 Sub"] as const
}
