import {int} from "@opendaw/lib-std"
import {SamplerImport} from "./SamplerImport"

// Tablet DAW fork: Hero 808, synthesized in-project (scripts/hero808-tier.mjs), CC0.
// One tier, two instruments: GM pad kit and chromatic tuned bass (notes 29-53).
export namespace Hero808 {
    export type Kind = "kit" | "bass"
    export type TierFile = {
        readonly kind: Kind
        readonly piece: string
        readonly note: int
        readonly layer: int
        readonly rr: int
        readonly flavour: string
        readonly decay: string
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
    export const KitName = "Hero 808 Kit"
    export const BassName = "Hero 808 Bass"
    export const Credit = "Synthesized in-project for Tablet DAW, CC0. " +
        "808-style drums; not affiliated with or endorsed by Roland"
    export const ManifestUrl = "/hero808/manifest.json"
    export const FileUrl = (file: string): string => `/hero808/${file}`
    // the bass defaults to the saturated long flavour so the note reads on tablet speakers
    export const BassFlavour = "saturated"
    export const BassDecay = "long"
    const VelocityRanges: ReadonlyArray<readonly [int, int, number]> = [[1, 52, 4.0], [53, 96, 2.0], [97, 127, 0.0]]
    const HatPieces: ReadonlyArray<string> = ["closed-hat", "pedal-hat", "open-hat"]
    const CorePieces: ReadonlyArray<string> = ["kick", "kick-punch", "snare", "clap", "closed-hat", "open-hat", "cowbell"]
    const filesOf = (manifest: Manifest, kind: Kind): ReadonlyArray<TierFile> =>
        manifest.files.filter(file => file.kind === kind
            && (kind === "kit" || (file.flavour === BassFlavour && file.decay === BassDecay)))
    // core pads at the middle layer first, so the kit grooves before the rest lands
    export const loadOrder = (manifest: Manifest, kind: Kind): ReadonlyArray<TierFile> => {
        const rank = (file: TierFile): int => kind === "bass" ? 0
            : CorePieces.includes(file.piece) && file.layer === 1 && file.rr === 1 ? 0
            : file.layer === 1 ? 1 : 2
        return [...filesOf(manifest, kind)].sort((left, right) =>
            rank(left) - rank(right) || left.note - right.note || left.layer - right.layer || left.rr - right.rr)
    }
    export const totalBytes = (manifest: Manifest, kind: Kind): int =>
        filesOf(manifest, kind).reduce((sum, file) => sum + file.bytes, 0)
    export const instrument = (manifest: Manifest, loaded: ReadonlySet<string>,
                               kind: Kind): SamplerImport.Instrument => {
        const ordered = loadOrder(manifest, kind)
        const indexOf = new Map(ordered.map((file, index) => [file.file, index]))
        const pieces = [...new Set(ordered.map(file => file.piece))]
        const groups: Array<SamplerImport.Group> = pieces.map(piece => ({
            label: piece,
            roundRobin: kind === "kit" ? 1 : 0,
            // hats choke each other; the bass is one mono group so a new note cuts the tail
            choke: kind === "bass" || HatPieces.includes(piece) ? 1 : 0,
            trigger: 0
        }))
        const zones: Array<SamplerImport.Zone> = []
        ordered.forEach(file => {
            if (!loaded.has(file.file)) {return}
            const range = VelocityRanges[file.layer] ?? VelocityRanges[1]
            const alone = ordered.filter(entry => entry.piece === file.piece
                && entry.note === file.note && loaded.has(entry.file))
                .every(entry => entry.layer === file.layer)
            zones.push({
                sample: indexOf.get(file.file) ?? 0,
                group: pieces.indexOf(file.piece),
                keyLow: file.note, keyHigh: file.note,
                velocityLow: alone || kind === "bass" ? 1 : range[0],
                velocityHigh: alone || kind === "bass" ? 127 : range[1],
                rootKey: file.note, transpose: 0, tune: 0, keyTrack: 0,
                gain: kind === "bass" ? 0.0 : range[2],
                panning: 0, sequence: file.rr, reverse: false,
                oneShot: kind === "kit",
                sampleStart: 0, sampleEnd: undefined, loopMode: 0, loopStart: 0, loopEnd: undefined,
                loopAlternate: false
            })
        })
        return {
            name: kind === "kit" ? KitName : BassName, groups, zones,
            envelope: {delay: 0, attack: 0.001, hold: 0, decay: 8.0, sustain: 1.0,
                release: kind === "bass" ? 0.06 : 0.1},
            filter: undefined
        }
    }
}
