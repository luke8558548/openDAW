import {int} from "@opendaw/lib-std"
import {SamplerImport} from "./SamplerImport"

// Tablet DAW fork: Big Rusty Drums by Karoryfer, CC0. Tier built at deploy time by
// scripts/drums-tier.mjs: close mics, 3 velocity layers, round-robins, GM pad notes.
export namespace HeroDrums {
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
    export const Name = "Big Rusty Drums"
    export const Credit = "Big Rusty Drums by Karoryfer, CC0"
    export const ManifestUrl = "/drums/manifest.json"
    export const FileUrl = (file: string): string => `/drums/${file}`
    const VelocityRanges: ReadonlyArray<readonly [int, int, number]> = [[1, 46, 4.0], [47, 94, 2.0], [95, 127, 0.0]]
    const HatPieces: ReadonlyArray<string> = ["closed-hat", "pedal-hat", "open-hat"]
    // kick, snare and hats first so the kit grooves before toms and cymbals land
    export const loadOrder = (manifest: Manifest): ReadonlyArray<TierFile> => {
        const rank = (file: TierFile): int =>
            ["kick", "snare", "closed-hat", "open-hat"].includes(file.piece) ? 0 : 1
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
            const range = VelocityRanges[file.layer] ?? VelocityRanges[1]
            const alone = ordered.filter(entry => entry.piece === file.piece && loaded.has(entry.file))
                .every(entry => entry.layer === file.layer)
            zones.push({
                sample: indexOf.get(file.file) ?? 0,
                group: pieces.indexOf(file.piece),
                keyLow: file.note, keyHigh: file.note,
                velocityLow: alone ? 1 : range[0], velocityHigh: alone ? 127 : range[1],
                rootKey: file.note, transpose: 0, tune: 0, keyTrack: 0,
                gain: range[2], panning: 0, sequence: file.rr, reverse: false, oneShot: true,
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
