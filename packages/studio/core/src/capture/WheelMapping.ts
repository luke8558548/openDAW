// Pure pitch/mod wheel mapping, kept testable without a project or engine.
export namespace WheelMapping {
    const clamp = (value: number, min: number, max: number): number =>
        Math.min(max, Math.max(min, value))
    // Standard ±2 semitone bend range.
    export const BendRangeCents = 200
    export const pitchBendCents = (value: number): number => clamp(value, -1, 1) * BendRangeCents
    export const modulationValue = (controllerValue: number): number => clamp(controllerValue, 0, 127) / 127
    // overrideDeviceField takes one int key: a nested field path packs one
    // (key + 1) byte per level, so [20, 4] travels as 21 | (5 << 8). A plain
    // single key (< 256) keeps its legacy meaning.
    export const packedKey = (path: ReadonlyArray<number>): number =>
        path.length === 1 ? path[0]
            : path.reduce((packed, key, index) => packed | ((key + 1) << (index * 8)), 0)
    // Instruments whose tune only spans ±100 cents (Sampler, Tubular) split a
    // bend across transpose (whole semitones) + tune (the remainder), on top
    // of the stored base values, so the total is base + bend.
    export const splitBend = (baseTranspose: number, baseTuneCents: number, bendCents: number,
                              minTranspose: number, maxTranspose: number): {transpose: number, tune: number} => {
        const transpose = clamp(baseTranspose + Math.round(bendCents / 100), minTranspose, maxTranspose)
        let tune = baseTuneCents + bendCents - (transpose - baseTranspose) * 100
        let adjusted = transpose
        if (tune > 100 && adjusted < maxTranspose) {adjusted += 1; tune -= 100}
        if (tune < -100 && adjusted > minTranspose) {adjusted -= 1; tune += 100}
        return {transpose: adjusted, tune: clamp(tune, -100, 100)}
    }
    export const tuneWithBend = (baseTuneCents: number, bendCents: number, limitCents: number = 1200): number =>
        clamp(baseTuneCents + bendCents, -limitCents, limitCents)
    // Sampler mod: a filter sweep. The stored filter is usually off with the
    // cutoff wide open, so the override turns the 24 dB low-pass on and sweeps
    // it from muffled to bright; clearing the overrides restores the patch.
    export const samplerMod = (value: number): {filterType: number, cutoff: number, resonance: number} => {
        const amount = clamp(value, 0, 1)
        return {
            filterType: 2,
            cutoff: 700 * Math.pow(19_000 / 700, amount),
            resonance: 0.15 + 0.55 * amount
        }
    }
    // Neon mod: CZ vibrato. Depth is the hardware 0..99 scale (~1.8 cents per
    // step, so 35 ≈ ±70 cents); rate is floored so the vibrato actually moves.
    export const neonMod = (value: number, baseDepth: number, baseRate: number): {depth: number, rate: number} => ({
        depth: Math.max(baseDepth, clamp(value, 0, 1) * 35),
        rate: Math.max(baseRate, 28)
    })
    // Vaporisateur mod: LFO-to-tune vibrato plus opening the filter from
    // wherever the patch left it.
    export const vaporisateurMod = (value: number, baseCutoff: number, baseLfoTune: number):
        {cutoff: number, lfoTune: number} => {
        const amount = clamp(value, 0, 1)
        return {
            cutoff: clamp(baseCutoff * Math.pow(2, amount * 2.5), 20, 20_000),
            lfoTune: Math.max(baseLfoTune, amount * 0.35)
        }
    }
    // Tubular (DX7) mod: LFO pitch-mod depth on the 0..99 panel scale.
    export const tubularMod = (value: number, baseDepth: number, baseSpeed: number):
        {depth: number, speed: number} => ({
        depth: Math.max(baseDepth, Math.round(clamp(value, 0, 1) * 55)),
        speed: Math.max(baseSpeed, 35)
    })
    // Nano has no filter or vibrato: mod sweeps the pan from the patch position.
    export const nanoModPan = (value: number, basePan: number): number =>
        clamp(basePan + (0.8 - basePan) * clamp(value, 0, 1), -1, 1)
}
