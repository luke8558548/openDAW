// Tablet DAW fork: Hero 808 tier, synthesized in-project at deploy time.
// Clean-room DSP from published 808-style circuit parameters (see
// tablet-daw/docs/hero-808.md): pitch-dive sine kick/toms, two-tone + noise
// snare, multi-burst band-passed clap, six-square metal bank for hats,
// cymbal, ride and cowbell. No recordings, no third-party samples; the
// generated sounds are dedicated CC0 with the app. "808" is used
// descriptively for the style; not affiliated with or endorsed by Roland.
// Pure Node DSP (seeded noise, RBJ biquads), ffmpeg only encodes Opus.
// Usage: node scripts/hero808-tier.mjs [outDir]   (default dist/hero808)
import {execFile} from "node:child_process"
import {createHash} from "node:crypto"
import {mkdir, stat, writeFile} from "node:fs/promises"
import {join} from "node:path"
import {promisify} from "node:util"

const run = promisify(execFile)
const SR = 48000
const outDir = process.argv[2] ?? "packages/app/studio/dist/hero808"
await mkdir(outDir, {recursive: true})

// deterministic noise: same script version => identical samples
const mulberry32 = seed => () => {
    seed = seed + 0x6D2B79F5 | 0
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296 * 2 - 1
}
// RBJ biquad, coefficients for lowpass/highpass/bandpass (constant 0 dB peak)
const biquad = (type, freq, q = 0.7071) => {
    const w = 2 * Math.PI * freq / SR, cos = Math.cos(w), alpha = Math.sin(w) / (2 * q)
    const a0 = 1 + alpha
    const [b0, b1, b2] = type === "lowpass" ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2]
        : type === "highpass" ? [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2]
        : [alpha, 0, -alpha]
    const a1 = -2 * cos / a0, a2 = (1 - alpha) / a0
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    return x => {
        const y = (b0 / a0) * x + (b1 / a0) * x1 + (b2 / a0) * x2 - a1 * y1 - a2 * y2
        x2 = x1; x1 = x; y2 = y1; y1 = y
        return y
    }
}
const db = value => Math.pow(10, value / 20)
const expEnv = (t, tau) => Math.exp(-t / tau)
// render helper: fn(t, i) -> sample; then DC-block, end fade, peak-normalise
const render = (seconds, targetDb, fn) => {
    const count = Math.round(seconds * SR)
    const out = new Float32Array(count)
    const dc = biquad("highpass", 6)
    let peak = 0
    for (let i = 0; i < count; i++) {
        const fade = Math.min(1, (count - i) / (0.005 * SR))
        out[i] = dc(fn(i / SR, i)) * fade
        peak = Math.max(peak, Math.abs(out[i]))
    }
    const gain = peak > 0 ? db(targetDb) / peak : 0
    for (let i = 0; i < count; i++) {out[i] *= gain}
    return out
}
// sine with exponential pitch dive f0 + (fStart-f0)*exp(-t/tauPitch), phase-integrated
const diveSine = (f0, fStart, tauPitch) => {
    let phase = 0
    return t => {
        const freq = f0 + (fStart - f0) * expEnv(t, tauPitch)
        phase += 2 * Math.PI * freq / SR
        return Math.sin(phase)
    }
}
const noiseSource = seed => {
    const next = mulberry32(seed)
    return () => next()
}
// velocity layer 0 soft, 1 mid, 2 loud: accent changes click/drive/snappiness
const Layer = [{click: -24, drive: 1.05, snap: -14, tone: 900},
               {click: -18, drive: 1.15, snap: -8, tone: 2000},
               {click: -12, drive: 1.3, snap: -4, tone: 4000}]

const kick = ({f0, tau, seconds, layer, seed, driveScale = 1, harmonic = 0}) => {
    const {click, drive, tone} = Layer[layer]
    const body = diveSine(f0, Math.min(150, f0 * 3), 0.022)
    const harm = diveSine(f0 * 2, Math.min(300, f0 * 6), 0.022)
    const noise = noiseSource(seed)
    const clickFilter = biquad("highpass", 1500)
    const toneFilter = biquad("lowpass", tone)
    return render(seconds, -0.3, t => {
        const shaped = Math.tanh(drive * driveScale *
            (body(t) + harmonic * harm(t)) * expEnv(t, tau))
        const tick = clickFilter(noise()) * expEnv(t, 0.003) * db(click)
        return toneFilter(shaped) + tick
    })
}
const snare = ({bodyA, bodyB, tauNoise, layer, seed}) => {
    const a = diveSine(bodyA, bodyA * 1.4, 0.012)
    const b = diveSine(bodyB, bodyB * 1.4, 0.012)
    const noise = noiseSource(seed)
    const hp = biquad("highpass", 1800)
    const presence = biquad("bandpass", 3500, 1.0)
    return render(0.45, -1.5, t => {
        const body = (a(t) * expEnv(t, 0.055) + 0.7 * b(t) * expEnv(t, 0.04)) * db(-6)
        const raw = noise()
        const snap = (hp(raw) + presence(raw)) * expEnv(t, tauNoise) * db(Layer[layer].snap)
        return body + snap
    })
}
const clap = ({layer, seed}) => {
    const noise = noiseSource(seed)
    const bp = biquad("bandpass", 1100, 1.8)
    const diffuse = biquad("bandpass", 1600, 1.2)
    return render(0.7, -2, t => {
        const bursts = [0, 0.01, 0.02].reduce((sum, at) =>
            sum + (t >= at ? expEnv(t - at, 0.008) : 0), 0)
            + (t >= 0.03 ? expEnv(t - 0.03, 0.11) : 0)
        const raw = noise()
        return bp(raw) * bursts * (0.8 + layer * 0.2)
            + diffuse(raw) * expEnv(t, 0.18) * db(-12)
    })
}
// six-square metal bank through the classic 3.44k + 7.1k band-pass pair
const MetalFreqs = [205.3, 304.4, 369.6, 522.7, 540, 800]
const metal = ({tau, seconds, layer, lowBandDb, highpassHz}) => {
    const phases = MetalFreqs.map(() => 0)
    const low = biquad("bandpass", 3440, 1.4)
    const high = biquad("bandpass", 7100, 1.4)
    const hp = biquad("highpass", highpassHz)
    const tauNow = tau * (layer === 2 ? 1.33 : layer === 0 ? 0.8 : 1)
    return render(seconds, -4, t => {
        let sum = 0
        MetalFreqs.forEach((freq, index) => {
            phases[index] += freq / SR
            sum += (phases[index] % 1 < 0.48 ? 1 : -1) / MetalFreqs.length
        })
        return hp(low(sum) * db(lowBandDb) + high(sum)) * expEnv(t, tauNow)
    })
}
const cowbell = ({layer}) => {
    const phases = [0, 0]
    const bp = biquad("bandpass", 860, 2)
    const blend = biquad("bandpass", 2600, 2)
    return render(0.6, -3, t => {
        let sum = 0
        ;[540, 800].forEach((freq, index) => {
            phases[index] += freq / SR
            sum += (phases[index] % 1 < 0.5 ? 1 : -1) / 2
        })
        const env = t < 0.03 ? 1 - 0.65 * (1 - expEnv(t, 0.015)) : 0.35 * expEnv(t - 0.03, 0.14)
        return (bp(sum) + blend(sum) * db(-10)) * env * (0.85 + layer * 0.15)
    })
}
const ping = ({freq, tau, seconds, q, extra}) => {
    const bp = biquad("bandpass", freq, q)
    const body = diveSine(freq, freq, 0.01)
    const extraSine = extra ? diveSine(extra, extra, 0.01) : null
    return render(seconds, -3, t =>
        (bp(body(t) > 0 ? 1 : -1) + (extraSine ? extraSine(t) * expEnv(t, 0.012) * 0.6 : 0))
        * expEnv(t, tau))
}
const tom = ({f0, tau, seed}) => {
    const body = diveSine(f0, f0 * 2.2, 0.035)
    const noise = noiseSource(seed)
    const breath = biquad("bandpass", 450, 1)
    return render(1.2, -1.5, t =>
        body(t) * expEnv(t, tau) + breath(noise()) * expEnv(t, 0.03) * db(-20))
}
const conga = ({f0, tau}) => {
    const body = diveSine(f0, f0 * 1.6, 0.02)
    return render(0.7, -2.5, t => body(t) * expEnv(t, tau))
}
const maracas = ({seed}) => {
    const noise = noiseSource(seed)
    const hp = biquad("highpass", 6000)
    return render(0.12, -6, t =>
        hp(noise()) * Math.min(1, t / 0.008) * expEnv(t, 0.025))
}

// GM pad map: piece, note, noise-voice (2 round-robins), builder(layer, seed)
const Kit = [
    ["kick-punch", 35, false, (layer, seed) => kick({f0: 55, tau: 0.09, seconds: 0.8, layer, seed})],
    ["kick", 36, false, (layer, seed) => kick({f0: 52, tau: 0.22, seconds: 1.8, layer, seed})],
    ["rimshot", 37, false, () => ping({freq: 455, tau: 0.025, seconds: 0.09, q: 9, extra: 1667})],
    ["snare", 38, true, (layer, seed) => snare({bodyA: 180, bodyB: 335, tauNoise: 0.09, layer, seed})],
    ["clap", 39, true, (layer, seed) => clap({layer, seed})],
    ["snare-electric", 40, true, (layer, seed) => snare({bodyA: 200, bodyB: 380, tauNoise: 0.06, layer, seed})],
    ["closed-hat", 42, true, layer => metal({tau: 0.018, seconds: 0.09, layer, lowBandDb: 0, highpassHz: 6000})],
    ["pedal-hat", 44, true, layer => metal({tau: 0.012, seconds: 0.07, layer, lowBandDb: 0, highpassHz: 6000})],
    ["low-tom", 45, true, (layer, seed) => tom({f0: 82, tau: 0.16, seed})],
    ["open-hat", 46, true, layer => metal({tau: 0.18, seconds: 1.1, layer, lowBandDb: 0, highpassHz: 6000})],
    ["mid-tom", 47, true, (layer, seed) => tom({f0: 110, tau: 0.12, seed})],
    ["crash", 49, true, layer => metal({tau: 0.7, seconds: 3.5, layer, lowBandDb: 4, highpassHz: 5000})],
    ["high-tom", 50, true, (layer, seed) => tom({f0: 148, tau: 0.09, seed})],
    ["ride", 51, true, layer => metal({tau: 0.35, seconds: 2.0, layer, lowBandDb: -4, highpassHz: 6000})],
    ["cowbell", 56, false, layer => cowbell({layer})],
    ["conga-high", 62, false, () => conga({f0: 330, tau: 0.07})],
    ["conga-mid", 63, false, () => conga({f0: 220, tau: 0.09})],
    ["conga-low", 64, false, () => conga({f0: 165, tau: 0.11})],
    ["maracas", 70, true, (layer, seed) => maracas({seed})],
    ["claves", 75, false, () => ping({freq: 2500, tau: 0.018, seconds: 0.12, q: 8})]
]
const jobs = []
Kit.forEach(([piece, note, noiseVoice, build], pieceIndex) => {
    for (let layer = 0; layer < 3; layer++) {
        const roundRobins = noiseVoice ? 2 : 1
        for (let rr = 1; rr <= roundRobins; rr++) {
            const seed = 808000 + pieceIndex * 1000 + layer * 10 + rr
            jobs.push({kind: "kit", piece, note, layer, rr, flavour: "kit", decay: "kit",
                file: `kit-${piece}-l${layer}-rr${rr}.opus`,
                bitrate: noiseVoice ? "96k" : "64k",
                samples: () => build(layer, seed)})
        }
    }
})
// chromatic tuned bass: every semitone 29-53, short/long, clean/saturated
for (let note = 29; note <= 53; note++) {
    const f0 = 440 * Math.pow(2, (note - 69) / 12)
    for (const [decay, tau, seconds] of [["short", 0.12, 0.9], ["long", 0.35, 3.0]]) {
        for (const flavour of ["clean", "saturated"]) {
            jobs.push({kind: "bass", piece: "808-bass", note, layer: 1, rr: 1, flavour, decay,
                file: `bass-${note}-${decay}-${flavour}.opus`, bitrate: "64k", f0,
                samples: () => kick({f0, tau, seconds, layer: 1, seed: 900000 + note,
                    driveScale: flavour === "saturated" ? 2.2 : 0.95,
                    harmonic: flavour === "saturated" ? db(-18) : 0})})
        }
    }
}

const wavBuffer = samples => {
    const buffer = Buffer.alloc(44 + samples.length * 2)
    buffer.write("RIFF", 0); buffer.writeUInt32LE(36 + samples.length * 2, 4)
    buffer.write("WAVEfmt ", 8); buffer.writeUInt32LE(16, 16)
    buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22)
    buffer.writeUInt32LE(SR, 24); buffer.writeUInt32LE(SR * 2, 28)
    buffer.writeUInt16LE(2, 32); buffer.writeUInt16LE(16, 34)
    buffer.write("data", 36); buffer.writeUInt32LE(samples.length * 2, 40)
    samples.forEach((sample, index) =>
        buffer.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample)) * 32767), 44 + index * 2))
    return buffer
}
// audition stats + guards: peak, RMS, DC, and tuned-bass fundamental by
// zero-crossings on the tail (after the pitch dive has settled)
const audit = (job, samples) => {
    let peak = 0, sum = 0, squares = 0
    samples.forEach(sample => {
        peak = Math.max(peak, Math.abs(sample)); sum += sample; squares += sample * sample
    })
    const peakDb = 20 * Math.log10(peak)
    const rmsDb = 20 * Math.log10(Math.sqrt(squares / samples.length))
    const dc = Math.abs(sum / samples.length)
    if (peakDb > -0.29 || peakDb < -20) {throw new Error(`${job.file}: peak ${peakDb.toFixed(2)} dB`)}
    if (dc > 0.002) {throw new Error(`${job.file}: DC offset ${dc}`)}
    let fundamental = null
    if (job.kind === "bass") {
        const from = Math.round(0.25 * SR), to = Math.min(samples.length, Math.round(0.75 * SR))
        const crossings = []
        for (let i = from + 1; i < to; i++) {
            if (samples[i - 1] <= 0 && samples[i] > 0) {
                crossings.push(i - 1 + -samples[i - 1] / (samples[i] - samples[i - 1]))
            }
        }
        fundamental = (crossings.length - 1) / ((crossings.at(-1) - crossings[0]) / SR)
        if (Math.abs(fundamental - job.f0) / job.f0 > 0.02) {
            throw new Error(`${job.file}: fundamental ${fundamental.toFixed(1)} Hz, want ${job.f0.toFixed(1)}`)
        }
    }
    return {peakDb: Math.round(peakDb * 100) / 100, rmsDb: Math.round(rmsDb * 100) / 100,
        fundamentalHz: fundamental === null ? null : Math.round(fundamental * 10) / 10}
}

const files = []
const queue = [...jobs]
await Promise.all(Array.from({length: 6}, async () => {
    while (queue.length > 0) {
        const job = queue.shift()
    const samples = job.samples()
    const stats = audit(job, samples)
    const wavPath = join(outDir, job.file.replace(/\.opus$/, ".wav"))
    const wav = wavBuffer(samples)
    await writeFile(wavPath, wav)
    await run("ffmpeg", ["-v", "error", "-y", "-i", wavPath,
        "-ac", "1", "-ar", "48000", "-c:a", "libopus", "-b:a", job.bitrate,
        join(outDir, job.file)])
    await run("rm", ["-f", wavPath])
    const {size} = await stat(join(outDir, job.file))
    files.push({kind: job.kind, piece: job.piece, note: job.note, layer: job.layer,
        rr: job.rr, flavour: job.flavour, decay: job.decay, file: job.file, bytes: size,
        duration: Math.round(samples.length / SR * 100) / 100, ...stats,
        pcmSha256: createHash("sha256").update(wav).digest("hex")})
    }
}))
files.sort((a, b) => a.kind.localeCompare(b.kind) || a.note - b.note
    || a.layer - b.layer || a.rr - b.rr || a.file.localeCompare(b.file))
const manifest = {
    name: "Hero 808",
    credit: "Synthesized in-project for Tablet DAW (808-style, clean-room DSP)",
    license: "CC0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    note: "Not affiliated with or endorsed by Roland. No recordings were used.",
    totalBytes: files.reduce((sum, file) => sum + file.bytes, 0),
    files
}
await writeFile(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 1))
await writeFile(join(outDir, "CREDITS.txt"),
    `Hero 808 Kit + Hero 808 Bass\nSynthesized in-project for Tablet DAW from published\n` +
    `808-style circuit parameters; no recordings or third-party samples.\n` +
    `Dedicated to the public domain (CC0):\nhttps://creativecommons.org/publicdomain/zero/1.0/\n` +
    `Not affiliated with or endorsed by Roland.\n`)
const kitFiles = files.filter(file => file.kind === "kit")
const bassFiles = files.filter(file => file.kind === "bass")
console.log(`Hero 808 tier: ${files.length} files, ${(manifest.totalBytes / 1048576).toFixed(2)} MiB ` +
    `(kit ${kitFiles.length}, bass ${bassFiles.length})`)
for (const piece of [...new Set(kitFiles.map(file => file.piece))]) {
    const mid = kitFiles.find(file => file.piece === piece && file.layer === 1 && file.rr === 1)
    console.log(`  ${piece.padEnd(15)} note ${mid.note}  ${mid.duration}s  peak ${mid.peakDb} dB  rms ${mid.rmsDb} dB`)
}
const bassA = bassFiles.find(file => file.note === 45 && file.decay === "long" && file.flavour === "saturated")
console.log(`  808-bass note 45 long saturated: ${bassA.duration}s peak ${bassA.peakDb} dB ` +
    `fundamental ${bassA.fundamentalHz} Hz (want 110)`)
