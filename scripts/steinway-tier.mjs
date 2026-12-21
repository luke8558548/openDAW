// Tablet DAW fork: builds the Steinway B instant tier at deploy time.
// Samples: Grand Piano, Steinway B from the Versilian Community Sample
// Library (VCSL) by Versilian Studios, CC0, pinned below. No audio is
// committed; CI downloads the close-mic NoSus WAVs (42 whole-tone roots,
// velocity layers vl2/vl3/vl4) plus key-release samples, transcodes to
// Opus and writes dist/steinway/ next to the built app. The source layers
// are peak-normalized, so the adapter applies a velocity-curve gain spread.
import {execFile} from "node:child_process"
import {createHash} from "node:crypto"
import {mkdir, readFile, rename, stat, writeFile} from "node:fs/promises"
import {existsSync} from "node:fs"
import {join} from "node:path"
import {promisify} from "node:util"

const run = promisify(execFile)
const Commit = "c1ea7bcc3c7309650ab0da9d15c9cd1fbc4a4c7e"
const Source = `https://raw.githubusercontent.com/sgossner/VCSL/${Commit}` +
    "/Chordophones/Zithers/Grand%20Piano%2C%20Steinway%20B"
const Layers = [2, 3, 4]
const NoteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
const nameOf = midi => `${NoteNames[midi % 12]}${Math.floor(midi / 12) - 1}`
const roots = []
for (let midi = 22; midi <= 104; midi += 2) {roots.push(midi)}
const capOf = midi => midi <= 40 ? 18 : midi <= 72 ? 14 : 10

const outDir = process.argv[2] ?? "packages/app/studio/dist/steinway"
const cacheDir = process.argv[3] ?? ".steinway-cache"
await mkdir(outDir, {recursive: true})
await mkdir(cacheDir, {recursive: true})

const jobs = []
for (const root of roots) {
    for (const layer of Layers) {
        jobs.push({kind: "note", root, layer,
            source: `NoSus/JHPiano_NoSus_Close_${nameOf(root)}_vl${layer}_rr1.wav`,
            file: `${nameOf(root).replace("#", "s")}v${layer}.opus`, cap: capOf(root), bitrate: "128k"})
    }
    if (root <= 86) {
        jobs.push({kind: "release", root, layer: 0,
            source: `Rel/JHPiano_NoSusRel_Close_${nameOf(root)}_vl3_rr1.wav`,
            file: `rel${root}.opus`, cap: 3, bitrate: "96k"})
    }
}

const download = async job => {
    const cached = join(cacheDir, job.source.split("/").pop())
    if (existsSync(cached) && (await stat(cached)).size > 0) {return cached}
    const response = await fetch(`${Source}/${job.source.split("/").map(encodeURIComponent).join("/")}`)
    if (!response.ok) {throw new Error(`Download failed ${response.status}: ${job.source}`)}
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
    const {stderr: levels} = await run("ffmpeg", ["-i", target, "-af", "volumedetect", "-f", "null", "-"])
        .catch(error => ({stderr: String(error.stderr ?? "")}))
    const peak = /max_volume:\s*(-?[\d.]+) dB/.exec(levels)?.[1]
    const mean = /mean_volume:\s*(-?[\d.]+) dB/.exec(levels)?.[1]
    return {...job, bytes: size, duration: Math.round(Number(stdout) * 100) / 100,
        peakDb: peak === undefined ? null : Number(peak),
        meanDb: mean === undefined ? null : Number(mean),
        sha256: createHash("sha256").update(await readFile(target)).digest("hex")}
}

const files = []
const queue = [...jobs]
const workers = Array.from({length: 6}, async () => {
    while (queue.length > 0) {
        const job = queue.shift()
        files.push(await transcode(job, await download(job)))
        console.log(`${job.file} (${files.length}/${jobs.length})`)
    }
})
await Promise.all(workers)
files.sort((left, right) => left.root - right.root || left.kind.localeCompare(right.kind) || left.layer - right.layer)
// release samples are faint damper noise (median peak near -44 dB); notes must speak
const silent = files.filter(file => file.kind === "note" && (file.peakDb === null || file.peakDb < -40))
if (silent.length > 0) {throw new Error(`Silent or near-silent samples: ${silent.map(file => file.file).join(", ")}`)}
const manifest = {
    name: "Steinway B Grand Piano",
    credit: "Grand Piano, Steinway B from VCSL by Versilian Studios",
    license: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    source: `https://github.com/sgossner/VCSL/tree/${Commit}`,
    layers: Layers,
    roots,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files: files.map(({kind, root, layer, file, bytes, duration, peakDb, meanDb, sha256}) =>
        ({kind, root, layer, file, bytes, duration, peakDb, meanDb, sha256}))
}
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 1))
await writeFile(join(outDir, "CREDITS.txt"),
    `Grand Piano, Steinway B from the Versilian Community Sample Library (VCSL)\n` +
    `by Versilian Studios\nLicensed under CC0 (public domain):\n` +
    `https://creativecommons.org/publicdomain/zero/1.0/\nSource samples: ${manifest.source}\n` +
    `This tier is a transcoded close-mic subset (NoSus, 3 velocity layers, Opus) made for Tablet DAW.\n`)
console.log(`Steinway tier: ${files.length} files, ${(manifest.totalBytes / 1048576).toFixed(1)} MiB`)
