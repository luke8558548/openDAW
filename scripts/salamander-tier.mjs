// Tablet DAW fork: builds the Salamander Grand instant tier at deploy time.
// Samples: Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0
// (https://creativecommons.org/licenses/by/3.0/), via the sfzinstruments
// mirror pinned below. No audio is committed to this repository; CI
// downloads the pinned FLACs, transcodes a 6-velocity-layer tier to Opus
// and writes it next to the built app under dist/salamander/.
import {execFile} from "node:child_process"
import {createHash} from "node:crypto"
import {mkdir, readFile, rename, stat, writeFile} from "node:fs/promises"
import {existsSync} from "node:fs"
import {join} from "node:path"
import {promisify} from "node:util"

const run = promisify(execFile)
const Commit = "3382bf9496bba2486f5ab0de55a264d1dfc38404"
const Source = `https://raw.githubusercontent.com/sfzinstruments/SalamanderGrandPiano/${Commit}/Samples`
const Layers = [2, 5, 8, 11, 14, 16]
const NoteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
const nameOf = midi => `${NoteNames[midi % 12]}${Math.floor(midi / 12) - 1}`
const roots = []
for (let midi = 21; midi <= 108; midi += 3) {roots.push(midi)}
const capOf = midi => midi <= 40 ? 18 : midi <= 72 ? 14 : 10

const outDir = process.argv[2] ?? "packages/app/studio/dist/salamander"
const cacheDir = process.argv[3] ?? ".salamander-cache"
await mkdir(outDir, {recursive: true})
await mkdir(cacheDir, {recursive: true})

const jobs = []
for (const root of roots) {
    for (const layer of Layers) {
        jobs.push({kind: "note", root, layer, source: `${nameOf(root)}v${layer}.flac`,
            file: `${nameOf(root).replace("#", "s")}v${layer}.opus`, cap: capOf(root), bitrate: "128k"})
    }
    jobs.push({kind: "release", root, layer: 0, source: `rel${root}.flac`,
        file: `rel${root}.opus`, cap: 3, bitrate: "96k", optional: true})
    jobs.push({kind: "resonance", root, layer: 0, source: `harmS${nameOf(root)}.flac`,
        file: `harm${nameOf(root).replace("#", "s")}.opus`, cap: 6, bitrate: "96k", optional: true})
}

const download = async job => {
    const cached = join(cacheDir, job.source)
    if (existsSync(cached) && (await stat(cached)).size > 0) {return cached}
    const response = await fetch(`${Source}/${encodeURIComponent(job.source)}`)
    if (!response.ok) {
        if (job.optional) {return null}
        throw new Error(`Download failed ${response.status}: ${job.source}`)
    }
    const bytes = Buffer.from(await response.arrayBuffer())
    const expected = Number(response.headers.get("content-length") ?? bytes.length)
    if (bytes.length !== expected || bytes.length === 0) {
        throw new Error(`Download incomplete: ${job.source} ${bytes.length} of ${expected} bytes`)
    }
    await writeFile(`${cached}.part`, bytes)
    await rename(`${cached}.part`, cached)
    return cached
}

const transcode = async (job, source) => {
    const target = join(outDir, job.file)
    if (!existsSync(target)) {
        const fadeStart = Math.max(0, job.cap - 1.5)
        await run("ffmpeg", ["-v", "error", "-y", "-i", source, "-t", String(job.cap),
            "-af", `afade=t=out:st=${fadeStart}:d=1.5`, "-ac", "2", "-ar", "48000",
            "-c:a", "libopus", "-b:a", job.bitrate, target])
    }
    const {size} = await stat(target)
    const {stdout} = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration",
        "-of", "csv=p=0", target])
    return {...job, bytes: size, duration: Math.round(Number(stdout) * 100) / 100,
        sha256: createHash("sha256").update(await readFile(target)).digest("hex")}
}

const files = []
const queue = [...jobs]
const workers = Array.from({length: 6}, async () => {
    while (queue.length > 0) {
        const job = queue.shift()
        const source = await download(job)
        if (source === null) {
            console.warn(`skipping missing optional sample ${job.source}`)
            continue
        }
        files.push(await transcode(job, source))
        console.log(`${job.file} (${files.length}/${jobs.length})`)
    }
})
await Promise.all(workers)
files.sort((left, right) => left.root - right.root || left.kind.localeCompare(right.kind) || left.layer - right.layer)
const manifest = {
    name: "Salamander Grand Piano",
    credit: "Salamander Grand Piano V3 by Alexander Holm, Yamaha C5",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    source: `https://github.com/sfzinstruments/SalamanderGrandPiano/tree/${Commit}`,
    layers: Layers,
    roots,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files: files.map(({kind, root, layer, file, bytes, duration, sha256}) =>
        ({kind, root, layer, file, bytes, duration, sha256}))
}
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 1))
await writeFile(join(outDir, "CREDITS.txt"),
    `Salamander Grand Piano V3 by Alexander Holm (Yamaha C5 grand piano)\n` +
    `Licensed under Creative Commons Attribution 3.0 Unported (CC BY 3.0):\n` +
    `https://creativecommons.org/licenses/by/3.0/\n` +
    `Source samples: ${manifest.source}\n` +
    `This tier is a transcoded subset (6 of 16 velocity layers, Opus) made for Tablet DAW.\n`)
console.log(`Salamander tier: ${files.length} files, ${(manifest.totalBytes / 1048576).toFixed(1)} MiB`)
