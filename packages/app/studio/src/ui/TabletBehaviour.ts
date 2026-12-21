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

    // Pass 54: floating VST-style plugin windows + preset browser
    export const pluginWindowKind = (label: string): "wclap" | "sampled" | "synth" =>
        /surge|ob-x|dexed|odin|vital/i.test(label) ? "wclap"
            : /piano|steinway|salamander|drum|kit|808|bass/i.test(label) ? "sampled" : "synth"
    export const presetsFor = (label: string): ReadonlyArray<string> => {
        if (/piano|steinway|salamander/i.test(label)) {return ["Concert", "Warm Ballad", "Bright Pop", "Soft Felt", "Worship"]}
        if (/drum|kit|jazz|rusty/i.test(label)) {return ["Studio Kit", "Dry Punch", "Roomy", "Soft Brushes"]}
        if (/808/i.test(label)) {return ["Saturated Long", "Clean Long", "Saturated Short", "Clean Short"]}
        if (/bass|moog|mno/i.test(label)) {return ["Fat Mono", "Glide Lead Bass", "Round Sub", "Growl"]}
        if (/surge|ob-x|synth|pad/i.test(label)) {return ["Worship Pad", "Warm Keys", "Strings", "Brass", "Lead"]}
        return ["Init", "Warm", "Bright", "Soft"]
    }
    export const windowControls = ["Tone", "Space", "Pedal", "Velocity"] as const
    // Mixer bus/aux sends view
    export const sendTargets = ["Reverb Bus", "Delay Bus", "Parallel Punch", "Chorus Bus"] as const
    // Arrangement: swap adjacent sections (pure plan, ppqn positions)
    export type Section = {readonly label: string, readonly from: number, readonly to: number}
    export const swapSections = (sections: ReadonlyArray<Section>, index: number): ReadonlyArray<Section> => {
        if (index < 0 || index + 1 >= sections.length) {return sections}
        const a = sections[index], b = sections[index + 1]
        const aLen = a.to - a.from, bLen = b.to - b.from
        return sections.map((section, i) =>
            i === index ? {label: b.label, from: a.from, to: a.from + bLen}
                : i === index + 1 ? {label: a.label, from: a.from + bLen, to: a.from + bLen + aLen}
                    : section)
    }
    export const sectionShift = (sections: ReadonlyArray<Section>, index: number, position: number): number => {
        const swapped = swapSections(sections, index)
        const original = sections.find(s => position >= s.from && position < s.to)
        if (original === undefined) {return 0}
        const moved = swapped.find(s => s.label === original.label)
        return moved === undefined ? 0 : moved.from - original.from
    }
    // Logic integration: file classification must never regress
    export const logicFileKind = (name: string): "audio" | "midi" | "ignore" =>
        /\.(wav|aif|aiff|mp3|m4a|flac|ogg)$/i.test(name) ? "audio"
            : /\.(mid|midi)$/i.test(name) ? "midi" : "ignore"
    // Smart tempo/key from Logic stems: filename hints win, else median detected BPM
    export const bpmFromName = (name: string): number => {
        const match = /(\d{2,3}(?:\.\d+)?)\s*bpm/i.exec(name) ?? /bpm\s*(\d{2,3}(?:\.\d+)?)/i.exec(name)
        const bpm = match === null ? 0 : Number(match[1])
        return bpm >= 40 && bpm <= 240 ? bpm : 0
    }
    export const smartBpm = (names: ReadonlyArray<string>, detected: ReadonlyArray<number>): number => {
        const fromNames = names.map(bpmFromName).filter(bpm => bpm > 0)
        const pool = (fromNames.length > 0 ? fromNames : detected.filter(bpm => bpm >= 40 && bpm <= 240))
            .toSorted((a, b) => a - b)
        if (pool.length === 0) {return 0}
        const median = pool[Math.floor(pool.length / 2)]
        // fold double/half-time detections toward a musical 70-160 range
        return Math.round(median < 70 ? median * 2 : median > 160 ? median / 2 : median)
    }
    const Roots: Record<string, number> = {C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5,
        "F#": 6, Gb: 6, G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11}
    export const keyFromName = (name: string): {root: number, minor: boolean, label: string} | undefined => {
        const match = /\b(C#|Db|D#|Eb|F#|Gb|G#|Ab|A#|Bb|[A-G])\s*(m|min|minor|maj|major)\b/.exec(
            name.replace(/\.(wav|aif|aiff|mp3|m4a|flac|ogg|mid|midi)$/i, ""))
        if (match === null || match[2] === undefined) {return undefined}
        const minor = /m/.test(match[2]) && !/maj/.test(match[2])
        return {root: Roots[match[1]], minor, label: `${match[1]} ${minor ? "minor" : "major"}`}
    }

    // Range.scaleBy: negative zooms in, positive zooms out (both-positive was the bug)
    export const zoomDelta = (direction: "in" | "out"): number => direction === "in" ? -0.2 : 0.25
    // Volume lane 0..1 <-> dB -30..+6 (writing 0..1 into the dB field was near-silence)
    export const volumeLaneToDb = (value: number): number => -30 + Math.min(1, Math.max(0, value)) * 36
    export const volumeDbToLane = (db: number): number => Math.min(1, Math.max(0, (db + 30) / 36))
}
