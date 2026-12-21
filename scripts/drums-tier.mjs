// Tablet DAW fork: builds the Hero Drums instant tier at deploy time.
// Samples: Big Rusty Drums by Karoryfer, CC0, via the sfzinstruments mirror
// pinned below. No audio is committed; CI reads the close-mic SFZ mappings,
// picks soft/mid/loud velocity groups with round-robins, transcodes to Opus
// and writes dist/drums/ next to the built app.
import {execFile} from "node:child_process"
import {createHash} from "node:crypto"
import {mkdir, readFile, rename, stat, writeFile} from "node:fs/promises"
import {existsSync} from "node:fs"
import {basename, join} from "node:path"
import {promisify} from "node:util"

const run = promisify(execFile)
const Commit = "f07ce00df34a46b6b08375be56fe116cf15782bc"
const Source = `https://raw.githubusercontent.com/sfzinstruments/karoryfer.big-rusty-drums/${Commit}`
// piece, GM note, close-mic mapping, length cap seconds, round-robins per layer
const Pieces = [
    ["kick", 36, "Programs/mappings/kick_24/k_kick.sfz", 2.5, 2],
    ["sidestick", 37, "Programs/mappings/snare_14/sn_ss_top.sfz", 1.5, 2],
    ["snare", 38, "Programs/mappings/snare_14/sn_center_top.sfz", 2.5, 4],
    ["closed-hat", 42, "Programs/mappings/hihat_14/ht_cl_cl.sfz", 1.0, 4],
    ["pedal-hat", 44, "Programs/mappings/hihat_14/ht_chik_cl.sfz", 1.0, 2],
    ["low-tom", 45, "Programs/mappings/tom_18/tom_18_cl.sfz", 2.5, 2],
    ["open-hat", 46, "Programs/mappings/hihat_14/ht_open_cl.sfz", 3.0, 2],
    ["mid-tom", 47, "Programs/mappings/tom_15/tom_15_cl.sfz", 2.5, 2],
    ["crash", 49, "Programs/mappings/crash_17/cr_cl.sfz", 6.0, 2],
    ["high-tom", 50, "Programs/mappings/tom_14/tom_14_cl.sfz", 2.5, 2],
    ["ride", 51, "Programs/mappings/ride_22/rd_cl.sfz", 6.0, 2],
    ["ride-bell", 53, "Programs/mappings/ride_22/rd_bl_cl.sfz", 6.0, 2]
]
const LayerTargets = [32, 80, 127]

const outDir = process.argv[2] ?? "packages/app/studio/dist/drums"
const cacheDir = process.argv[3] ?? ".drums-cache"
await mkdir(outDir, {recursive: true})
await mkdir(cacheDir, {recursive: true})

const fetchText = async path => {
    const response = await fetch(`${Source}/${path}`)
    if (!response.ok) {throw new Error(`Mapping download failed ${response.status}: ${path}`)}
    return response.text()
}
// SFZ groups carry lovel/hivel; regions under them carry sample= and seq_position=
const parseMapping = text => {
    const groups = []
    let group = null
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.replace(/\/\/.*$/, "").trim()
        if (line === "<group>") {group = {lovel: 1, hivel: 127, samples: []}; groups.push(group)}
        else if (line === "<region>") {group?.samples.push({sample: "", sequence: 1})}
        else if (group !== null && line.startsWith("lovel=")) {group.lovel = Number(line.slice(6))}
        else if (group !== null && line.startsWith("hivel=")) {group.hivel = Number(line.slice(6))}
        else if (group !== null && line.startsWith("sample=") && group.samples.length > 0) {
            group.samples[group.samples.length - 1].sample = line.slice(7).trim()
        } else if (group !== null && line.startsWith("seq_position=") && group.samples.length > 0) {
            group.samples[group.samples.length - 1].sequence = Number(line.slice(13))
        }
    }
    return groups.filter(entry => entry.samples.some(sample => sample.sample.length > 0))
}

const jobs = []
for (const [piece, note, mapping, cap, roundRobins] of Pieces) {
    const groups = parseMapping(await fetchText(mapping))
    if (groups.length === 0) {throw new Error(`No regions parsed: ${mapping}`)}
    LayerTargets.forEach((target, layer) => {
        const group = groups.find(entry => target >= entry.lovel && target <= entry.hivel) ?? groups[groups.length - 1]
        const samples = group.samples.filter(sample => sample.sample.length > 0)
            .sort((left, right) => left.sequence - right.sequence).slice(0, roundRobins)
        samples.forEach((sample, index) => {
            const sourcePath = sample.sample.replace(/^\.\.\//, "")
            jobs.push({piece, note, layer, rr: index + 1, sourcePath,
                file: `${piece}-l${layer}-rr${index + 1}.opus`, cap, bitrate: "112k"})
        })
    })
    console.log(`${piece}: ${groups.length} velocity groups in ${basename(mapping)}`)
}

const download = async job => {
    const cached = join(cacheDir, basename(job.sourcePath))
    if (existsSync(cached) && (await stat(cached)).size > 0) {return cached}
    const response = await fetch(`${Source}/${job.sourcePath.split("/").map(encodeURIComponent).join("/")}`)
    if (!response.ok) {throw new Error(`Download failed ${response.status}: ${job.sourcePath}`)}
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length === 0) {throw new Error(`Download empty: ${job.sourcePath}`)}
    await writeFile(`${cached}.part`, bytes)
    await rename(`${cached}.part`, cached)
    return cached
}
const transcode = async (job, source) => {
    const target = join(outDir, job.file)
    if (!existsSync(target)) {
        const fadeStart = Math.max(0, job.cap - 0.4)
        await run("ffmpeg", ["-v", "error", "-y", "-i", source, "-t", String(job.cap),
            "-af", `afade=t=out:st=${fadeStart}:d=0.4`, "-ac", "2", "-ar", "48000",
            "-c:a", "libopus", "-b:a", job.bitrate, target])
    }
    const {size} = await stat(target)
    const {stdout} = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration",
        "-of", "csv=p=0", target])
    const {stderr: levels} = await run("ffmpeg", ["-i", target, "-af", "volumedetect", "-f", "null", "-"])
        .catch(error => ({stderr: String(error.stderr ?? "")}))
    const peak = /max_volume:\s*(-?[\d.]+) dB/.exec(levels)?.[1]
    return {...job, bytes: size, duration: Math.round(Number(stdout) * 100) / 100,
        peakDb: peak === undefined ? null : Number(peak),
        sha256: createHash("sha256").update(await readFile(target)).digest("hex")}
}
const files = []
const queue = [...jobs]
await Promise.all(Array.from({length: 6}, async () => {
    while (queue.length > 0) {
        const job = queue.shift()
        files.push(await transcode(job, await download(job)))
        console.log(`${job.file} (${files.length}/${jobs.length})`)
    }
}))
files.sort((left, right) => left.note - right.note || left.layer - right.layer || left.rr - right.rr)
const silent = files.filter(file => file.peakDb === null || file.peakDb < -40)
if (silent.length > 0) {throw new Error(`Silent or near-silent samples: ${silent.map(file => file.file).join(", ")}`)}
const manifest = {
    name: "Big Rusty Drums",
    credit: "Big Rusty Drums by Karoryfer",
    license: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    source: `https://github.com/sfzinstruments/karoryfer.big-rusty-drums/tree/${Commit}`,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files: files.map(({piece, note, layer, rr, file, bytes, duration, peakDb, sha256}) =>
        ({piece, note, layer, rr, file, bytes, duration, peakDb, sha256}))
}
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 1))
await writeFile(join(outDir, "CREDITS.txt"),
    `Big Rusty Drums by Karoryfer\nLicensed under CC0 (public domain):\n` +
    `https://creativecommons.org/publicdomain/zero/1.0/\nSource samples: ${manifest.source}\n` +
    `This tier is a transcoded close-mic subset (3 velocity layers, Opus) made for Tablet DAW.\n`)
console.log(`Drums tier: ${files.length} files, ${(manifest.totalBytes / 1048576).toFixed(1)} MiB`)
