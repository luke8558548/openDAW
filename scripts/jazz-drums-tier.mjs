// Tablet DAW fork: builds the Virtuosity jazz kit instant tier at deploy time.
// Samples: Virtuosity Drums by Versilian Studios / Karoryfer (drummer Austin
// McMahon), CC0, via the sfzinstruments mirror pinned below. No audio is
// committed; CI reads the overhead SFZ mappings (plus the kick/snare close
// mics for those pieces, like the library's basic kit), picks four velocity
// layers with round-robins, mixes to stereo Opus and writes dist/jazz-drums/
// next to the built app.
import {execFile} from "node:child_process"
import {createHash} from "node:crypto"
import {mkdir, readFile, rename, stat, writeFile} from "node:fs/promises"
import {existsSync} from "node:fs"
import {basename, join} from "node:path"
import {promisify} from "node:util"

const run = promisify(execFile)
const Commit = "9f04cf9a734527edfbb0a4eee1f674e45bbf71bc"
const Source = `https://raw.githubusercontent.com/sfzinstruments/virtuosity_drums/${Commit}`
// piece, GM note, mappings to mix ([path, gain dB]), length cap seconds, round-robins per layer
const oh = name => [`Programs/mappings/oh/${name}_map.sfz`, 0]
const Pieces = [
    ["kick", 36, [oh("kick_snon"), ["Programs/mappings/kickmic/kick_snon_map.sfz", -3]], 2.5, 3],
    ["sidestick", 37, [oh("snare_crossstick"), ["Programs/mappings/snaremic/snare_crossstick_map.sfz", -3]], 1.5, 2],
    ["snare", 38, [oh("snare_center"), ["Programs/mappings/snaremic/snare_center_map.sfz", -3]], 2.5, 3],
    ["rimshot", 40, [oh("snare_rimshot"), ["Programs/mappings/snaremic/snare_rimshot_map.sfz", -3]], 2.0, 2],
    ["closed-hat", 42, [oh("hh_closed")], 1.0, 4],
    ["pedal-hat", 44, [oh("hh_pedal")], 1.0, 2],
    ["low-tom", 45, [oh("ltom_center")], 2.5, 2],
    ["open-hat", 46, [oh("hh_open")], 3.0, 2],
    ["mid-tom", 47, [oh("ltom_offcenter")], 2.5, 2],
    ["crash", 49, [oh("crash_crash")], 6.0, 2],
    ["high-tom", 50, [oh("htom_center")], 2.5, 2],
    ["ride", 51, [oh("ride_ride")], 6.0, 3],
    ["ride-bell", 53, [oh("ride_bell")], 6.0, 2],
    ["tambourine", 54, [["Programs/mappings/perc/oh/tambourine_map.sfz", 0]], 2.0, 3],
    ["splash", 55, [oh("flatride_crash")], 4.0, 2],
    ["cowbell", 56, [["Programs/mappings/perc/oh/cowbell_map.sfz", 0]], 2.0, 2],
    ["sizzle-crash", 57, [oh("crash_sizzle")], 6.0, 2],
    ["flat-ride", 59, [oh("flatride_ride")], 6.0, 2]
]
const LayerTargets = [16, 48, 80, 112]

const outDir = process.argv[2] ?? "packages/app/studio/dist/jazz-drums"
const cacheDir = process.argv[3] ?? ".jazz-drums-cache"
await mkdir(outDir, {recursive: true})
await mkdir(cacheDir, {recursive: true})

const fetchText = async path => {
    const response = await fetch(`${Source}/${path}`)
    if (!response.ok) {throw new Error(`Mapping download failed ${response.status}: ${path}`)}
    return response.text()
}
// regions carry sample=/lovel=/hivel=/seq_position=; wave-recorded pieces
// (snare, toms) have one region per narrow velocity band and no round-robins
const parseMapping = text => {
    const regions = []
    let region = null
    for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.replace(/\/\/.*$/, "").trim()
        if (line === "<region>") {region = {lovel: 1, hivel: 127, sample: "", sequence: 1}; regions.push(region)}
        else if (region !== null && line.startsWith("sample=")) {region.sample = line.slice(7).trim()}
        else if (region !== null && line.startsWith("lovel=")) {region.lovel = Number(line.slice(6))}
        else if (region !== null && line.startsWith("hivel=")) {region.hivel = Number(line.slice(6))}
        else if (region !== null && line.startsWith("seq_position=")) {region.sequence = Number(line.slice(13))}
    }
    return regions.filter(entry => entry.sample.length > 0)
}
// the round-robin set for a velocity target: same-band regions first, then
// the next velocity bands up (adjacent wave hits) when the band is a singleton
const selectRegions = (regions, target, roundRobins) => {
    const bands = [...new Map(regions.map(region => [`${region.lovel}-${region.hivel}`, []])).entries()]
    regions.forEach(region => bands.find(([key]) => key === `${region.lovel}-${region.hivel}`)[1].push(region))
    const bandIndex = bands.findIndex(([, band]) => target >= band[0].lovel && target <= band[0].hivel)
    if (bandIndex < 0) {throw new Error(`No velocity band for target ${target}`)}
    const picked = []
    for (let index = bandIndex; index < bands.length && picked.length < roundRobins; index++) {
        picked.push(...[...bands[index][1]].sort((left, right) => left.sequence - right.sequence))
    }
    return picked.slice(0, roundRobins)
}

const jobs = []
for (const [piece, note, mappings, cap, roundRobins] of Pieces) {
    const parsed = []
    for (const [mapping, gainDb] of mappings) {
        const regions = parseMapping(await fetchText(mapping))
        if (regions.length === 0) {throw new Error(`No regions parsed: ${mapping}`)}
        parsed.push({mapping, gainDb, regions})
    }
    const seen = new Set()
    LayerTargets.forEach((target, layer) => {
        const selections = parsed.map(({gainDb, regions}) =>
            selectRegions(regions, target, roundRobins).map(region => ({
                gainDb, sourcePath: region.sample.replace(/^(\.\.\/)+/, "")
            })))
        const hits = selections[0].map((_, index) => selections.map(selection => selection[index]))
        const signature = hits.flat().map(hit => hit.sourcePath).join("|")
        if (seen.has(signature)) {return}
        seen.add(signature)
        hits.forEach((sources, index) => {
            jobs.push({piece, note, layer, rr: index + 1, sources,
                file: `${piece}-l${layer}-rr${index + 1}.opus`, cap, bitrate: "112k"})
        })
    })
    console.log(`${piece}: ${parsed.map(({mapping, regions}) => `${basename(mapping)}=${regions.length}`).join(" ")}`)
}

const downloads = new Map()
const download = sourcePath => {
    if (!downloads.has(sourcePath)) {downloads.set(sourcePath, downloadOnce(sourcePath))}
    return downloads.get(sourcePath)
}
const downloadOnce = async sourcePath => {
    const cached = join(cacheDir, sourcePath.replaceAll("/", "_"))
    if (existsSync(cached) && (await stat(cached)).size > 0) {return cached}
    const response = await fetch(`${Source}/${sourcePath.split("/").map(encodeURIComponent).join("/")}`)
    if (!response.ok) {throw new Error(`Download failed ${response.status}: ${sourcePath}`)}
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.length === 0) {throw new Error(`Download empty: ${sourcePath}`)}
    await writeFile(`${cached}.part`, bytes)
    await rename(`${cached}.part`, cached)
    return cached
}
const transcode = async job => {
    const target = join(outDir, job.file)
    if (!existsSync(target)) {
        const inputs = []
        for (const source of job.sources) {inputs.push(await download(source.sourcePath))}
        const fadeStart = Math.max(0, job.cap - 0.4)
        const chains = job.sources.map((source, index) =>
            `[${index}:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,` +
            `volume=${source.gainDb}dB[mix${index}]`)
        const mix = job.sources.length === 1 ? "[mix0]anull"
            : `${job.sources.map((_, index) => `[mix${index}]`).join("")}amix=inputs=${job.sources.length}:normalize=0`
        await run("ffmpeg", ["-v", "error", "-y",
            ...inputs.flatMap(input => ["-i", input]),
            "-filter_complex", `${chains.join(";")};${mix},afade=t=out:st=${fadeStart}:d=0.4[out]`,
            "-map", "[out]", "-t", String(job.cap), "-ac", "2", "-ar", "48000",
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
await Promise.all(Array.from({length: 6}, async () => {
    while (queue.length > 0) {
        const job = queue.shift()
        files.push(await transcode(job))
        console.log(`${job.file} (${files.length}/${jobs.length})`)
    }
}))
files.sort((left, right) => left.note - right.note || left.layer - right.layer || left.rr - right.rr)
// wave-recorded soft hits legitimately peak near -42 dB; below -50 is silence
const silent = files.filter(file => file.peakDb === null || file.peakDb < -50)
if (silent.length > 0) {throw new Error(`Silent or near-silent samples: ${silent.map(file => file.file).join(", ")}`)}
const manifest = {
    name: "Virtuosity Jazz Drums",
    credit: "Virtuosity Drums by Versilian Studios / Karoryfer, played by Austin McMahon",
    license: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    source: `https://github.com/sfzinstruments/virtuosity_drums/tree/${Commit}`,
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files: files.map(({piece, note, layer, rr, file, bytes, duration, peakDb, meanDb, sha256}) =>
        ({piece, note, layer, rr, file, bytes, duration, peakDb, meanDb, sha256}))
}
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 1))
await writeFile(join(outDir, "CREDITS.txt"),
    `Virtuosity Drums by Versilian Studios / Karoryfer Samples\n` +
    `Played by Austin McMahon at Virtuosity Musical Instruments, Boston\n` +
    `Licensed under CC0 (public domain):\n` +
    `https://creativecommons.org/publicdomain/zero/1.0/\nSource samples: ${manifest.source}\n` +
    `This tier is a transcoded subset (overheads plus kick/snare close mics, ` +
    `4 velocity layers, Opus) made for Tablet DAW.\n`)
console.log(`Jazz drums tier: ${files.length} files, ${(manifest.totalBytes / 1048576).toFixed(1)} MiB`)
