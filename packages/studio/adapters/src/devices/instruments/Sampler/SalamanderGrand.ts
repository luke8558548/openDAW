import {int, isDefined} from "@opendaw/lib-std"
import {SamplerImport} from "./SamplerImport"

// Tablet DAW fork: Salamander Grand Piano V3 by Alexander Holm (Yamaha C5), CC BY 3.0.
// The instant tier is built at deploy time by scripts/salamander-tier.mjs: 30 roots a
// minor third apart, velocity layers 2/5/8/11/14/16 of 16, hammer-noise releases and string
// resonance on key release. This module turns the tier manifest into sampler zones.
export namespace SalamanderGrand {
    export type FileKind = "note" | "release" | "resonance"
    export type TierFile = {
        readonly kind: FileKind
        readonly root: int
        readonly layer: int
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
    export const Name = "Salamander Grand Piano"
    export const Credit = "Salamander Grand Piano V3 by Alexander Holm (Yamaha C5), CC BY 3.0"
    export const ManifestUrl = "/salamander/manifest.json"
    export const FileUrl = (file: string): string => `/salamander/${file}`
    // the medium layer loads first so the whole keyboard plays before the full tier lands
    export const FirstLayer = 8
    const VelocityRanges: ReadonlyArray<readonly [int, int, int, number]> = [
        [2, 1, 21, 9.0], [5, 22, 42, 6.0], [8, 43, 63, 3.0], [11, 64, 84, 0.0], [14, 85, 106, -2.0], [16, 107, 127, -4.0]
    ]
    const keyRangeOf = (root: int, roots: ReadonlyArray<int>): readonly [int, int] => {
        const index = roots.indexOf(root)
        const low = index <= 0 ? 21 : Math.floor((roots[index - 1] + root) / 2) + 1
        const high = index >= roots.length - 1 ? 108 : Math.floor((root + roots[index + 1]) / 2)
        return [low, high]
    }
    // files in load order: medium layer middle-out, then soft, loud, releases, resonance
    export const loadOrder = (manifest: Manifest): ReadonlyArray<TierFile> => {
        const middleOut = (files: ReadonlyArray<TierFile>): ReadonlyArray<TierFile> =>
            [...files].sort((left, right) => Math.abs(left.root - 60) - Math.abs(right.root - 60))
        const notes = (layer: int): ReadonlyArray<TierFile> =>
            middleOut(manifest.files.filter(file => file.kind === "note" && file.layer === layer))
        return [
            ...notes(FirstLayer), ...notes(11), ...notes(5), ...notes(14), ...notes(2), ...notes(16),
            ...manifest.files.filter(file => file.kind === "release"),
            ...manifest.files.filter(file => file.kind === "resonance")
        ]
    }
    // zones for the files loaded so far; a partial set still covers the keys it has
    export const instrument = (manifest: Manifest, loaded: ReadonlySet<string>): SamplerImport.Instrument => {
        const roots = [...new Set(manifest.files.filter(file => file.kind === "note").map(file => file.root))]
            .sort((left, right) => left - right)
        const ordered = loadOrder(manifest)
        const indexOf = new Map(ordered.map((file, index) => [file.file, index]))
        const zones: Array<SamplerImport.Zone> = []
        const layersOf = (root: int): int => ordered
            .filter(file => file.kind === "note" && file.root === root && loaded.has(file.file)).length
        ordered.forEach(file => {
            if (!loaded.has(file.file)) {return}
            const [keyLow, keyHigh] = keyRangeOf(file.root, roots)
            const range = VelocityRanges.find(([layer]) => layer === file.layer)
            const alone = file.kind === "note" && layersOf(file.root) === 1
            zones.push({
                sample: indexOf.get(file.file) ?? 0,
                group: file.kind === "note" ? 0 : 1,
                keyLow, keyHigh,
                velocityLow: file.kind === "note" && isDefined(range) && !alone ? range[1] : 1,
                velocityHigh: file.kind === "note" && isDefined(range) && !alone ? range[2] : 127,
                rootKey: file.root, transpose: 0, tune: 0, keyTrack: 1,
                gain: file.kind === "release" ? -18.0 : file.kind === "resonance" ? 0.0 : (range?.[3] ?? 0.0),
                panning: 0, sequence: 1, reverse: false, oneShot: file.kind !== "note",
                sampleStart: 0, sampleEnd: undefined, loopMode: 0, loopStart: 0, loopEnd: undefined,
                loopAlternate: false
            })
        })
        return {
            name: Name,
            groups: [
                {label: "Keys", roundRobin: 0, choke: 0, trigger: 0},
                {label: "Release", roundRobin: 0, choke: 0, trigger: 1}
            ],
            zones,
            envelope: {delay: 0, attack: 0.001, hold: 0, decay: 8.0, sustain: 1.0, release: 4.5},
            filter: undefined
        }
    }
}
