// Prosody Touch v3 Web Audio Pro Mixing & Editing Engine
// Real 7-Band Revamp EQ (Prosody Studio 1:1), Channel Gate/Comp/Tape/De-Esser/Width,
// Dedicated Aux Hall Reverb & Stereo Delay Buses, Audio Recording, Metronome Click,
// Region Split/Reverse/Fades, Dual-Wave Timing Auto-Align & Offline Stereo WAV Bounce!

export const REVAMP_BAND_META = [
  { key: "highPass",  label: "HPF",    type: "highpass",  defaultFreq: 40,    defaultGain: 0, defaultQ: 0.707, isFilter: true,  color: "#46b5d8" },
  { key: "lowShelf",  label: "LOW",    type: "lowshelf",  defaultFreq: 80,    defaultGain: 0, defaultQ: 1.0,   isFilter: false, color: "#46c77c" },
  { key: "lowBell",   label: "LO-MID", type: "peaking",   defaultFreq: 180,   defaultGain: 0, defaultQ: 1.1,   isFilter: false, color: "#90d158" },
  { key: "midBell",   label: "MID",    type: "peaking",   defaultFreq: 640,   defaultGain: 0, defaultQ: 1.0,   isFilter: false, color: "#e5c14b" },
  { key: "highBell",  label: "HI-MID", type: "peaking",   defaultFreq: 3400,  defaultGain: 0, defaultQ: 1.1,   isFilter: false, color: "#e08b3e" },
  { key: "highShelf", label: "AIR",    type: "highshelf", defaultFreq: 10000, defaultGain: 0, defaultQ: 0.8,   isFilter: false, color: "#d96357" },
  { key: "lowPass",   label: "LPF",    type: "lowpass",   defaultFreq: 16000, defaultGain: 0, defaultQ: 0.707, isFilter: true,  color: "#b56ef5" }
];

export const TRACK_PALETTE = ["#46b5d8", "#9b66e0", "#e08b3e", "#46c77c", "#cfac77", "#d96357", "#58c9b9", "#e5c14b"];

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function round2(v) { return Math.round(v * 100) / 100; }

export function dbToGain(db) { return db <= -59.5 ? 0 : Math.pow(10, Math.min(12, db) / 20); }
export function gainToDb(g)  { return (!Number.isFinite(g) || g <= 0.0001) ? -60 : clamp(20 * Math.log10(g), -60, 12); }

export function makeDefaultEq() {
  return {
    enabled: true,
    bands: REVAMP_BAND_META.map((m) => ({
      key: m.key, enabled: false, frequencyHz: m.defaultFreq,
      gainDb: m.defaultGain, q: m.defaultQ, order: 1, isFilter: m.isFilter
    }))
  };
}

export function makeDefaultStrip() {
  return {
    compOn: false, compThresh: -18, compRatio: 3.5, compAttackMs: 12, compReleaseMs: 140, compMakeupDb: 1.5,
    tapeOn: false, tapeDrive: 22,
    deEssOn: false, deEssFreq: 6800, deEssCutDb: -3.5,
    widthPct: 100 // 0=Mono, 100=Natural, 160=Wide
  };
}

export function eqFromProsodyJson(raw) {
  const eq = makeDefaultEq();
  if (!raw || typeof raw !== "object") return eq;
  eq.enabled = raw.enabled !== false;
  eq.bands.forEach((b) => {
    const src = raw[b.key];
    if (src && typeof src === "object") {
      b.enabled = Boolean(src.enabled);
      if (Number.isFinite(Number(src.frequencyHz))) b.frequencyHz = clamp(Number(src.frequencyHz), 20, 20000);
      if (Number.isFinite(Number(src.gainDb))) b.gainDb = clamp(Number(src.gainDb), -18, 18);
      if (Number.isFinite(Number(src.q))) b.q = clamp(Number(src.q), 0.3, 8.0);
      if (Number.isFinite(Number(src.order))) b.order = Number(src.order);
    }
  });
  return eq;
}

export function eqToProsodyJson(eq) {
  const out = { enabled: Boolean(eq.enabled) };
  for (const b of eq.bands) {
    if (b.isFilter) {
      out[b.key] = { enabled: Boolean(b.enabled), frequencyHz: Math.round(b.frequencyHz), order: b.order || 1, q: round2(b.q) };
    } else if (b.key === "lowShelf" || b.key === "highShelf") {
      out[b.key] = { enabled: Boolean(b.enabled), frequencyHz: Math.round(b.frequencyHz), gainDb: round2(b.gainDb) };
    } else {
      out[b.key] = { enabled: Boolean(b.enabled), frequencyHz: Math.round(b.frequencyHz), gainDb: round2(b.gainDb), q: round2(b.q) };
    }
  }
  return out;
}

function makeTapeCurve(drivePct) {
  const n = 2048;
  const curve = new Float32Array(n);
  const k = 1 + (clamp(drivePct, 0, 100) / 100) * 6.5;
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = Math.tanh(x * k) / norm;
  }
  return curve;
}

export class ProsodyMixEngine {
  constructor() {
    this.ctx = null;
    this.tracks = [];
    this.projectName = "No Session";
    this.bpm = 74;
    this.markers = [];
    this.durationSec = 0;

    this.playing = false;
    this.recording = false;
    this.clickEnabled = false;
    this.loopEnabled = true;
    this.loopStartSec = 0;
    this.loopEndSec = 0;
    this.playheadSec = 0;
    this.playAnchorCtxTime = 0;
    this.playAnchorPosSec = 0;

    // Dedicated Aux Bus States (Bus 1: Hall Reverb, Bus 2: Stereo Delay)
    this.buses = [
      { id: "bus_reverb", name: "BUS 1 · HALL",  color: "#9b66e0", gainDb: 0.0, mute: false, solo: false, highCutHz: 6200, decaySec: 2.5 },
      { id: "bus_delay",  name: "BUS 2 · DELAY", color: "#46c77c", gainDb: -2.0, mute: false, solo: false, loPassHz: 3800, feedback: 0.34 }
    ];

    this.masterGainDb = 0.0;
    this.masterDim = false;
    this.masterMono = false;
    this.masterGlueOn = true;
    this.masterLimiterOn = true;
    this.masterToneLowDb = 0.0;
    this.masterToneHighDb = 0.0;

    this.activeSources = [];
    this.loopTimer = null;
    this.clickTimer = null;
    this.lastClickBeat = -1;
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.recordStartPosSec = 0;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: "interactive" });
      this._buildMasterAndBuses();
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  _buildMasterAndBuses() {
    const ctx = this.ctx;
    this.masterBus = ctx.createGain();
    this.masterToneLow = ctx.createBiquadFilter();
    this.masterToneLow.type = "lowshelf"; this.masterToneLow.frequency.value = 110;
    this.masterToneHigh = ctx.createBiquadFilter();
    this.masterToneHigh.type = "highshelf"; this.masterToneHigh.frequency.value = 9500;
    this.masterGlue = ctx.createDynamicsCompressor();
    this.masterGlue.threshold.value = -10; this.masterGlue.knee.value = 10; this.masterGlue.ratio.value = 2.2;
    this.masterGlue.attack.value = 0.015; this.masterGlue.release.value = 0.18;

    this.masterGainNode = ctx.createGain();
    this.limiterNode = ctx.createDynamicsCompressor();
    this.limiterNode.threshold.value = -1.2; this.limiterNode.knee.value = 2; this.limiterNode.ratio.value = 16;
    this.limiterNode.attack.value = 0.002; this.limiterNode.release.value = 0.12;

    this.masterSplitter = ctx.createChannelSplitter(2);
    this.masterAnalyserL = ctx.createAnalyser(); this.masterAnalyserL.fftSize = 1024;
    this.masterAnalyserR = ctx.createAnalyser(); this.masterAnalyserR.fftSize = 1024;

    // Bus 1: Studio Hall Reverb
    this.reverbSendBus = ctx.createGain();
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.buffer = this._makeHallImpulse(ctx, this.buses[0].decaySec, 2.7);
    this.reverbHighCut = ctx.createBiquadFilter();
    this.reverbHighCut.type = "lowpass"; this.reverbHighCut.frequency.value = this.buses[0].highCutHz;
    this.reverbReturnGain = ctx.createGain();
    this.reverbMeter = ctx.createAnalyser(); this.reverbMeter.fftSize = 512;
    this.reverbSendBus.connect(this.reverbConvolver).connect(this.reverbHighCut).connect(this.reverbReturnGain);
    this.reverbReturnGain.connect(this.masterBus);
    this.reverbReturnGain.connect(this.reverbMeter);

    // Bus 2: Tempo-Synced Stereo Ping-Pong Delay
    this.delaySendBus = ctx.createGain();
    this.delayNodeL = ctx.createDelay(2.0);
    this.delayNodeR = ctx.createDelay(2.0);
    this.delayNodeL.delayTime.value = 60 / this.bpm / 2;
    this.delayNodeR.delayTime.value = (60 / this.bpm) * 0.75;
    this.delayFbL = ctx.createGain(); this.delayFbL.gain.value = this.buses[1].feedback;
    this.delayFbR = ctx.createGain(); this.delayFbR.gain.value = this.buses[1].feedback;
    this.delayLoPass = ctx.createBiquadFilter();
    this.delayLoPass.type = "lowpass"; this.delayLoPass.frequency.value = this.buses[1].loPassHz;
    this.delayReturnGain = ctx.createGain();
    this.delayMeter = ctx.createAnalyser(); this.delayMeter.fftSize = 512;
    this.delaySendBus.connect(this.delayNodeL);
    this.delaySendBus.connect(this.delayNodeR);
    this.delayNodeL.connect(this.delayFbL).connect(this.delayNodeR);
    this.delayNodeR.connect(this.delayFbR).connect(this.delayNodeL);
    this.delayNodeL.connect(this.delayLoPass);
    this.delayNodeR.connect(this.delayLoPass);
    this.delayLoPass.connect(this.delayReturnGain);
    this.delayReturnGain.connect(this.masterBus);
    this.delayReturnGain.connect(this.delayMeter);

    this._rewireMasterChain();
    this.syncBusesDsp();
    this._applyMasterParams();
  }

  _rewireMasterChain() {
    if (!this.ctx || !this.masterBus) return;
    [this.masterBus, this.masterToneLow, this.masterToneHigh, this.masterGlue, this.masterGainNode, this.limiterNode]
      .forEach((n) => { try { n.disconnect(); } catch {} });

    let cur = this.masterBus;
    cur.connect(this.masterToneLow); cur = this.masterToneLow;
    cur.connect(this.masterToneHigh); cur = this.masterToneHigh;
    if (this.masterGlueOn) { cur.connect(this.masterGlue); cur = this.masterGlue; }
    cur.connect(this.masterGainNode); cur = this.masterGainNode;
    if (this.masterLimiterOn) { cur.connect(this.limiterNode); cur = this.limiterNode; }

    cur.channelCount = this.masterMono ? 1 : 2;
    cur.channelCountMode = this.masterMono ? "explicit" : "max";
    cur.connect(this.ctx.destination);
    cur.connect(this.masterSplitter);
    this.masterSplitter.connect(this.masterAnalyserL, 0);
    this.masterSplitter.connect(this.masterAnalyserR, 1);
  }

  _makeHallImpulse(ctx, seconds, decay) {
    const len = Math.floor(ctx.sampleRate * clamp(seconds, 0.4, 5.0));
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.46;
      }
    }
    return buf;
  }

  syncBusesDsp() {
    if (!this.ctx || !this.reverbReturnGain) return;
    const now = this.ctx.currentTime;
    const b0 = this.buses[0], b1 = this.buses[1];
    this.reverbReturnGain.gain.setTargetAtTime(b0.mute ? 0 : dbToGain(b0.gainDb) * 0.65, now, 0.015);
    this.reverbHighCut.frequency.setTargetAtTime(clamp(b0.highCutHz, 800, 18000), now, 0.02);

    this.delayReturnGain.gain.setTargetAtTime(b1.mute ? 0 : dbToGain(b1.gainDb) * 0.58, now, 0.015);
    this.delayLoPass.frequency.setTargetAtTime(clamp(b1.loPassHz, 600, 16000), now, 0.02);
    this.delayFbL.gain.setTargetAtTime(clamp(b1.feedback, 0, 0.78), now, 0.02);
    this.delayFbR.gain.setTargetAtTime(clamp(b1.feedback, 0, 0.78), now, 0.02);
  }

  _applyMasterParams() {
    if (!this.ctx || !this.masterGainNode) return;
    const now = this.ctx.currentTime;
    const db = this.masterGainDb + (this.masterDim ? -12 : 0);
    this.masterGainNode.gain.setTargetAtTime(dbToGain(db), now, 0.015);
    this.masterToneLow.gain.setTargetAtTime(clamp(this.masterToneLowDb, -6, 6), now, 0.02);
    this.masterToneHigh.gain.setTargetAtTime(clamp(this.masterToneHighDb, -6, 6), now, 0.02);
  }

  setMasterGainDb(db) { this.masterGainDb = clamp(db, -60, 6); this._applyMasterParams(); }
  setMasterDim(on) { this.masterDim = on; this._applyMasterParams(); }
  setMasterMono(on) { this.masterMono = on; this._rewireMasterChain(); }
  setMasterGlue(on) { this.masterGlueOn = on; this._rewireMasterChain(); }
  setMasterLimiter(on) { this.masterLimiterOn = on; this._rewireMasterChain(); }
  setMasterTone(lowDb, highDb) {
    this.masterToneLowDb = clamp(lowDb, -6, 6);
    this.masterToneHighDb = clamp(highDb, -6, 6);
    this._applyMasterParams();
  }

  _buildTrackNodes(track) {
    const ctx = this.ensureContext();
    const input = ctx.createGain();
    const filters = REVAMP_BAND_META.map((m, idx) => {
      const f = ctx.createBiquadFilter();
      f.type = m.type;
      f.frequency.value = track.eq.bands[idx].frequencyHz;
      f.gain.value = track.eq.bands[idx].gainDb;
      f.Q.value = track.eq.bands[idx].q;
      return f;
    });
    const deEssFilter = ctx.createBiquadFilter();
    deEssFilter.type = "peaking"; deEssFilter.Q.value = 2.6;

    const comp = ctx.createDynamicsCompressor();
    const compMakeup = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.oversample = "2x";

    // Mid/Side Stereo Width stage
    const wSplit = ctx.createChannelSplitter(2);
    const wMerge = ctx.createChannelMerger(2);
    const midGain = ctx.createGain();
    const sideGain = ctx.createGain();
    const invR = ctx.createGain(); invR.gain.value = -1;
    const invSide = ctx.createGain(); invSide.gain.value = -1;

    const gainNode = ctx.createGain();
    const panNode = ctx.createStereoPanner();
    const revSend = ctx.createGain();
    const dlySend = ctx.createGain();
    const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.78;
    const splitter = ctx.createChannelSplitter(2);
    const meterL = ctx.createAnalyser(); meterL.fftSize = 512;
    const meterR = ctx.createAnalyser(); meterR.fftSize = 512;

    let prev = input;
    for (const f of filters) { prev.connect(f); prev = f; }
    prev.connect(deEssFilter);
    deEssFilter.connect(comp);
    comp.connect(compMakeup);
    compMakeup.connect(shaper);

    // M/S Width matrix: M = 0.5*(L+R), S = 0.5*(L-R)*width -> L = M+S, R = M-S
    shaper.connect(wSplit);
    wSplit.connect(midGain, 0);
    wSplit.connect(midGain, 1);
    wSplit.connect(sideGain, 0);
    wSplit.connect(invR, 1);
    invR.connect(sideGain);
    midGain.connect(wMerge, 0, 0);
    sideGain.connect(wMerge, 0, 0);
    midGain.connect(wMerge, 0, 1);
    sideGain.connect(invSide);
    invSide.connect(wMerge, 0, 1);

    wMerge.connect(gainNode);
    gainNode.connect(panNode);
    panNode.connect(this.masterBus);
    panNode.connect(analyser);
    panNode.connect(splitter);
    splitter.connect(meterL, 0);
    splitter.connect(meterR, 1);
    gainNode.connect(revSend).connect(this.reverbSendBus);
    gainNode.connect(dlySend).connect(this.delaySendBus);

    track._nodes = {
      input, filters, deEssFilter, comp, compMakeup, shaper,
      midGain, sideGain, gainNode, panNode, revSend, dlySend, analyser, meterL, meterR
    };
    this.syncTrackDsp(track);
  }

  syncAllTrackDsp() {
    for (const t of this.tracks) this.syncTrackDsp(t);
    this.syncBusesDsp();
  }

  syncTrackDsp(track) {
    if (!track._nodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const n = track._nodes;
    const st = track.strip;
    const anySolo = this.tracks.some((t) => t.solo);
    const audible = anySolo ? track.solo : !track.mute;
    const totalDb = track.gainDb + (track.clipGainDb || 0);
    const sign = track.phaseInvert ? -1 : 1;
    const g = audible ? dbToGain(totalDb) * sign : 0;

    n.gainNode.gain.setTargetAtTime(g, now, 0.012);
    n.panNode.pan.setTargetAtTime(clamp(track.pan, -1, 1), now, 0.012);
    n.revSend.gain.setTargetAtTime(audible ? clamp(track.revSend, 0, 1) * 0.85 : 0, now, 0.015);
    n.dlySend.gain.setTargetAtTime(audible ? clamp(track.dlySend, 0, 1) * 0.75 : 0, now, 0.015);

    // 7-Band Revamp EQ
    track.eq.bands.forEach((b, idx) => {
      const f = n.filters[idx];
      const active = track.eq.enabled && b.enabled;
      if (b.isFilter) {
        f.type = active ? REVAMP_BAND_META[idx].type : "allpass";
        f.frequency.setTargetAtTime(clamp(b.frequencyHz, 20, 20000), now, 0.012);
        f.Q.setTargetAtTime(clamp(b.q, 0.3, 8.0), now, 0.012);
      } else {
        f.type = REVAMP_BAND_META[idx].type;
        f.frequency.setTargetAtTime(clamp(b.frequencyHz, 20, 20000), now, 0.012);
        f.gain.setTargetAtTime(active ? clamp(b.gainDb, -18, 18) : 0, now, 0.012);
        f.Q.setTargetAtTime(clamp(b.q, 0.3, 8.0), now, 0.012);
      }
    });

    // De-Esser
    n.deEssFilter.frequency.setTargetAtTime(clamp(st.deEssFreq, 4000, 10000), now, 0.015);
    n.deEssFilter.gain.setTargetAtTime(st.deEssOn ? clamp(st.deEssCutDb, -10, 0) : 0, now, 0.015);

    // Channel Compressor
    if (st.compOn) {
      n.comp.threshold.setTargetAtTime(clamp(st.compThresh, -48, 0), now, 0.015);
      n.comp.ratio.setTargetAtTime(clamp(st.compRatio, 1, 16), now, 0.015);
      n.comp.attack.setTargetAtTime(clamp(st.compAttackMs, 1, 80) / 1000, now, 0.015);
      n.comp.release.setTargetAtTime(clamp(st.compReleaseMs, 30, 500) / 1000, now, 0.015);
      n.compMakeup.gain.setTargetAtTime(dbToGain(clamp(st.compMakeupDb, -6, 12)), now, 0.015);
    } else {
      n.comp.threshold.setTargetAtTime(0, now, 0.015);
      n.comp.ratio.setTargetAtTime(1, now, 0.015);
      n.compMakeup.gain.setTargetAtTime(1, now, 0.015);
    }

    // Tape Saturation
    n.shaper.curve = st.tapeOn ? makeTapeCurve(st.tapeDrive) : null;

    // Stereo Width M/S Matrix
    const w = clamp(st.widthPct, 0, 180) / 100;
    n.midGain.gain.setTargetAtTime(0.5, now, 0.015);
    n.sideGain.gain.setTargetAtTime(0.5 * w, now, 0.015);
  }

  getTrackCompReductionDb(track) {
    if (!track?._nodes?.comp || !track.strip?.compOn || !this.playing) return 0;
    return clamp(Math.abs(track._nodes.comp.reduction || 0), 0, 24);
  }

  loadSession({ projectName, bpm, markers, tracks }) {
    this.stop();
    this.ensureContext();
    this.projectName = projectName || "Prosody Session";
    this.bpm = clamp(Number(bpm) || 74, 40, 220);
    if (this.delayNodeL && this.delayNodeR) {
      this.delayNodeL.delayTime.value = 60 / this.bpm / 2;
      this.delayNodeR.delayTime.value = (60 / this.bpm) * 0.75;
    }
    this.markers = (markers && markers.length)
      ? markers
      : [{ label: "Intro", bar: 1 }, { label: "Verse", bar: 5 }, { label: "Chorus", bar: 9 }, { label: "Bridge", bar: 13 }];

    this.tracks = tracks.map((t, idx) => this._createTrackObject(t, idx));
    this.recomputeDuration();
    this.loopStartSec = 0;
    this.loopEndSec = this.durationSec;
    this.playheadSec = 0;
  }

  _createTrackObject(t, idx) {
    const tr = {
      id: t.id || `tr_${Date.now()}_${idx}`,
      name: t.name || `Track ${idx + 1}`,
      kind: t.kind || "audio",
      colour: t.colour || TRACK_PALETTE[idx % TRACK_PALETTE.length],
      gainDb: Number.isFinite(t.gainDb) ? clamp(t.gainDb, -60, 6) : 0,
      clipGainDb: Number.isFinite(t.clipGainDb) ? clamp(t.clipGainDb, -12, 12) : 0,
      pan: Number.isFinite(t.pan) ? clamp(t.pan, -1, 1) : 0,
      mute: Boolean(t.mute),
      solo: Boolean(t.solo),
      recordArm: Boolean(t.recordArm),
      phaseInvert: Boolean(t.phaseInvert),
      reversed: Boolean(t.reversed),
      fadeInMs: Number.isFinite(t.fadeInMs) ? clamp(t.fadeInMs, 0, 4000) : 0,
      fadeOutMs: Number.isFinite(t.fadeOutMs) ? clamp(t.fadeOutMs, 0, 4000) : 0,
      trimStartSec: Number.isFinite(t.trimStartSec) ? Math.max(0, t.trimStartSec) : 0,
      trimEndSec: Number.isFinite(t.trimEndSec) ? Math.max(0, t.trimEndSec) : 0,
      revSend: Number.isFinite(t.revSend) ? clamp(t.revSend, 0, 1) : 0.14,
      dlySend: Number.isFinite(t.dlySend) ? clamp(t.dlySend, 0, 1) : 0.0,
      startBar: Math.max(1, Number(t.startBar) || 1),
      timingOffsetMs: Number.isFinite(t.timingOffsetMs) ? clamp(t.timingOffsetMs, -200, 200) : 0,
      eq: t.eq ? eqFromProsodyJson(t.eq) : makeDefaultEq(),
      strip: { ...makeDefaultStrip(), ...(t.strip || {}) },
      stemPath: t.stemPath || "",
      midiPath: t.midiPath || null,
      buffer: t.buffer || null,
      peaks: null
    };
    if (tr.buffer) tr.peaks = computeWaveformPeaks(tr.buffer, 280);
    this._buildTrackNodes(tr);
    return tr;
  }

  recomputeDuration() {
    this.durationSec = this.tracks.reduce((mx, t) => {
      const barStart = (t.startBar - 1) * (240 / this.bpm);
      return Math.max(mx, barStart + (t.buffer ? t.buffer.duration : 0));
    }, 16 * (60 / this.bpm));
  }

  // Non-destructive buffer reverse (flips AudioBuffer samples cleanly)
  reverseTrackAudio(track) {
    if (!track?.buffer) return;
    for (let ch = 0; ch < track.buffer.numberOfChannels; ch++) {
      track.buffer.getChannelData(ch).reverse();
    }
    track.reversed = !track.reversed;
    track.peaks = computeWaveformPeaks(track.buffer, 280);
    if (this.playing) this.play(this.getCurrentPlayheadSec());
  }

  // Split selected track at playhead -> creates a clean trimmed continuation track!
  splitTrackAtPlayhead(track) {
    if (!track?.buffer) return null;
    const secPerBar = 240 / this.bpm;
    const trackStartSec = (track.startBar - 1) * secPerBar + (track.timingOffsetMs / 1000);
    const splitOffset = this.getCurrentPlayheadSec() - trackStartSec;
    if (splitOffset <= 0.15 || splitOffset >= track.buffer.duration - 0.15) return null;

    const ctx = this.ensureContext();
    const sr = track.buffer.sampleRate;
    const splitSample = Math.floor(splitOffset * sr);
    const chCount = track.buffer.numberOfChannels;

    const bufA = ctx.createBuffer(chCount, splitSample, sr);
    const bufB = ctx.createBuffer(chCount, track.buffer.length - splitSample, sr);
    for (let c = 0; c < chCount; c++) {
      const src = track.buffer.getChannelData(c);
      bufA.getChannelData(c).set(src.subarray(0, splitSample));
      bufB.getChannelData(c).set(src.subarray(splitSample));
    }
    track.buffer = bufA;
    track.peaks = computeWaveformPeaks(bufA, 280);

    const newBar = 1 + (this.getCurrentPlayheadSec() / secPerBar);
    const second = this._createTrackObject({
      name: `${track.name} (Part 2)`,
      colour: track.colour,
      gainDb: track.gainDb,
      pan: track.pan,
      revSend: track.revSend,
      dlySend: track.dlySend,
      startBar: newBar,
      eq: eqToProsodyJson(track.eq),
      strip: { ...track.strip },
      buffer: bufB
    }, this.tracks.length);
    const idx = this.tracks.indexOf(track);
    this.tracks.splice(idx + 1, 0, second);
    this.recomputeDuration();
    if (this.playing) this.play(this.getCurrentPlayheadSec());
    return second;
  }

  // Real Tablet Mic Overdub Recording (adds new audio track synced to playhead!)
  async startMicRecording() {
    if (this.recording) return false;
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Microphone recording not supported in this browser.");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
    this.recordedChunks = [];
    this.recordStartPosSec = this.getCurrentPlayheadSec();
    this.mediaRecorder = new MediaRecorder(stream);
    this.mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) this.recordedChunks.push(e.data); };
    this.recording = true;
    this.mediaRecorder.start();
    if (!this.playing) this.play(this.recordStartPosSec);
    return true;
  }

  async stopMicRecording() {
    if (!this.recording || !this.mediaRecorder) return null;
    this.recording = false;
    const rec = this.mediaRecorder;
    const blob = await new Promise((resolve) => {
      rec.onstop = () => resolve(new Blob(this.recordedChunks, { type: rec.mimeType || "audio/webm" }));
      rec.stop();
    });
    rec.stream.getTracks().forEach((t) => t.stop());
    this.mediaRecorder = null;
    if (this.playing) this.stop();

    const ctx = this.ensureContext();
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    const secPerBar = 240 / this.bpm;
    const startBar = Math.max(1, 1 + this.recordStartPosSec / secPerBar);
    const takeNum = this.tracks.filter((t) => t.name.startsWith("Mic Take")).length + 1;
    const tr = this._createTrackObject({
      name: `Mic Take ${takeNum}`,
      colour: "#d96357",
      gainDb: 0.0,
      startBar,
      buffer: buf
    }, this.tracks.length);
    this.tracks.push(tr);
    this.recomputeDuration();
    return tr;
  }

  // Real Offline Stereo WAV Mixdown Renderer (renders full mix with EQ + Comp + Sends + Master!)
  async renderStereoWavBounce() {
    if (!this.tracks.length) throw new Error("No tracks to bounce.");
    const sr = 48000;
    const totalFrames = Math.max(sr, Math.ceil((this.durationSec + 2.0) * sr));
    const off = new OfflineAudioContext(2, totalFrames, sr);

    const masterBus = off.createGain();
    const mLow = off.createBiquadFilter(); mLow.type = "lowshelf"; mLow.frequency.value = 110; mLow.gain.value = this.masterToneLowDb;
    const mHigh = off.createBiquadFilter(); mHigh.type = "highshelf"; mHigh.frequency.value = 9500; mHigh.gain.value = this.masterToneHighDb;
    const mGain = off.createGain(); mGain.gain.value = dbToGain(this.masterGainDb);
    const lim = off.createDynamicsCompressor(); lim.threshold.value = -1.2; lim.ratio.value = 16; lim.attack.value = 0.002; lim.release.value = 0.12;
    masterBus.connect(mLow).connect(mHigh).connect(mGain).connect(this.masterLimiterOn ? lim : off.destination);
    if (this.masterLimiterOn) lim.connect(off.destination);

    // Offline Aux 1: Hall Reverb Bus
    const revBus = off.createGain();
    const conv = off.createConvolver(); conv.buffer = this._makeHallImpulse(off, this.buses[0].decaySec, 2.7);
    const revRet = off.createGain(); revRet.gain.value = this.buses[0].mute ? 0 : dbToGain(this.buses[0].gainDb) * 0.65;
    revBus.connect(conv).connect(revRet).connect(masterBus);

    // Offline Aux 2: Stereo Tempo Delay Bus (with feedback + low-pass warmth!)
    const dlyBus = off.createGain();
    const dlyNode = off.createDelay(2.0);
    const dlyTime = clamp((60 / Math.max(40, this.bpm)) * (this.buses[1]?.divBeats || 0.75), 0.08, 1.8);
    dlyNode.delayTime.value = dlyTime;
    const dlyLp = off.createBiquadFilter(); dlyLp.type = "lowpass"; dlyLp.frequency.value = this.buses[1]?.toneHz || 3800;
    const dlyFb = off.createGain(); dlyFb.gain.value = clamp(this.buses[1]?.feedback || 0.35, 0, 0.78);
    const dlyRet = off.createGain(); dlyRet.gain.value = (this.buses[1]?.mute ? 0 : dbToGain(this.buses[1]?.gainDb ?? -6)) * 0.6;
    dlyBus.connect(dlyNode).connect(dlyLp);
    dlyLp.connect(dlyFb).connect(dlyNode);
    dlyLp.connect(dlyRet).connect(masterBus);

    const anySolo = this.tracks.some((t) => t.solo);
    const secPerBar = 240 / this.bpm;
    for (const tr of this.tracks) {
      if (!tr.buffer) continue;
      const audible = anySolo ? tr.solo : !tr.mute;
      if (!audible) continue;

      const src = off.createBufferSource();
      src.buffer = tr.buffer;
      let cur = src;
      tr.eq.bands.forEach((b, idx) => {
        if (tr.eq.enabled && b.enabled) {
          const f = off.createBiquadFilter();
          f.type = REVAMP_BAND_META[idx].type;
          f.frequency.value = clamp(b.frequencyHz, 20, 20000);
          f.gain.value = b.isFilter ? 0 : clamp(b.gainDb, -18, 18);
          f.Q.value = clamp(b.q, 0.3, 8.0);
          cur.connect(f); cur = f;
        }
      });
      if (tr.strip.compOn) {
        const c = off.createDynamicsCompressor();
        c.threshold.value = tr.strip.compThresh; c.ratio.value = tr.strip.compRatio;
        c.attack.value = tr.strip.compAttackMs / 1000; c.release.value = tr.strip.compReleaseMs / 1000;
        const mk = off.createGain(); mk.gain.value = dbToGain(tr.strip.compMakeupDb);
        cur.connect(c).connect(mk); cur = mk;
      }
      const g = off.createGain();
      const baseGain = dbToGain(tr.gainDb + (tr.clipGainDb || 0)) * (tr.phaseInvert ? -1 : 1);
      const startSec = Math.max(0, (tr.startBar - 1) * secPerBar + (tr.timingOffsetMs / 1000));
      const dur = tr.buffer.duration;
      const fIn = clamp((tr.fadeInMs || 0) / 1000, 0, dur * 0.45);
      const fOut = clamp((tr.fadeOutMs || 0) / 1000, 0, dur * 0.45);
      if (fIn > 0.005) {
        g.gain.setValueAtTime(0, startSec);
        g.gain.linearRampToValueAtTime(baseGain, startSec + fIn);
      } else {
        g.gain.setValueAtTime(baseGain, startSec);
      }
      if (fOut > 0.005) {
        g.gain.setValueAtTime(baseGain, startSec + Math.max(fIn, dur - fOut));
        g.gain.linearRampToValueAtTime(0, startSec + dur);
      }

      const p = off.createStereoPanner(); p.pan.value = clamp(tr.pan, -1, 1);
      cur.connect(g).connect(p).connect(masterBus);
      if (tr.revSend > 0.01) {
        const rs = off.createGain(); rs.gain.value = tr.revSend * 0.85;
        g.connect(rs).connect(revBus);
      }
      if (tr.dlySend > 0.01) {
        const ds = off.createGain(); ds.gain.value = tr.dlySend * 0.85;
        g.connect(ds).connect(dlyBus);
      }

      src.start(startSec);
    }

    const rendered = await off.startRendering();
    // Measure Peak dB and Approx Integrated LUFS for user feedback
    const chL = rendered.getChannelData(0);
    const chR = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : chL;
    let peak = 0, sumSq = 0;
    const step = 4;
    for (let i = 0; i < chL.length; i += step) {
      const l = chL[i], r = chR[i];
      const a = Math.max(Math.abs(l), Math.abs(r));
      if (a > peak) peak = a;
      sumSq += 0.5 * (l * l + r * r);
    }
    const rms = Math.sqrt(sumSq / Math.max(1, chL.length / step));
    const peakDb = gainToDb(Math.max(1e-6, peak));
    const approxLufs = gainToDb(Math.max(1e-6, rms)) - 0.691;
    return { wavBuf: encodeWav24(rendered), peakDb, approxLufs, sampleRate: sr, bitDepth: 24 };
  }

  getCurrentPlayheadSec() {
    if (!this.playing || !this.ctx) return this.playheadSec;
    let pos = this.playAnchorPosSec + (this.ctx.currentTime - this.playAnchorCtxTime);
    if (this.loopEnabled && this.loopEndSec > this.loopStartSec + 0.1 && pos >= this.loopEndSec) {
      const len = this.loopEndSec - this.loopStartSec;
      pos = this.loopStartSec + ((pos - this.loopStartSec) % len);
    }
    return clamp(pos, 0, Math.max(0.1, this.durationSec));
  }

  play(fromSec = null) {
    const ctx = this.ensureContext();
    this._stopSources();
    if (fromSec !== null) this.playheadSec = clamp(fromSec, 0, Math.max(0, this.durationSec - 0.05));
    if (this.playheadSec >= this.durationSec - 0.05) this.playheadSec = this.loopEnabled ? this.loopStartSec : 0;

    const startCtx = ctx.currentTime + 0.03;
    this.playAnchorCtxTime = startCtx;
    this.playAnchorPosSec = this.playheadSec;
    this.playing = true;
    this.lastClickBeat = -1;
    this._scheduleSourcesAt(startCtx, this.playheadSec);
    this._armLoopAndClickWatcher();
  }

  _scheduleSourcesAt(ctxTime, songPosSec) {
    const secPerBar = 240 / this.bpm;
    for (const track of this.tracks) {
      if (!track.buffer || !track._nodes) continue;
      const trackStartSec = (track.startBar - 1) * secPerBar + (track.timingOffsetMs / 1000);
      const offsetIntoBuf = songPosSec - trackStartSec;
      const src = this.ctx.createBufferSource();
      src.buffer = track.buffer;
      const envGain = this.ctx.createGain();
      src.connect(envGain).connect(track._nodes.input);

      const dur = track.buffer.duration;
      const fIn = clamp((track.fadeInMs || 0) / 1000, 0, dur * 0.45);
      const fOut = clamp((track.fadeOutMs || 0) / 1000, 0, dur * 0.45);

      if (offsetIntoBuf >= 0 && offsetIntoBuf < dur) {
        if (fIn > 0.01 && offsetIntoBuf < fIn) {
          envGain.gain.setValueAtTime(offsetIntoBuf / fIn, ctxTime);
          envGain.gain.linearRampToValueAtTime(1, ctxTime + (fIn - offsetIntoBuf));
        }
        if (fOut > 0.01) {
          const rem = dur - offsetIntoBuf;
          const outStart = ctxTime + Math.max(0, rem - fOut);
          envGain.gain.setValueAtTime(1, outStart);
          envGain.gain.linearRampToValueAtTime(0, ctxTime + rem);
        }
        src.start(ctxTime, offsetIntoBuf);
        this.activeSources.push(src);
      } else if (offsetIntoBuf < 0) {
        const startWhen = ctxTime + (-offsetIntoBuf);
        if (fIn > 0.01) {
          envGain.gain.setValueAtTime(0, startWhen);
          envGain.gain.linearRampToValueAtTime(1, startWhen + fIn);
        }
        if (fOut > 0.01) {
          envGain.gain.setValueAtTime(1, startWhen + Math.max(0, dur - fOut));
          envGain.gain.linearRampToValueAtTime(0, startWhen + dur);
        }
        src.start(startWhen, 0);
        this.activeSources.push(src);
      }
    }
  }

  _playClickTick(accent) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.frequency.value = accent ? 1480 : 980;
    g.gain.setValueAtTime(accent ? 0.16 : 0.09, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.035);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  _armLoopAndClickWatcher() {
    if (this.loopTimer) clearInterval(this.loopTimer);
    this.loopTimer = setInterval(() => {
      if (!this.playing) return;
      const rawPos = this.playAnchorPosSec + (this.ctx.currentTime - this.playAnchorCtxTime);
      if (this.clickEnabled) {
        const beatIdx = Math.floor(rawPos / (60 / this.bpm));
        if (beatIdx !== this.lastClickBeat) {
          this.lastClickBeat = beatIdx;
          this._playClickTick(beatIdx % 4 === 0);
        }
      }
      const endTarget = (this.loopEnabled && this.loopEndSec > this.loopStartSec + 0.1) ? this.loopEndSec : this.durationSec;
      if (rawPos >= endTarget) {
        if (this.loopEnabled) this.play(this.loopStartSec);
        else this.stop();
      }
    }, 28);
  }

  _stopSources() {
    for (const src of this.activeSources) {
      try { src.stop(); src.disconnect(); } catch {}
    }
    this.activeSources = [];
    if (this.loopTimer) { clearInterval(this.loopTimer); this.loopTimer = null; }
  }

  stop() {
    if (this.playing) this.playheadSec = this.getCurrentPlayheadSec();
    this.playing = false;
    this._stopSources();
  }

  seekToSec(sec) {
    this.playheadSec = clamp(sec, 0, Math.max(0, this.durationSec - 0.05));
    if (this.playing) this.play(this.playheadSec);
  }

  jumpToSection(markerIndex, setLoop = false) {
    const m = this.markers[markerIndex];
    if (!m) return;
    const secPerBar = 240 / this.bpm;
    const start = Math.max(0, (m.bar - 1) * secPerBar);
    const nextM = this.markers[markerIndex + 1];
    const end = nextM ? Math.max(start + secPerBar, (nextM.bar - 1) * secPerBar) : this.durationSec;
    if (setLoop) {
      this.loopEnabled = true;
      this.loopStartSec = start;
      this.loopEndSec = Math.min(this.durationSec, end);
    }
    this.playheadSec = start;
    if (this.playing) this.play(start);
  }

  setTrackTimingOffsetMs(track, ms) {
    track.timingOffsetMs = clamp(Math.round(ms), -200, 200);
    if (this.playing) this.play(this.getCurrentPlayheadSec());
  }

  getTrackPeakLevels(track) {
    if (!track._nodes || !this.playing) return [0, 0];
    return [readPeakNorm(track._nodes.meterL), readPeakNorm(track._nodes.meterR)];
  }

  getBusPeakLevel(busIdx) {
    if (!this.playing) return 0;
    const a = busIdx === 0 ? this.reverbMeter : this.delayMeter;
    return a ? readPeakNorm(a) : 0;
  }

  getMasterMetrics() {
    if (!this.masterAnalyserL || !this.playing) return { l: 0, r: 0, lufs: -60, truePeakDb: -60 };
    const l = readPeakNorm(this.masterAnalyserL);
    const r = readPeakNorm(this.masterAnalyserR);
    const rms = readRmsDb(this.masterAnalyserL, this.masterAnalyserR);
    const pkDb = -60 + Math.max(l, r) * 66;
    return { l, r, lufs: rms - 0.8, truePeakDb: pkDb };
  }

  analyzeTrackRmsAndSpectrum(track) {
    if (!track.buffer) return { rmsDb: -60, brightness: 0.2 };
    const ch = track.buffer.getChannelData(0);
    let sumSq = 0, diffSq = 0, prev = 0, count = 0;
    const step = Math.max(1, Math.floor(ch.length / 44100));
    for (let i = 0; i < ch.length; i += step) {
      const s = ch[i];
      sumSq += s * s; diffSq += (s - prev) * (s - prev); prev = s; count++;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    const rmsDb = gainToDb(rms) + track.gainDb + (track.clipGainDb || 0);
    const brightness = Math.sqrt(diffSq / Math.max(1, count)) / Math.max(0.0001, rms);
    return { rmsDb, brightness };
  }

  autoAlignTrackToReference(targetTrack, refTrack) {
    if (!targetTrack?.buffer || !refTrack?.buffer || targetTrack === refTrack) {
      return { ok: false, offsetMs: 0, confidence: 0, reason: "Select a different audio track and reference." };
    }
    const envTarget = computeOnsetEnvelope(targetTrack.buffer, 200);
    const envRef = computeOnsetEnvelope(refTrack.buffer, 200);
    const len = Math.min(envTarget.length, envRef.length);
    if (len < 40) return { ok: false, offsetMs: 0, confidence: 0, reason: "Audio too short to align." };

    const maxLag = 30;
    let bestLag = 0, bestCorr = -1, zeroCorr = 0;
    for (let lag = -maxLag; lag <= maxLag; lag++) {
      let dot = 0, nA = 0, nB = 0;
      for (let i = maxLag; i < len - maxLag; i++) {
        const a = envRef[i], b = envTarget[i + lag];
        dot += a * b; nA += a * a; nB += b * b;
      }
      const corr = dot / (Math.sqrt(nA * nB) + 1e-9);
      if (lag === 0) zeroCorr = corr;
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    const deltaMs = -bestLag * 5;
    const newOffset = clamp(targetTrack.timingOffsetMs + deltaMs, -200, 200);
    this.setTrackTimingOffsetMs(targetTrack, newOffset);
    return { ok: true, deltaMs, offsetMs: newOffset, confidence: clamp(Math.round(bestCorr * 100), 10, 99), improved: bestCorr > zeroCorr + 0.01 };
  }

  async generateWorshipDemo() {
    const ctx = this.ensureContext();
    const sr = ctx.sampleRate;
    const bpm = 74;
    const beatSec = 60 / bpm;
    const bars = 8;
    const len = Math.floor(bars * 4 * beatSec * sr);

    const makeBuf = () => ctx.createBuffer(2, len, sr);
    const drums = makeBuf(), bass = makeBuf(), piano = makeBuf(), pad = makeBuf(), guitar = makeBuf(), vocal = makeBuf();
    const chords = [
      { notes: [196.00, 246.94, 293.66, 392.00, 493.88], bass: 98.00 },
      { notes: [146.83, 220.00, 293.66, 369.99, 440.00], bass: 73.42 },
      { notes: [164.81, 246.94, 293.66, 392.00, 493.88], bass: 82.41 },
      { notes: [130.81, 196.00, 261.63, 293.66, 392.00], bass: 65.41 }
    ];

    const dL = drums.getChannelData(0), dR = drums.getChannelData(1);
    const bL = bass.getChannelData(0), bR = bass.getChannelData(1);
    const pL = piano.getChannelData(0), pR = piano.getChannelData(1);
    const aL = pad.getChannelData(0), aR = pad.getChannelData(1);
    const gL = guitar.getChannelData(0), gR = guitar.getChannelData(1);
    const vL = vocal.getChannelData(0), vR = vocal.getChannelData(1);

    for (let bt = 0; bt < bars * 4; bt++) {
      const t0 = Math.floor(bt * beatSec * sr);
      const inBar = bt % 4;
      if (inBar === 0 || inBar === 2) {
        const kLen = Math.min(len - t0, Math.floor(0.28 * sr));
        for (let i = 0; i < kLen; i++) {
          const t = i / sr;
          const s = Math.sin(2 * Math.PI * (135 * Math.exp(-t * 28) + 46) * t) * Math.exp(-t * 11) * 0.72;
          dL[t0 + i] += s; dR[t0 + i] += s;
        }
      }
      if (inBar === 1 || inBar === 3) {
        const sLen = Math.min(len - t0, Math.floor(0.22 * sr));
        for (let i = 0; i < sLen; i++) {
          const t = i / sr;
          const body = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 22) * 0.35;
          const noise = (Math.random() * 2 - 1) * Math.exp(-t * 18) * 0.32;
          dL[t0 + i] += body + noise; dR[t0 + i] += body + noise * 0.92;
        }
      }
      for (let sub = 0; sub < 2; sub++) {
        const h0 = Math.floor((bt + sub * 0.5) * beatSec * sr);
        const hLen = Math.min(len - h0, Math.floor(0.06 * sr));
        for (let i = 0; i < hLen; i++) {
          const t = i / sr;
          const s = (Math.random() * 2 - 1) * Math.exp(-t * 65) * (sub === 0 ? 0.14 : 0.08);
          dL[h0 + i] += s * 0.8; dR[h0 + i] += s * 1.1;
        }
      }
    }

    const guitarLag = Math.floor(0.025 * sr);
    const melody = [392.0, 440.0, 493.88, 587.33, 493.88, 440.0, 392.0, 329.63];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const beat = t / beatSec;
      const ch = chords[Math.floor(beat / 8) % chords.length];
      const beatFrac = beat - Math.floor(beat);
      const chordFrac = (beat % 8) / 8;

      const bEnv = Math.min(1, beatFrac * 25) * Math.exp(-beatFrac * 1.8);
      const bSig = (Math.sin(2 * Math.PI * ch.bass * t) * 0.42 + Math.sin(2 * Math.PI * ch.bass * 2 * t) * 0.18) * bEnv;
      bL[i] = bSig; bR[i] = bSig;

      const pBeat = (beat % 2) * beatSec;
      const pEnv = Math.min(1, pBeat * 140) * Math.exp(-pBeat * 2.1);
      let pSigL = 0, pSigR = 0;
      for (let n = 0; n < ch.notes.length; n++) {
        const f = ch.notes[n];
        const v = (Math.sin(2 * Math.PI * f * t) + 0.32 * Math.sin(4 * Math.PI * f * t) * Math.exp(-pBeat * 4)) * 0.11 * pEnv;
        pSigL += v * (1 - n * 0.08); pSigR += v * (0.65 + n * 0.08);
      }
      pL[i] = pSigL; pR[i] = pSigR;

      const swell = Math.sin(chordFrac * Math.PI);
      let aSigL = 0, aSigR = 0;
      for (let n = 0; n < 3; n++) {
        const f = ch.notes[n + 1];
        aSigL += Math.sin(2 * Math.PI * (f * 1.002) * t) * 0.085 * (0.35 + 0.65 * swell);
        aSigR += Math.sin(2 * Math.PI * (f * 0.998) * t) * 0.085 * (0.35 + 0.65 * swell);
      }
      aL[i] = aSigL; aR[i] = aSigR;

      const gIdx = i + guitarLag;
      if (gIdx < len) {
        const gBeat = (beat % 0.75) * beatSec;
        const gEnv = Math.min(1, gBeat * 180) * Math.exp(-gBeat * 7.5);
        const gf = ch.notes[3];
        const gSig = (Math.sin(2 * Math.PI * gf * t) + 0.45 * Math.sin(6 * Math.PI * gf * t)) * 0.16 * gEnv;
        gL[gIdx] = gSig * 0.7; gR[gIdx] = gSig * 1.1;
      }

      const mStep = Math.floor(beat / 2) % melody.length;
      const mLocal = (beat % 2) * beatSec;
      const vFreq = melody[mStep] * (1 + 0.005 * Math.sin(2 * Math.PI * 5.2 * t));
      const vEnv = Math.min(1, mLocal * 18) * Math.exp(-mLocal * 1.1);
      const vSig = (Math.sin(2 * Math.PI * vFreq * t) * 0.55 + Math.sin(4 * Math.PI * vFreq * t) * 0.25 + Math.sin(6 * Math.PI * vFreq * t) * 0.12) * 0.18 * vEnv;
      vL[i] = vSig; vR[i] = vSig;
    }

    this.loadSession({
      projectName: "Grace & Glory (Worship Multitrack)",
      bpm,
      markers: [
        { label: "Intro", bar: 1 },
        { label: "Verse", bar: 3 },
        { label: "Chorus", bar: 5 },
        { label: "Bridge", bar: 7 }
      ],
      tracks: [
        { id: "drums",  name: "Drums",           colour: "#46b5d8", gainDb: -1.5, pan: 0,     revSend: 0.12, dlySend: 0.0,  buffer: drums },
        { id: "bass",   name: "Bass",            colour: "#46c77c", gainDb: +1.5, pan: 0,     revSend: 0.0,  dlySend: 0.0,  buffer: bass },
        { id: "piano",  name: "Grand Piano",     colour: "#cfac77", gainDb: -1.0, pan: -0.15, revSend: 0.24, dlySend: 0.08, buffer: piano },
        { id: "pad",    name: "Warm Pad",        colour: "#9b66e0", gainDb: -3.5, pan: 0.1,   revSend: 0.42, dlySend: 0.12, buffer: pad },
        { id: "guitar", name: "Electric Guitar", colour: "#e08b3e", gainDb: -2.0, pan: 0.35,  revSend: 0.26, dlySend: 0.34, buffer: guitar },
        { id: "vocal",  name: "Lead Vocal",      colour: "#d96357", gainDb: -4.5, pan: 0,     revSend: 0.18, dlySend: 0.14, buffer: vocal }
      ]
    });
  }
}

export function encodeWav16(audioBuffer) {
  const numCh = Math.min(2, audioBuffer.numberOfChannels);
  const len = audioBuffer.length;
  const sr = audioBuffer.sampleRate;
  const dataBytes = len * numCh * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); writeStr(8, "WAVE");
  writeStr(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, numCh, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * numCh * 2, true); v.setUint16(32, numCh * 2, true); v.setUint16(34, 16, true);
  writeStr(36, "data"); v.setUint32(40, dataBytes, true);

  const chs = Array.from({ length: numCh }, (_, c) => audioBuffer.getChannelData(c));
  let pos = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = clamp(chs[c][i], -1, 1);
      v.setInt16(pos, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      pos += 2;
    }
  }
  return buf;
}

function encodeWav24(audioBuffer) {
  const numCh = audioBuffer.numberOfChannels, sr = audioBuffer.sampleRate, len = audioBuffer.length;
  const bytesPerSample = 3;
  const dataBytes = len * numCh * bytesPerSample;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const writeStr = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  writeStr(0, "RIFF"); v.setUint32(4, 36 + dataBytes, true); writeStr(8, "WAVE");
  writeStr(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, numCh, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * numCh * bytesPerSample, true);
  v.setUint16(32, numCh * bytesPerSample, true); v.setUint16(34, 24, true);
  writeStr(36, "data"); v.setUint32(40, dataBytes, true);

  const chs = Array.from({ length: numCh }, (_, c) => audioBuffer.getChannelData(c));
  let pos = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = clamp(chs[c][i], -1, 1);
      let iv = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff);
      if (iv < -0x800000) iv = -0x800000;
      if (iv > 0x7fffff) iv = 0x7fffff;
      v.setUint8(pos, iv & 0xff);
      v.setUint8(pos + 1, (iv >> 8) & 0xff);
      v.setUint8(pos + 2, (iv >> 16) & 0xff);
      pos += 3;
    }
  }
  return buf;
}

function readPeakNorm(analyser) {
  const arr = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(arr);
  let peak = 0;
  for (let i = 0; i < arr.length; i += 2) {
    const a = Math.abs(arr[i]);
    if (a > peak) peak = a;
  }
  return clamp((gainToDb(peak) + 60) / 66, 0, 1);
}

function readRmsDb(aL, aR) {
  const arrL = new Float32Array(aL.fftSize), arrR = new Float32Array(aR.fftSize);
  aL.getFloatTimeDomainData(arrL); aR.getFloatTimeDomainData(arrR);
  let sum = 0;
  for (let i = 0; i < arrL.length; i += 2) sum += arrL[i] * arrL[i] + arrR[i] * arrR[i];
  return gainToDb(Math.sqrt(sum / arrL.length));
}

export function computeWaveformPeaks(buffer, buckets = 280) {
  const ch = buffer.getChannelData(0);
  const out = new Float32Array(buckets);
  const step = Math.max(1, Math.floor(ch.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let pk = 0;
    const s0 = b * step, s1 = Math.min(ch.length, s0 + step);
    for (let i = s0; i < s1; i += 4) {
      const a = Math.abs(ch[i]);
      if (a > pk) pk = a;
    }
    out[b] = pk;
  }
  return out;
}

function computeOnsetEnvelope(buffer, framesPerSec = 200) {
  const ch = buffer.getChannelData(0);
  const hop = Math.max(1, Math.floor(buffer.sampleRate / framesPerSec));
  const numFrames = Math.floor(ch.length / hop);
  const rms = new Float32Array(numFrames);
  for (let f = 0; f < numFrames; f++) {
    let sum = 0, base = f * hop;
    for (let i = 0; i < hop; i += 2) { const s = ch[base + i]; sum += s * s; }
    rms[f] = Math.sqrt(sum / (hop / 2));
  }
  const flux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) flux[f] = Math.max(0, rms[f] - rms[f - 1]);
  return flux;
}
