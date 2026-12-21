import {int} from "@opendaw/lib-std"
import {SamplerImport} from "./SamplerImport"

// Tablet DAW fork: Virtuosity Drums by Versilian Studios / Karoryfer, CC0, played by
// Austin McMahon. Tier built at deploy time by scripts/jazz-drums-tier.mjs: overheads
// plus kick/snare close mics, 4 velocity layers, round-robins, GM pad notes. Some
// pieces only have 3 recorded bands, so present layers expand to cover the gaps.
export namespace JazzDrums {
    export type TierFile = {
        readonly piece: string
        readonly note: int
        readonly layer: int
        readonly rr: int
        readonly file: string
        readonly bytes: int
    }
    export type Manifest = {
        readonly name: string
        readonly credit: string
        readonly license: string
        readonly totalBytes: int
        readonly files: ReadonlyArray<TierFile>
    }
    export const Name = "Virtuosity Jazz Drums"
    export const Credit = "Virtuosity Drums by Versilian Studios / Karoryfer, played by Austin McMahon, CC0"
    export const ManifestUrl = "/jazz-drums/manifest.json"
    export const FileUrl = (file: string): string => `/jazz-drums/${file}`
    // wave-recorded hits span ~20 dB peak from soft to loud; gains halve that spread
    const LayerLows: ReadonlyArray<int> = [1, 32, 64, 96]
    const LayerGains: ReadonlyArray<number> = [7.0, 4.0, 1.0, -2.0]
    // overhead balance trims from the tier audition: pedal hat and crashes sit far back
    const PieceTrims: Readonly<Record<string, number>> = {
        "pedal-hat": 8.0, "crash": 5.0, "sizzle-crash": 5.0, "tambourine": 6.0,
        "ride": 3.0, "ride-bell": 3.0, "mid-tom": 3.0, "flat-ride": 2.0, "cowbell": 2.0
    }
    const HatPieces: ReadonlyArray<string> = ["closed-hat", "pedal-hat", "open-hat"]
    const CorePieces: ReadonlyArray<string> = ["kick", "snare", "closed-hat", "open-hat", "ride"]
    // kick, snare, hats and ride first so the kit grooves before toms and crashes land
    export const loadOrder = (manifest: Manifest): ReadonlyArray<TierFile> => {
        const rank = (file: TierFile): int => CorePieces.includes(file.piece) ? 0 : 1
        return [...manifest.files].sort((left, right) =>
            rank(left) - rank(right) || left.note - right.note || left.layer - right.layer || left.rr - right.rr)
    }
    export const instrument = (manifest: Manifest, loaded: ReadonlySet<string>): SamplerImport.Instrument => {
        const ordered = loadOrder(manifest)
        const indexOf = new Map(ordered.map((file, index) => [file.file, index]))
        const pieces = [...new Set(ordered.map(file => file.piece))]
        const groups: Array<SamplerImport.Group> = pieces.map(piece => ({
            label: piece, roundRobin: 1, choke: HatPieces.includes(piece) ? 1 : 0, trigger: 0
        }))
        const zones: Array<SamplerImport.Zone> = []
        ordered.forEach(file => {
            if (!loaded.has(file.file)) {return}
            const present = [...new Set(ordered
                .filter(entry => entry.piece === file.piece && loaded.has(entry.file))
                .map(entry => entry.layer))].sort((left, right) => left - right)
            const alone = present.length === 1
            const next = present[present.indexOf(file.layer) + 1]
            zones.push({
                sample: indexOf.get(file.file) ?? 0,
                group: pieces.indexOf(file.piece),
                keyLow: file.note, keyHigh: file.note,
                velocityLow: alone ? 1 : LayerLows[file.layer],
                velocityHigh: alone || next === undefined ? 127 : LayerLows[next] - 1,
                rootKey: file.note, transpose: 0, tune: 0, keyTrack: 0,
                gain: (PieceTrims[file.piece] ?? 0.0) + (alone ? LayerGains[2] : LayerGains[file.layer]),
                panning: 0, sequence: file.rr, reverse: false, oneShot: true,
                sampleStart: 0, sampleEnd: undefined, loopMode: 0, loopStart: 0, loopEnd: undefined,
                loopAlternate: false
            })
        })
        return {
            name: Name, groups, zones,
            envelope: {delay: 0, attack: 0.001, hold: 0, decay: 8.0, sustain: 1.0, release: 0.1},
            filter: undefined
        }
    }
}
