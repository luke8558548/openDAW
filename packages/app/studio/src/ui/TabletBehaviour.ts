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
    export const windowControls = ["Tone", "Space", "Velocity"] as const
    // Pass 71: plugin preset chips apply a real macro snapshot (one undo step)
    export const presetMacros = (preset: string): Readonly<Record<string, number>> => {
        const table: Readonly<Record<string, Readonly<Record<string, number>>>> = {
            "Concert": {tone: 0.1, body: 0.2, space: 0.45, echo: 0, punch: 0.15, warmth: 0.15, air: 0.25},
            "Warm Ballad": {tone: -0.35, body: 0.35, space: 0.55, echo: 0.1, punch: 0.2, warmth: 0.45, air: 0.1},
            "Bright Pop": {tone: 0.55, body: 0.1, space: 0.25, echo: 0.15, punch: 0.4, warmth: 0.1, air: 0.5},
            "Soft Felt": {tone: -0.6, body: 0.15, space: 0.35, echo: 0, punch: 0.1, warmth: 0.35, air: 0},
            "Worship": {tone: -0.1, body: 0.25, space: 0.75, echo: 0.35, punch: 0.15, warmth: 0.4, air: 0.4},
            "Studio Kit": {tone: 0.25, body: 0.35, space: 0.2, echo: 0, punch: 0.65, warmth: 0.35, air: 0.3},
            "Dry Punch": {tone: 0.15, body: 0.3, space: 0, echo: 0, punch: 0.8, warmth: 0.25, air: 0.2},
            "Roomy": {tone: 0, body: 0.3, space: 0.65, echo: 0.1, punch: 0.35, warmth: 0.3, air: 0.25},
            "Soft Brushes": {tone: -0.4, body: 0.1, space: 0.4, echo: 0, punch: 0.15, warmth: 0.3, air: 0.05},
            "Saturated Long": {tone: -0.3, body: 0.55, space: 0.05, echo: 0, punch: 0.4, warmth: 0.65, air: 0},
            "Clean Long": {tone: -0.1, body: 0.5, space: 0, echo: 0, punch: 0.3, warmth: 0.1, air: 0.05},
            "Saturated Short": {tone: -0.2, body: 0.45, space: 0, echo: 0, punch: 0.55, warmth: 0.6, air: 0},
            "Clean Short": {tone: 0, body: 0.4, space: 0, echo: 0, punch: 0.45, warmth: 0.1, air: 0.1},
            "Fat Mono": {tone: -0.25, body: 0.55, space: 0, echo: 0, punch: 0.45, warmth: 0.55, air: 0},
            "Glide Lead Bass": {tone: 0.2, body: 0.3, space: 0.15, echo: 0.2, punch: 0.35, warmth: 0.4, air: 0.2},
            "Round Sub": {tone: -0.5, body: 0.65, space: 0, echo: 0, punch: 0.3, warmth: 0.3, air: 0},
            "Growl": {tone: 0.35, body: 0.4, space: 0.05, echo: 0, punch: 0.5, warmth: 0.8, air: 0.25},
            "Worship Pad": {tone: -0.15, body: 0.1, space: 0.8, echo: 0.45, punch: 0.1, warmth: 0.45, air: 0.4},
            "Warm Keys": {tone: -0.3, body: 0.25, space: 0.4, echo: 0.2, punch: 0.2, warmth: 0.45, air: 0.15},
            "Strings": {tone: 0.1, body: 0.15, space: 0.6, echo: 0.15, punch: 0.1, warmth: 0.25, air: 0.45},
            "Brass": {tone: 0.45, body: 0.3, space: 0.3, echo: 0.05, punch: 0.35, warmth: 0.3, air: 0.35},
            "Lead": {tone: 0.4, body: 0.1, space: 0.25, echo: 0.35, punch: 0.3, warmth: 0.35, air: 0.4},
            "Init": {tone: 0, body: 0, space: 0, echo: 0, punch: 0, warmth: 0, air: 0},
            "Warm": {tone: -0.35, body: 0.3, space: 0.3, echo: 0.05, punch: 0.2, warmth: 0.5, air: 0.1},
            "Bright": {tone: 0.5, body: 0, space: 0.2, echo: 0.1, punch: 0.3, warmth: 0.1, air: 0.55},
            "Soft": {tone: -0.5, body: 0.15, space: 0.45, echo: 0.1, punch: 0.1, warmth: 0.35, air: 0.05}
        }
        return table[preset] ?? table["Init"]
    }
    // Pass 71: Follow restores each marker's original plays, never a blanket 1
    export const followRestorePlays = (snapshot: Readonly<Record<string, number>>,
                                       markerKey: string): number =>
        snapshot[markerKey] ?? 1
    // Pass 71: sampler creation is single-flight (double tap makes one track)
    export const samplerMayStart = (busy: boolean): boolean => !busy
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
    export type LukedawTrack = {id: string, name: string, kind: string, colour: string,
        volume: number, pan: number, mute: boolean, solo: boolean, stem: string, midi: string | null,
        startBar: number}
    export type LukedawMarker = {label: string, bar: number, colour: string}
    export type LukedawManifest = {project: string, tempo: number, revision: string,
        tracks: ReadonlyArray<LukedawTrack>, markers: ReadonlyArray<LukedawMarker>}
    const safePath = (value: unknown): string | null =>
        typeof value === "string" && value.length > 0
        && !value.replace(/\\/g, "/").split("/").includes("..") ? value : null
    const finiteOr = (value: unknown, fallback: number): number =>
        value === null || value === "" || value === undefined || !Number.isFinite(Number(value))
            ? fallback : Number(value)
    export const parseLukedawManifest = (text: string): LukedawManifest | undefined => {
        let value: unknown
        try {value = JSON.parse(text)} catch {return undefined}
        if (typeof value !== "object" || value === null) {return undefined}
        const manifest = value as Record<string, unknown>
        if (manifest.format !== "tabletdaw-import/2" || !Array.isArray(manifest.tracks)) {return undefined}
        const tracks: Array<LukedawTrack> = []
        for (const entry of manifest.tracks) {
            if (typeof entry !== "object" || entry === null) {return undefined}
            const track = entry as Record<string, unknown>
            const stemPath = safePath(track.stem)
            const midiPath = safePath(track.midi)
            if (typeof track.id !== "string" || typeof track.name !== "string" ||
                (stemPath === null && midiPath === null)) {return undefined}
            tracks.push({id: track.id, name: track.name, kind: String(track.kind ?? (midiPath !== null && stemPath === null ? "midi" : "audio")),
                colour: String(track.colour ?? ""),
                volume: Math.max(0, Math.min(2, finiteOr(track.volume, 1))),
                pan: Math.max(-1, Math.min(1, finiteOr(track.pan, 0))),
                mute: track.mute === true, solo: track.solo === true, stem: stemPath ?? "",
                midi: midiPath,
                startBar: Math.max(1, Math.floor(finiteOr(track.startBar, 1)))})
        }
        const tempo = Number(manifest.tempo)
        return {project: String(manifest.project ?? "LukeDAW Song"),
            tempo: Number.isFinite(tempo) && tempo >= 20 && tempo <= 300 ? tempo : 0,
            revision: String(manifest.revision ?? ""), tracks,
            markers: Array.isArray(manifest.markers) ? manifest.markers.flatMap(entry => {
                if (typeof entry !== "object" || entry === null) {return []}
                const marker = entry as Record<string, unknown>
                const label = typeof marker.label === "string" ? marker.label
                    : typeof marker.name === "string" ? marker.name : null
                return label === null ? []
                    : [{label, bar: Math.max(1, Math.floor(finiteOr(marker.bar, 1))), colour: String(marker.colour ?? "")}]
            }) : []}
    }
    // A track with both stem and MIDI must not double: stem audible, MIDI companion muted for editing
    export type LukedawImportEntry = {track: LukedawTrack, stemName: string, midiName: string | null,
        midiMuted: boolean}
    export const lukedawImportPlan = (tracks: ReadonlyArray<LukedawTrack>): ReadonlyArray<LukedawImportEntry> => {
        const reserved = new Set<string>()
        return tracks.map(track => {
            let base = track.name
            let suffix = 2
            while (reserved.has(base) || reserved.has(`${base} (MIDI)`)) {
                base = `${track.name} ${suffix++}`
            }
            reserved.add(base)
            if (track.midi !== null) {reserved.add(`${base} (MIDI)`)}
            const hasStem = track.stem.length > 0
            const stemExt = /\.(wav|aif|aiff|mp3|m4a|flac|ogg)$/i.exec(track.stem)?.[0] ?? ".wav"
            return {track, stemName: hasStem ? `${base}${stemExt}` : "",
                midiName: track.midi === null ? null : `${base}${hasStem ? " (MIDI)" : ""}.mid`, midiMuted: hasStem}
        })
    }
    // Pass 89: companion sits directly under its stem, manifest order kept
    export const lukedawOrder = <T,>(plan: ReadonlyArray<LukedawImportEntry>,
        created: ReadonlyArray<{entry: LukedawImportEntry | undefined, midi: boolean, value: T}>): ReadonlyArray<T> => {
        const ordered: Array<T> = []
        plan.forEach(entry => {
            const stem = created.find(item => item.entry === entry && !item.midi)
            if (stem !== undefined) {ordered.push(stem.value)}
            const midi = created.find(item => item.entry === entry && item.midi)
            if (midi !== undefined) {ordered.push(midi.value)}
        })
        created.forEach(item => {if (item.entry === undefined) {ordered.push(item.value)}})
        return ordered
    }
    export const hueFromColour = (colour: string): number | undefined => {
        const match = /^#?([0-9a-f]{6})$/i.exec(colour.trim())
        if (match === null) {return undefined}
        const value = parseInt(match[1], 16)
        const red = ((value >> 16) & 255) / 255, green = ((value >> 8) & 255) / 255, blue = (value & 255) / 255
        const max = Math.max(red, green, blue), min = Math.min(red, green, blue), delta = max - min
        if (delta === 0) {return undefined}
        const hue = max === red ? 60 * (((green - blue) / delta) % 6)
            : max === green ? 60 * ((blue - red) / delta + 2) : 60 * ((red - green) / delta + 4)
        return Math.round((hue + 360) % 360)
    }
    export const gainDbFromLinear = (volume: number): number =>
        !Number.isFinite(volume) || volume <= 0 ? -96 : Math.max(-96, Math.min(6, 20 * Math.log10(volume)))
    export const linearFromGainDb = (gainDb: number): number =>
        !Number.isFinite(gainDb) || gainDb <= -96 ? 0 : Math.min(2, Math.pow(10, Math.min(6, gainDb) / 20))
    export const buildLukedawManifest = (input: {
        readonly project: string
        readonly tempo: number
        readonly revision: string
        readonly tracks: ReadonlyArray<{
            readonly id: string, readonly name: string, readonly kind: string, readonly colour: string,
            readonly gainDb: number, readonly pan: number, readonly mute: boolean, readonly solo: boolean,
            readonly stem: string, readonly midi: string | null, readonly startBar: number
        }>
        readonly markers: ReadonlyArray<LukedawMarker>
    }): Record<string, unknown> => ({
        format: "tabletdaw-import/2",
        app: "Prosody Touch",
        project: input.project.length > 0 ? input.project : "Prosody Touch Song",
        tempo: Number.isFinite(input.tempo) && input.tempo >= 20 && input.tempo <= 300 ? Math.round(input.tempo * 100) / 100 : 120,
        revision: input.revision,
        markers: input.markers.map(marker => ({label: marker.label, name: marker.label, bar: Math.max(1, Math.floor(marker.bar)), colour: marker.colour})),
        tracks: input.tracks.map(track => ({
            id: track.id, name: track.name, kind: track.kind, colour: track.colour,
            volume: Math.round(linearFromGainDb(track.gainDb) * 10000) / 10000,
            gainDb: Math.round(Math.max(-96, Math.min(6, track.gainDb)) * 100) / 100,
            pan: Math.round(Math.max(-1, Math.min(1, track.pan)) * 1000) / 1000,
            mute: track.mute, solo: track.solo, stem: track.stem, midi: track.midi,
            startBar: Math.max(1, Math.floor(track.startBar))
        }))
    })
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

    // Pass 59: fretboard play surface (standard tuning, high string on top)
    export const FretboardStrings: ReadonlyArray<readonly [string, number]> = [
        ["e", 64], ["B", 59], ["G", 55], ["D", 50], ["A", 45], ["E", 40]
    ]
    export const FretCount = 13
    const NoteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    export const noteName = (pitch: number): string =>
        `${NoteNames[((pitch % 12) + 12) % 12]}${Math.floor(pitch / 12) - 1}`
    export const fretPitch = (stringIndex: number, fret: number, octaveShift = 0): number =>
        FretboardStrings[Math.min(5, Math.max(0, stringIndex))][1]
        + Math.min(FretCount - 1, Math.max(0, fret)) + octaveShift * 12
    export const inScale = (pitch: number, root: number, minor: boolean): boolean => {
        const steps = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
        return steps.includes(((pitch - root) % 12 + 12) % 12)
    }
    export const isRootNote = (pitch: number, root: number): boolean =>
        ((pitch - root) % 12 + 12) % 12 === 0
    // Strum low-to-high with a gentle stagger, like a thumb across the strings
    export const strumPlan = (frets: ReadonlyArray<number>, octaveShift = 0):
        ReadonlyArray<{pitch: number, delayMs: number}> =>
        frets.map((fret, index) => ({fret, stringIndex: 5 - index}))
            .filter(({fret}) => fret >= 0)
            .map(({fret, stringIndex}, order) =>
                ({pitch: fretPitch(stringIndex, fret, octaveShift), delayMs: order * 45}))
    // Pass 59: sound-browser feel search - plain words find sounds by vibe
    export const FeelChips = ["Warm", "Bright", "Worship", "Soft", "Punchy",
        "Dark", "Airy", "Church", "Cinematic", "Lo-fi"] as const
    const FeelSynonyms: Record<string, ReadonlyArray<string>> = {
        warm: ["warm", "mellow", "round", "felt", "upright", "oberheim", "analog", "vintage", "steinway", "salamander"],
        bright: ["bright", "pop", "neon", "clear", "crisp", "sparkle", "glass", "fm"],
        worship: ["worship", "pad", "church", "strings", "surge", "ambient", "swell", "organ"],
        church: ["church", "worship", "organ", "pad", "choir", "piano", "strings"],
        soft: ["soft", "felt", "gentle", "mellow", "ballad", "quiet", "upright"],
        punchy: ["punchy", "punch", "808", "drum", "kit", "kick", "mono", "moog", "bass"],
        dark: ["dark", "deep", "sub", "808", "moog", "bass", "minor"],
        airy: ["airy", "ambient", "pad", "strings", "swell", "reverb", "glass"],
        cinematic: ["cinematic", "strings", "orchestra", "pad", "choir", "film", "ambient"],
        "lo-fi": ["lo-fi", "lofi", "vintage", "upright", "felt", "rusty", "jazz", "warm"],
        lofi: ["lo-fi", "lofi", "vintage", "upright", "felt", "rusty", "jazz", "warm"],
        happy: ["bright", "pop", "neon", "major"],
        sad: ["soft", "felt", "minor", "ballad", "mellow"],
        big: ["grand", "salamander", "steinway", "strings", "808", "surge"]
    }
    export const feelWords = (query: string): ReadonlyArray<ReadonlyArray<string>> =>
        query.toLowerCase().split(/\s+/).filter(word => word.length > 0)
            .map(word => FeelSynonyms[word] ?? [word])
    export const feelMatches = (text: string, query: string): boolean => {
        const lowered = text.toLowerCase()
        return feelWords(query).every(alternatives =>
            alternatives.some(alternative => lowered.includes(alternative)))
    }
    export const feelScore = (text: string, query: string): number => {
        const lowered = text.toLowerCase()
        return feelWords(query).reduce((score, alternatives) =>
            score + alternatives.filter(alternative => lowered.includes(alternative)).length, 0)
    }
    // Pass 59: quick sampler chop - equal slices mapped to pads in order
    export const chopBoundaries = (position: number, duration: number, slices: number):
        ReadonlyArray<number> => {
        const count = Math.max(2, Math.min(16, Math.floor(slices)))
        if (duration < count * 60) {return []}
        return Array.from({length: count - 1}, (_, index) =>
            Math.round(position + duration * (index + 1) / count))
    }
    export const chopPlan = (position: number, duration: number, slices: number):
        ReadonlyArray<{index: number, position: number, duration: number, label: string}> => {
        const bounds = [position, ...chopBoundaries(position, duration, slices), position + duration]
        if (bounds.length < 3) {return []}
        return bounds.slice(0, -1).map((start, index) => ({
            index, position: start, duration: bounds[index + 1] - start,
            label: `Slice ${index + 1}`
        }))
    }
    // Pass 59: beat breaker - first 16th repeats across the bar, gain/velocity shaped
    export const StutterStep = 240
    export const stutterPlan = (duration: number):
        ReadonlyArray<{offset: number, gainDb: number, velocityScale: number}> => {
        const steps = Math.min(16, Math.floor(Math.min(duration, 3840) / StutterStep))
        if (steps < 2) {return []}
        return Array.from({length: steps}, (_, index) => ({
            offset: index * StutterStep,
            gainDb: index === 0 ? 0 : -6 + index * (6 / Math.max(1, steps - 1)),
            velocityScale: index === 0 ? 1 : 0.45 + 0.55 * index / Math.max(1, steps - 1)
        }))
    }
    // Pass 59: plain-language help topics for the ? overlays
    export const helpTopics: ReadonlyArray<readonly [string, string]> = [
        ["Play", "Keyboard, Pads and Fretboard all play the selected track. Tap low on a key or pad for loud, high for soft."],
        ["Sounds", "Library is the sound browser. Try feel words like warm, bright or worship, or tap a feel chip. Tap selects, Sample hears it, Add loads it."],
        ["Chop to pads", "Tap an audio region, then Tools > Chop to pads. A new Slices track plays each slice from the pads - the original region and the transport are untouched. Tap Slices off in Pads to go back to drums."],
        ["Make playable sampler", "Tap an audio region, then Tools > Make playable sampler. A new Sampler track plays that sound pitched across the keyboard, middle C is the original pitch."],
        ["Beat breaker", "Tap a region, then Tools > Beat breaker stutter. The first slice repeats across the first bar only, the rest of the region stays. Undo brings the original bar back."],
        ["Fretboard", "Tap any fret to play that string. Dots show notes in the song key, ringed notes are the root. Strum plays open strings low to high."],
        ["Steps + Morph", "Steps in the bottom bar opens the drum step sequencer. Morph in the bottom bar opens the Inspector at the Morph slider: left is intimate, right is big worship. Piano wood sits just above Morph - left cleaner, right more hammer and woody body."],
        ["Step sequencer", "Steps in the bottom bar (or Tools > Step sequencer): tap drum steps on/off, Velocity/Chance/Ratchet locks underneath, Swing, then Write steps makes a one-bar MIDI region on your drum track."],
        ["Big buttons + Follow", "Tools > Big buttons pins up to 6 big buttons that stay on screen. Follow sections loops each marked section, then moves on hands-free - good for playing along."],
        ["Favourites + History", "In Library, star sounds with the star button - favourites and recent sit on top, Sample previews, Add loads. Tools > Undo history lists named steps; tap one to jump back."],
        ["Preview, Sketch + Chords", "Library Sample previews in your song key and tempo. Sketch is one finger, always in key: across changes note, up is louder. Chords follows your section markers and highlights the suggested progression."],
        ["Lazy chop + Audio capture", "Tools > Lazy chop: play the loop and tap Chop point in time, then Make slices. Audio capture only turns the mic on after you tap Start listening, and Discard stops it straight away."],
        ["Safe to try", "Almost everything is one Undo step. Nothing here deletes your takes unless you tap a Delete tool."]
    ]
    // Pass 59: motion polish respects reduced-motion, one shared timing scale
    export const motionMs = (reducedMotion: boolean, kind: "panel" | "press" | "fade"): number =>
        reducedMotion ? 0 : kind === "panel" ? 240 : kind === "press" ? 90 : 160

    // Pass 60: standout upgrades
    export const captureLabel = (available: boolean): string =>
        available ? "● Keep that!" : "♥ Keep that"
    export const captureHint = (available: boolean): string => available
        ? "Tap Keep that - what you just played becomes a region."
        : "Play anything, no Record needed - Keep that lights up when there is something to keep."
    // Duplicate-and-vary: deterministic musical variation (seeded, testable)
    export type VaryNote = {position: number, pitch: number, velocity: number, duration: number}
    export const varyNotes = (notes: ReadonlyArray<VaryNote>, seed = 1): ReadonlyArray<VaryNote> => {
        let state = (seed * 2654435761) >>> 0
        const rand = (): number => {state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296}
        return notes.map((note, index) => ({
            position: Math.max(0, Math.round(note.position + (rand() - 0.5) * 36)),
            pitch: Math.min(127, Math.max(0, note.pitch + (index === notes.length - 1 && notes.length > 3 ? 12 : 0))),
            velocity: Math.min(1, Math.max(0.08, note.velocity * (0.82 + rand() * 0.36))),
            duration: Math.max(60, Math.round(note.duration * (0.9 + rand() * 0.2)))
        }))
    }
    // Morph slider: blend two macro snapshots A (dry/intimate) <-> B (big/worship)
    export type MacroSnapshot = Readonly<Record<string, number>>
    export const MorphA: MacroSnapshot = {tone: -0.3, body: 0.2, space: 0.08, echo: 0, punch: 0.15, warmth: 0.25, air: 0.1}
    export const MorphB: MacroSnapshot = {tone: 0.45, body: 0.5, space: 0.85, echo: 0.55, punch: 0.5, warmth: 0.45, air: 0.7}
    export const morphMacros = (t: number): Record<string, number> => {
        const clamped = Math.min(1, Math.max(0, t))
        return Object.fromEntries(Object.keys(MorphA).map(key =>
            [key, MorphA[key] + (MorphB[key] - MorphA[key]) * clamped]))
    }
    // Pass 72: Piano wood - clear control for hammer/body character.
    // 0 = cleaner/brighter, 0.5 = natural, 1 = woody artifacts forward.
    export const pianoWoodMacros = (amount: number): Record<string, number> => {
        const a = Math.min(1, Math.max(0, amount))
        return {tone: 0.25 - 0.55 * a, body: 0.1 + 0.5 * a,
            space: 0.25 + 0.35 * a, warmth: 0.15 + 0.65 * a}
    }
    // Pass 82: clean glyph icons everywhere, never emoji (reference look)
    export const instrumentIcon = (label: string): string => {
        const text = label.toLowerCase()
        if (/output|master/.test(text)) {return "◉"}
        if (/vocal|voice|choir|mic/.test(text)) {return "◎"}
        if (/drum|kit|808|perc/.test(text)) {return "⊞"}
        if (/piano|grand|keys|organ|rhodes|steinway|salamander/.test(text)) {return "♬"}
        if (/bass/.test(text)) {return "𝄢"}
        if (/guitar/.test(text)) {return "♯"}
        if (/string|violin|cello|viola/.test(text)) {return "∿"}
        if (/brass|trumpet|horn/.test(text)) {return "▷"}
        if (/pad|synth|surge|ob-x|bus|aux|reverb|delay|echo/.test(text)) {return "◐"}
        return "♪"
    }
    // Pass 82 usability/look ranked list, as testable decisions
    export const TransportOrder = ["record", "play", "stop"] as const
    export const CaptureHome = "bottom-right" as const
    export const regionLabelFontSize = (coarse: boolean): number => coarse ? 13 : 9
    export const regionFillAlpha = (coarse: boolean, selected: boolean): number =>
        coarse ? (selected ? 0.58 : 0.44) : (selected ? 0.32 : 0.24)
    export const playSurfaceHeightVh = 50
    export const primaryActionFor = (destination: string): string => ({
        tracks: "Play", play: "Play the keys", editor: "Tap to add a note",
        mixer: "Drag a fader", sound: "Open instrument", library: "Add",
        capture: "Keep that"
    } as Record<string, string>)[destination] ?? "Play"
    // Pass 83 designer look: Forest Studio + Warm Analog, both toned down.
    // Desaturated forest, warm cream/amber, walnut sparingly, tape motif.
    export const DesignTokens = {
        forestHue: 145, forestSaturation: 28, creamHue: 42, amberHue: 36,
        walnutHue: 28, tapeLinePx: 2, reelSeconds: 24, radiusRem: 1.1
    } as const
    export const emptyStateHint = (context: string): string => ({
        tracks: "No regions yet — tap Play, then play the keys. Keep that saves it.",
        editor: "No notes yet — tap the grid to add one, drag to move it.",
        library: "Tap an instrument to select it, then Add to load it.",
        mixer: "No tracks yet — add an instrument from Library first.",
        sound: "Select a track, then open its instrument here."
    } as Record<string, string>)[context] ?? "Tap Play to start."
    // Desk-knob centre detent for bipolar controls (Tone/Body/Pan)
    export const snapCentre = (value: number): number => Math.abs(value) < 0.04 ? 0 : value
    export type ChordFilter = "all" | "major" | "minor"
    export const chordVisible = (filter: ChordFilter, chordName: string): boolean =>
        filter === "all" || (filter === "minor" ? /m(?!aj)/.test(chordName) : !/m(?!aj)/.test(chordName))
    export const micMacros = (mic: string): Record<string, number> =>
        mic === "Room" ? {space: 0.75, tone: -0.15, body: 0.35, warmth: 0.4}
        : mic === "Overhead" ? {space: 0.5, tone: 0.25, body: 0.2, warmth: 0.25, air: 0.45}
        : {space: 0.25, tone: 0.05, body: 0.45, warmth: 0.55}
    // Momentary performance FX: hold to throw, release restores exactly
    export const PerformanceFx = [
        {key: "throw", label: "Echo Throw", macro: "echo", amount: 0.9},
        {key: "wash", label: "Reverb Wash", macro: "space", amount: 1},
        {key: "punch", label: "Punch Hit", macro: "punch", amount: 0.95},
        {key: "bright", label: "Bright Lift", macro: "air", amount: 0.95}
    ] as const
    export const perfFxRestore = (before: number): number => before
    // Resample: bounce what I hear - selected regions win, else cycle, else explain
    export const resampleSource = (selected: number, cycleEnabled: boolean): "selected" | "cycle" | "none" =>
        selected > 0 ? "selected" : cycleEnabled ? "cycle" : "none"
    // Starting-point cards: one tap, a song-shaped beginning, not a blank page
    export const StartingCards = [
        {name: "Piano Ballad", prompt: "Start with a chord progression", feel: "Warm · soft"},
        {name: "Worship", prompt: "Piano + pad in G, sing over it", feel: "Church · airy"},
        {name: "Beat", prompt: "Drums first, bass on top", feel: "Punchy · dark"},
        {name: "808 Beat", prompt: "808 kit + tuned bass line", feel: "Dark · punchy"},
        {name: "Capture Jam", prompt: "Just play - Keep that saves it", feel: "Warm · free"},
        {name: "Worship Pad", prompt: "Slow pad swells in D", feel: "Airy · cinematic"}
    ] as const

    // Pass 61: view-bar highlights are derived from real state, never remembered
    export type ViewBarState = {
        readonly screen: string, readonly editorVisible: boolean,
        readonly inspectorVisible: boolean, readonly keyboardVisible: boolean,
        readonly lastKeyboardKey: string, readonly tunerOpen: boolean,
        readonly takesOn: boolean, readonly captureAvailable: boolean,
        readonly stepsOpen?: boolean, readonly morphOpen?: boolean
    }
    export const validPlayMode = (value: string): string =>
        (PlayModes as ReadonlyArray<string>).includes(value) ? value : "keyboard"
    export const bendCent = (value: number): number => Math.max(-1, Math.min(1, value)) * 200
    export const PrimaryDestinations = ["tracks", "play", "editor", "mixer", "sound", "library", "capture"] as const
    export const PlayModes = ["keyboard", "pads", "fretboard", "chords", "sketch", "steps"] as const
    export const SoundTools = ["inspector", "morph", "tuner"] as const
    export const viewBarActive = (state: ViewBarState): Readonly<Record<string, boolean>> => ({
        play: state.keyboardVisible || state.stepsOpen === true,
        sound: state.inspectorVisible || state.tunerOpen || state.morphOpen === true,
        tracks: state.screen === "default" && !state.editorVisible && !state.inspectorVisible
            && !state.keyboardVisible && state.stepsOpen !== true && !state.tunerOpen,
        editor: state.editorVisible,
        inspector: state.inspectorVisible,
        mixer: state.screen === "mixer",
        keyboard: state.keyboardVisible && state.lastKeyboardKey === "keyboard",
        pads: state.keyboardVisible && state.lastKeyboardKey === "pads",
        fretboard: state.keyboardVisible && state.lastKeyboardKey === "fretboard",
        chords: state.keyboardVisible && state.lastKeyboardKey === "chords",
        sketch: state.keyboardVisible && state.lastKeyboardKey === "sketch",
        steps: state.stepsOpen === true,
        morph: state.morphOpen === true,
        tuner: state.tunerOpen,
        takes: state.takesOn,
        capture: state.captureAvailable
    })
    export const tunerLabel = (open: boolean): string => open ? "▼ Tuner" : "▲ Tuner"
    // Choosing a tool closes the list (Logic menu behaviour); repeatable
    // steppers and navigation stay open so Luke can tap them again.
    export const toolsListAction = (label: string): "close" | "stay" =>
        /more tools|fewer tools|region gain|group vol|prev|next|fade in/i.test(label) ? "stay" : "close"
    // Inspector grip: a full-height rail, clamped, double-tap toggles tall/default
    export const inspectorHeight = (height: number, viewport: number): number =>
        Math.round(Math.min(Math.max(220, viewport * 0.85), Math.max(220, height)))
    export const inspectorToggleHeight = (current: number, viewport: number): number =>
        inspectorHeight(current < viewport * 0.55 ? viewport * 0.72 : 340, viewport)
    // Beat breaker touches at most the first bar; the rest of the region is preserved
    export const stutterRange = (duration: number): {affected: number, preserved: number} => {
        const affected = Math.min(16, Math.floor(Math.min(duration, 3840) / StutterStep)) * StutterStep
        return {affected, preserved: Math.max(0, duration - affected)}
    }
    // Sampler-lite: where in the audio file a region actually plays from.
    // Seconds regions store waveformOffset+loopOffset in seconds; musical
    // regions convert the loop offset at the project tempo; warped regions
    // interpolate their warp markers (position ppqn -> file seconds).
    export type WarpPoint = {readonly position: number, readonly seconds: number}
    export const warpSecondsAt = (markers: ReadonlyArray<WarpPoint>, position: number): number => {
        if (markers.length === 0) {return 0}
        const sorted = markers.toSorted((left, right) => left.position - right.position)
        if (position <= sorted[0].position) {return sorted[0].seconds}
        const last = sorted[sorted.length - 1]
        if (position >= last.position) {return last.seconds}
        const index = sorted.findIndex(marker => marker.position >= position)
        const before = sorted[index - 1], after = sorted[index]
        const span = after.position - before.position
        return span <= 0 ? after.seconds
            : before.seconds + (after.seconds - before.seconds) * (position - before.position) / span
    }
    export const regionFileRange = (input: {
        readonly timeBase: string, readonly waveformOffset: number,
        readonly loopOffset: number, readonly loopOffsetSeconds: number,
        readonly durationSeconds: number, readonly fileSeconds: number,
        readonly warpMarkers: ReadonlyArray<WarpPoint>
    }): {start: number, end: number} => {
        const rawStart = input.warpMarkers.length >= 2
            ? warpSecondsAt(input.warpMarkers, input.loopOffset) + input.waveformOffset
            : input.timeBase === "seconds"
                ? input.waveformOffset + input.loopOffset
                : input.loopOffsetSeconds
        const start = Math.max(0, rawStart)
        const wantedEnd = start + Math.max(0.01, input.durationSeconds)
        const end = input.fileSeconds > start ? Math.min(wantedEnd, input.fileSeconds) : wantedEnd
        return {start, end: Math.max(end, start + 0.01)}
    }
    // One pitched zone (root C4, keys either side) or one zone per pad slice.
    export type SamplerZonePlan = {
        readonly label: string, readonly keyLow: number, readonly keyHigh: number,
        readonly rootKey: number, readonly startFrame: number, readonly endFrame: number,
        readonly oneShot: boolean
    }
    export const samplerZonePlan = (startSeconds: number, endSeconds: number,
                                    sampleRate: number, slices: number): ReadonlyArray<SamplerZonePlan> => {
        const rate = sampleRate > 0 ? sampleRate : 48000
        const start = Math.max(0, Math.round(startSeconds * rate))
        const end = Math.max(start + 1, Math.round(endSeconds * rate))
        if (slices <= 1) {
            return [{label: "Sampler", keyLow: 36, keyHigh: 84, rootKey: 60,
                startFrame: start, endFrame: end, oneShot: false}]
        }
        const count = Math.min(DrumPads.length, Math.max(2, Math.floor(slices)))
        return Array.from({length: count}, (_, index) => {
            const sliceStart = start + Math.round((end - start) * index / count)
            const sliceEnd = index === count - 1 ? end
                : start + Math.round((end - start) * (index + 1) / count)
            const pitch = DrumPads[index][1]
            return {label: `Slice ${index + 1}`, keyLow: pitch, keyHigh: pitch, rootKey: pitch,
                startFrame: sliceStart, endFrame: Math.max(sliceStart + 1, sliceEnd), oneShot: true}
        })
    }

    // Pass 62 Tier 2: step sequencer for drum tracks, p-locks-lite.
    // Edits become ordinary MIDI notes, so Logic export shows the same hits.
    export const StepRows: ReadonlyArray<readonly [string, number]> = [
        ["Kick", 36], ["Snare", 38], ["Clap", 39], ["Closed Hat", 42],
        ["Open Hat", 46], ["Low Tom", 45], ["Crash", 49], ["Ride", 51]
    ]
    export const StepCount = 16
    export const StepTicks = 240
    export type StepCell = {on: boolean, velocity: number, probability: number, ratchet: number}
    export type StepPattern = ReadonlyArray<ReadonlyArray<StepCell>>
    const stepCell = (on: boolean, velocity = 0.85): StepCell =>
        ({on, velocity, probability: 1, ratchet: 1})
    export const defaultStepPattern = (): Array<Array<StepCell>> => {
        const hits: Record<string, ReadonlyArray<number>> = {
            Kick: [0, 8, 10], Snare: [4, 12], Clap: [], "Closed Hat": [0, 2, 4, 6, 8, 10, 12, 14],
            "Open Hat": [14], "Low Tom": [], Crash: [0], Ride: []
        }
        return StepRows.map(([name]) => Array.from({length: StepCount}, (_, step) =>
            stepCell((hits[name] ?? []).includes(step), step % 4 === 0 ? 0.95 : 0.7)))
    }
    export const toggleStep = (pattern: StepPattern, row: number, step: number): Array<Array<StepCell>> =>
        pattern.map((cells, rowIndex) => cells.map((cell, stepIndex) =>
            rowIndex === row && stepIndex === step ? {...cell, on: !cell.on} : {...cell}))
    export const cycleStepLock = (pattern: StepPattern, row: number, step: number,
                                  lock: "velocity" | "probability" | "ratchet"): Array<Array<StepCell>> =>
        pattern.map((cells, rowIndex) => cells.map((cell, stepIndex) => {
            if (rowIndex !== row || stepIndex !== step) {return {...cell}}
            if (lock === "ratchet") {return {...cell, on: true, ratchet: cell.ratchet >= 3 ? 1 : cell.ratchet + 1}}
            if (lock === "probability") {
                const next = cell.probability >= 1 ? 0.75 : cell.probability >= 0.75 ? 0.5 : 1
                return {...cell, on: true, probability: next}
            }
            const next = cell.velocity >= 0.95 ? 0.45 : cell.velocity >= 0.7 ? 0.95 : 0.7
            return {...cell, on: true, velocity: next}
        }))
    const stepHash = (seed: number, row: number, step: number): number => {
        let state = (seed * 2654435761 + row * 40503 + step * 65599) >>> 0
        state = (state * 1664525 + 1013904223) >>> 0
        return state / 4294967296
    }
    export type StepNote = {position: number, pitch: number, velocity: number, duration: number}
    export const stepNotes = (pattern: StepPattern, swing = 0, seed = 1): ReadonlyArray<StepNote> => {
        const swingTicks = Math.round(Math.min(0.6, Math.max(0, swing)) * StepTicks * 0.5)
        const notes: Array<StepNote> = []
        pattern.forEach((cells, row) => cells.forEach((cell, step) => {
            if (!cell.on || stepHash(seed, row, step) >= cell.probability) {return}
            const ratchet = Math.min(3, Math.max(1, Math.floor(cell.ratchet)))
            const base = step * StepTicks + (step % 2 === 1 ? swingTicks : 0)
            for (let hit = 0; hit < ratchet; hit++) {
                notes.push({position: base + Math.round(hit * StepTicks / ratchet),
                    pitch: StepRows[row][1],
                    velocity: Math.min(1, Math.max(0.05, cell.velocity * (hit === 0 ? 1 : 0.75))),
                    duration: Math.max(30, Math.round(StepTicks / ratchet * 0.8))})
            }
        }))
        return notes.toSorted((left, right) => left.position - right.position || left.pitch - right.pitch)
    }
    export const stepCellLabel = (cell: StepCell): string => !cell.on ? ""
        : `${cell.ratchet > 1 ? `×${cell.ratchet}` : ""}${cell.probability < 1 ? `${Math.round(cell.probability * 100)}%` : ""}`

    // Undo history list: named steps, tap to jump (Cubasis-style forgiveness)
    export type HistoryEntry = {label: string, at: number}
    export const pushHistory = (entries: ReadonlyArray<HistoryEntry>, label: string,
                                at: number, cap = 50): ReadonlyArray<HistoryEntry> => {
        const clean = label.trim()
        if (clean.length === 0) {return entries}
        if (entries.length > 0 && entries[entries.length - 1].label === clean
            && at - entries[entries.length - 1].at < 1500) {return entries}
        return [...entries, {label: clean, at}].slice(-Math.max(1, cap))
    }
    export const historyJump = (current: number, target: number):
        {undo: number, redo: number} => ({
            undo: Math.max(0, current - target), redo: Math.max(0, target - current)
        })
    export const historyLabelForTool = (label: string): string =>
        label.replace(/^[^\p{L}\p{N}]+/u, "").trim() || "Edit"

    // Preview browser: favourites + recent first, tap previews, Load commits
    export const toggleFavourite = (favourites: ReadonlyArray<string>, name: string):
        ReadonlyArray<string> => favourites.includes(name)
            ? favourites.filter(entry => entry !== name) : [name, ...favourites]
    export const pushRecent = (recent: ReadonlyArray<string>, name: string, cap = 8):
        ReadonlyArray<string> => [name, ...recent.filter(entry => entry !== name)].slice(0, cap)
    export const rankBrowserNames = (names: ReadonlyArray<string>,
                                     favourites: ReadonlyArray<string>,
                                     recent: ReadonlyArray<string>): ReadonlyArray<string> => {
        const score = (name: string): number => favourites.includes(name) ? 0
            : recent.includes(name) ? 1 : 2
        return names.toSorted((left, right) => score(left) - score(right)
            || (score(left) === 1 ? recent.indexOf(left) - recent.indexOf(right) : 0)
            || left.localeCompare(right))
    }
    export const browserPreviewAction = (via: "tap" | "load" | "favourite"):
        "preview" | "commit" | "star" =>
        via === "load" ? "commit" : via === "favourite" ? "star" : "preview"

    // Custom big-button strip: pin 4-6, preset layouts per job (Loopy-lite)
    export const BigButtons = [
        {id: "steps", label: "▦ Steps"}, {id: "morph", label: "Morph"}, {id: "next-section", label: "Next section ▶"},
        {id: "prev-section", label: "◀ Section"}, {id: "takes", label: "Takes"},
        {id: "library", label: "Library"}, {id: "tuner", label: "Tuner"},
        {id: "pads", label: "Pads"}, {id: "keyboard", label: "Keyboard"},
        {id: "undo", label: "Undo"}, {id: "history", label: "History"}
    ] as const
    export type BigButtonId = typeof BigButtons[number]["id"]
    export const BigButtonLayouts: Record<string, ReadonlyArray<BigButtonId>> = {
        Writing: ["steps", "morph", "library", "keyboard"],
        "Playing Along": ["prev-section", "next-section", "morph", "tuner"],
        Recording: ["takes", "steps", "pads", "history"]
    }
    export const togglePinnedButton = (pinned: ReadonlyArray<string>, id: string, cap = 6):
        ReadonlyArray<string> => pinned.includes(id)
            ? pinned.filter(entry => entry !== id)
            : pinned.length >= cap ? pinned : [...pinned, id]
    export const bigButtonLabel = (id: string): string =>
        BigButtons.find(button => button.id === id)?.label ?? id

    // Follow-action-lite: after N repeats, next section / repeat / stop
    export type FollowAction = "next" | "repeat" | "stop"
    export const followDecision = (repeatsDone: number, repeatsWanted: number,
                                   action: FollowAction, isLastSection: boolean):
        "stay" | "advance" | "loop-section" | "stop" => {
        if (repeatsDone < Math.max(1, repeatsWanted)) {return "stay"}
        if (action === "repeat") {return "loop-section"}
        if (action === "stop" || isLastSection) {return "stop"}
        return "advance"
    }
    export const followCountdown = (sectionLabel: string, barsLeft: number,
                                    action: FollowAction): string => barsLeft <= 0
        ? action === "stop" ? `${sectionLabel} ends - stopping` : `${sectionLabel} → next section`
        : `${sectionLabel}: ${barsLeft} bar${barsLeft === 1 ? "" : "s"} left, then ${action}`

    // Track preset = whole sound: instrument + level/pan + macro snapshot
    export type TrackPreset = {
        name: string, instrument: string, volumeDb: number, pan: number,
        macros: Readonly<Record<string, number>>
    }
    export const clampTrackPreset = (preset: TrackPreset): TrackPreset => ({
        name: preset.name.trim() || preset.instrument || "My sound",
        instrument: preset.instrument,
        volumeDb: Math.min(6, Math.max(-30, preset.volumeDb)),
        pan: Math.min(1, Math.max(-1, preset.pan)),
        macros: Object.fromEntries(Object.entries(preset.macros)
            .map(([key, value]) => [key, Math.min(1, Math.max(-1, value))]))
    })
    export const upsertTrackPreset = (presets: ReadonlyArray<TrackPreset>,
                                      preset: TrackPreset): ReadonlyArray<TrackPreset> => {
        const clean = clampTrackPreset(preset)
        return [clean, ...presets.filter(entry => entry.name !== clean.name)].slice(0, 24)
    }
    export const trackPresetLabel = (preset: TrackPreset): string =>
        `${preset.name} · ${preset.instrument}`

    // One-sample pad (Alchemy-lite): freeze the middle grain, loop it, play polyphonically
    export type OneSamplePadPlan = {
        startFrame: number, endFrame: number, loopStart: number, loopEnd: number,
        rootKey: number, keyLow: number, keyHigh: number, oneShot: boolean
    }
    export const oneSamplePadPlan = (startSeconds: number, endSeconds: number,
                                     sampleRate: number): OneSamplePadPlan => {
        const rate = sampleRate > 0 ? sampleRate : 48000
        const start = Math.max(0, Math.round(startSeconds * rate))
        const end = Math.max(start + rate / 10, Math.round(endSeconds * rate))
        const length = end - start
        const grain = Math.max(Math.round(rate * 0.25), Math.round(length * 0.4))
        const loopStart = start + Math.max(0, Math.round((length - grain) / 2))
        const loopEnd = Math.min(end, loopStart + grain)
        return {startFrame: start, endFrame: end, loopStart,
            loopEnd: Math.max(loopStart + 1, loopEnd),
            rootKey: 60, keyLow: 36, keyHigh: 84, oneShot: false}
    }

    // Pass 65: preview in the song key and tempo, aligned to the next beat
    export type PreviewNote = {pitch: number, delayMs: number, velocity: number, holdMs: number}
    export const previewPhrase = (kind: "keys" | "drums" | "bass808", root: number,
                                  minor: boolean, bpm: number): ReadonlyArray<PreviewNote> => {
        const beat = 60000 / Math.min(240, Math.max(40, bpm > 0 ? bpm : 120))
        const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
        const degree = (step: number, octave = 0): number =>
            60 + ((root % 12) + 12) % 12 + scale[((step % 7) + 7) % 7]
            + Math.floor(step / 7) * 12 + octave * 12 - (root > 6 ? 12 : 0)
        if (kind === "drums") {
            return [[36, 0, 1], [42, 0.5, 0.55], [38, 1, 0.95], [42, 1.5, 0.5],
                [36, 2, 0.9], [42, 2.5, 0.55], [38, 3, 0.95], [49, 3.5, 0.8]]
                .map(([pitch, beats, velocity]) => ({pitch, delayMs: Math.round(beats * beat),
                    velocity, holdMs: Math.round(beat * 0.45)}))
        }
        if (kind === "bass808") {
            return [0, 0, 2, 4, 0].map((step, index) => ({
                pitch: degree(step, -2) + (index === 4 ? 12 : 0),
                delayMs: Math.round(index * beat * 0.5), velocity: index % 2 === 0 ? 0.95 : 0.82,
                holdMs: Math.round(beat * (index === 4 ? 1.4 : 0.8))}))
        }
        const chord = [0, 2, 4].map(step => ({pitch: degree(step, -1), delayMs: 0,
            velocity: 0.62, holdMs: Math.round(beat * 4)}))
        const melody = [4, 7, 6, 4].map((step, index) => ({pitch: degree(step),
            delayMs: Math.round(index * beat), velocity: 0.78 + index * 0.04,
            holdMs: Math.round(beat * (index === 3 ? 1.6 : 0.85))}))
        return [...chord, ...melody]
    }
    export const nextBeatDelayMs = (positionPpqn: number, bpm: number, playing: boolean): number => {
        if (!playing) {return 0}
        const beatPpqn = 960
        const intoBeat = ((positionPpqn % beatPpqn) + beatPpqn) % beatPpqn
        const remaining = intoBeat === 0 ? 0 : beatPpqn - intoBeat
        return Math.round(remaining / beatPpqn * 60000 / Math.min(240, Math.max(40, bpm > 0 ? bpm : 120)))
    }
    // Lazy chop: tap slice points by ear while it plays; clean, cap, map to pads
    export const lazyChopBoundaries = (startSeconds: number, endSeconds: number,
                                       tapsSeconds: ReadonlyArray<number>): ReadonlyArray<number> => {
        const duration = endSeconds - startSeconds
        if (duration < 0.24) {return []}
        const minGap = Math.max(0.08, duration / 24)
        const clean: Array<number> = []
        ;[...tapsSeconds].toSorted((left, right) => left - right).forEach(tap => {
            if (tap <= startSeconds + minGap || tap >= endSeconds - minGap) {return}
            if (clean.length > 0 && tap - clean[clean.length - 1] < minGap) {return}
            if (clean.length < DrumPads.length - 1) {clean.push(tap)}
        })
        return clean
    }
    export const lazyChopZonePlan = (startSeconds: number, endSeconds: number,
                                     tapsSeconds: ReadonlyArray<number>, sampleRate: number):
        ReadonlyArray<SamplerZonePlan> => {
        const bounds = [startSeconds, ...lazyChopBoundaries(startSeconds, endSeconds, tapsSeconds), endSeconds]
        if (bounds.length < 3) {return []}
        const rate = sampleRate > 0 ? sampleRate : 48000
        return bounds.slice(0, -1).map((start, index) => {
            const pitch = DrumPads[index][1]
            return {label: `Slice ${index + 1}`, keyLow: pitch, keyHigh: pitch, rootKey: pitch,
                startFrame: Math.round(start * rate),
                endFrame: Math.max(Math.round(start * rate) + 1, Math.round(bounds[index + 1] * rate)),
                oneShot: true}
        })
    }
    // Chord pads follow the section you are in: suggested progression per section
    export const sectionProgression = (label: string): ReadonlyArray<number> => {
        const name = label.toLowerCase()
        if (/pre/.test(name)) {return [4, 5, 6, 5]}
        if (/chorus|hook/.test(name)) {return [4, 1, 5, 6]}
        if (/bridge|middle/.test(name)) {return [6, 4, 1, 5]}
        if (/intro|outro|ending/.test(name)) {return [1, 5, 6, 4]}
        return [1, 6, 4, 5]
    }
    export const sectionAt = (sections: ReadonlyArray<Section>, position: number):
        {index: number, label: string, nextLabel: string, progression: ReadonlyArray<number>} => {
        if (sections.length === 0) {
            return {index: -1, label: "Song", nextLabel: "", progression: sectionProgression("")}
        }
        const found = sections.findIndex(section => position >= section.from && position < section.to)
        const index = found >= 0 ? found : position < sections[0].from ? 0 : sections.length - 1
        return {index, label: sections[index].label,
            nextLabel: sections[index + 1]?.label ?? "",
            progression: sectionProgression(sections[index].label)}
    }
    // One-finger in-key sketch: across = scale steps, up = louder/brighter
    export const sketchNote = (x: number, y: number, root: number, minor: boolean,
                               octaveShift = 0): {pitch: number, velocity: number, degree: number} => {
        const scale = minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11]
        const steps = 15
        const degree = Math.min(steps - 1, Math.max(0, Math.floor(Math.min(0.999, Math.max(0, x)) * steps)))
        const pitch = 60 + ((root % 12) + 12) % 12 - (root > 6 ? 12 : 0)
            + scale[degree % 7] + Math.floor(degree / 7) * 12 + octaveShift * 12
        const velocity = Math.min(1, Math.max(0.18, 1 - Math.min(1, Math.max(0, y)) * 0.82))
        return {pitch: Math.min(108, Math.max(36, pitch)), velocity, degree}
    }
    // Pass 67: a capture closed while mic permission is pending must never start
    export const captureMayStart = (closed: boolean, starting: boolean, recording: boolean): boolean =>
        !closed && !starting && !recording
    // Cancelling a preview must release notes already sounding, not just timers
    export const previewStopPitches = (sounding: ReadonlyArray<number>): ReadonlyArray<number> =>
        [...new Set(sounding)]
    // Edit audit: a drag is never a long-press delete, and tap-created notes stay in range
    export const longPressDeleteAllowed = (movedPx: number, activePointers: number): boolean =>
        movedPx <= 12 && activePointers === 1
    export const editorNotePulse = (pulse: number): number => Math.max(0, Math.round(pulse))
    export const editorNotePitch = (pitch: number): number => Math.min(127, Math.max(0, Math.round(pitch)))
    // Library audit: Add with nothing selected stays open; a second Add tap waits
    export const libraryApproveAction = (hasSelection: boolean, approving: boolean):
        "approve" | "select-first" | "wait" =>
        approving ? "wait" : hasSelection ? "approve" : "select-first"
    // Pass 68: first 10 seconds - one tap lands on a playable surface,
    // cycle on, Capture listening (MIDI capture is always-on in engine)
    export const startPlan = (focus: string): {surface: "keyboard" | "pads", action: string} =>
        /drum|808|beat/i.test(focus) ? {surface: "pads", action: "Play the pads"}
            : {surface: "keyboard", action: "Play the keys"}
    export const startAccents = [145, 160, 265, 18, 45, 195] as const
    // Audio capture is opt-in only: no mic until Luke taps, capped length, discard stops it
    export const audioCapturePlan = (optedIn: boolean, bpm: number, bars = 8):
        {allowed: boolean, maxSeconds: number, label: string} => {
        const safeBars = Math.min(16, Math.max(1, Math.floor(bars)))
        const maxSeconds = Math.round(safeBars * 4 * 60 / Math.min(240, Math.max(40, bpm > 0 ? bpm : 120)))
        return {allowed: optedIn, maxSeconds,
            label: optedIn ? `Listening for up to ${safeBars} bars - tap Keep or Discard`
                : "Audio capture is off - tap Start listening only when you want the mic on"}
    }
}
