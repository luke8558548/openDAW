// Prosody Touch Web Audio Multi-Track Mix Engine
// Real 7-Band Revamp EQ (matching Prosody Studio EqWindow.h), Aux Hall Reverb & Stereo Delay,
// Per-Track Micro-Timing Slip, Transient Auto-Alignment, LUFS Metering & Mastering Limiter.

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

export function makeDefaultEq() {
  return {
    enabled: true,
    bands: REVAMP_BAND_META.map((m) => ({
      key: m.key,
      enabled: false,
      frequencyHz: m.defaultFreq,
      gainDb: m.defaultGain,
      q: m.defaultQ,
      order: 1,
      isFilter: m.isFilter
    }))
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

export function dbToGain(db) {
  return db <= -59.5 ? 0 : Math.pow(10, Math.min(6, db) / 20);
}

export function gainToDb(g) {
  return (!Number.isFinite(g) || g <= 0.0001) ? -60 : clamp(20 * Math.log10(g), -60, 6);
}

export function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function round2(v) { return Math.round(v * 100) / 100; }

export class ProsodyMixEngine {
  constructor() {
    this.ctx = null;
    this.tracks = [];
    this.projectName = "No Session";
    this.bpm = 74;
    this.markers = [];
    this.durationSec = 0;

    this.playing = false;
    this.loopEnabled = true;
    this.loopStartSec = 0;
    this.loopEndSec = 0;
    this.playheadSec = 0;
    this.playAnchorCtxTime = 0;
    this.playAnchorPosSec = 0;

    this.masterGainDb = 0.0;
    this.masterDim = false;
    this.masterMono = false;
    this.masterLimiterOn = true;

    this.masterBus = null;
    this.masterGainNode = null;
    this.limiterNode = null;
    this.masterSplitter = null;
    this.masterAnalyserL = null;
    this.masterAnalyserR = null;
    this.reverbSendBus = null;
    this.delaySendBus = null;
    this.activeSources = [];
    this.loopTimer = null;
  }

  ensureContext() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: "interactive" });
      this._buildMasterBus();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _buildMasterBus() {
    const ctx = this.ctx;
    this.masterBus = ctx.createGain();
    this.masterGainNode = ctx.createGain();
    this.limiterNode = ctx.createDynamicsCompressor();
    this.limiterNode.threshold.value = -1.2;
    this.limiterNode.knee.value = 3;
    this.limiterNode.ratio.value = 14;
    this.limiterNode.attack.value = 0.003;
    this.limiterNode.release.value = 0.14;

    this.masterSplitter = ctx.createChannelSplitter(2);
    this.masterAnalyserL = ctx.createAnalyser();
    this.masterAnalyserR = ctx.createAnalyser();
    this.masterAnalyserL.fftSize = 1024;
    this.masterAnalyserR.fftSize = 1024;

    // Synthesized lush Studio Hall Reverb Bus
    this.reverbSendBus = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = this._makeHallImpulse(ctx, 2.4, 2.8);
    const revHighCut = ctx.createBiquadFilter();
    revHighCut.type = "lowpass";
    revHighCut.frequency.value = 6200;
    const revRet = ctx.createGain();
    revRet.gain.value = 0.65;
    this.reverbSendBus.connect(convolver).connect(revHighCut).connect(revRet).connect(this.masterBus);

    // Tempo-Synced Stereo Delay Bus
    this.delaySendBus = ctx.createGain();
    this.delayNodeL = ctx.createDelay(2.0);
    this.delayNodeR = ctx.createDelay(2.0);
    this.delayNodeL.delayTime.value = 60 / this.bpm / 2;
    this.delayNodeR.delayTime.value = (60 / this.bpm) * 0.75;
    const delayFbL = ctx.createGain(); delayFbL.gain.value = 0.34;
    const delayFbR = ctx.createGain(); delayFbR.gain.value = 0.34;
    const delayTone = ctx.createBiquadFilter(); delayTone.type = "lowpass"; delayTone.frequency.value = 3800;
    const delayRet = ctx.createGain(); delayRet.gain.value = 0.55;
    this.delaySendBus.connect(this.delayNodeL);
    this.delaySendBus.connect(this.delayNodeR);
    this.delayNodeL.connect(delayFbL).connect(this.delayNodeR);
    this.delayNodeR.connect(delayFbR).connect(this.delayNodeL);
    this.delayNodeL.connect(delayTone);
    this.delayNodeR.connect(delayTone);
    delayTone.connect(delayRet).connect(this.masterBus);

    this._rewireMasterChain();
    this._applyMasterGain();
  }

  _rewireMasterChain() {
    if (!this.ctx || !this.masterBus) return;
    try { this.masterBus.disconnect(); } catch {}
    try { this.masterGainNode.disconnect(); } catch {}
    try { this.limiterNode.disconnect(); } catch {}

    this.masterBus.connect(this.masterGainNode);
    const outNode = this.masterLimiterOn ? this.limiterNode : this.masterGainNode;
    if (this.masterLimiterOn) this.masterGainNode.connect(this.limiterNode);
    outNode.channelCount = this.masterMono ? 1 : 2;
    outNode.channelCountMode = this.masterMono ? "explicit" : "max";
    outNode.connect(this.ctx.destination);
    outNode.connect(this.masterSplitter);
    this.masterSplitter.connect(this.masterAnalyserL, 0);
    this.masterSplitter.connect(this.masterAnalyserR, 1);
  }

  _makeHallImpulse(ctx, seconds, decay) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.5;
      }
    }
    return buf;
  }

  _applyMasterGain() {
    if (!this.masterGainNode) return;
    const db = this.masterGainDb + (this.masterDim ? -12 : 0);
    this.masterGainNode.gain.setTargetAtTime(dbToGain(db), this.ctx.currentTime, 0.015);
  }

  setMasterGainDb(db) {
    this.masterGainDb = clamp(db, -60, 6);
    this._applyMasterGain();
  }
  setMasterDim(on) { this.masterDim = on; this._applyMasterGain(); }
  setMasterMono(on) { this.masterMono = on; this._rewireMasterChain(); }
  setMasterLimiter(on) { this.masterLimiterOn = on; this._rewireMasterChain(); }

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
    const gainNode = ctx.createGain();
    const panNode = ctx.createStereoPanner();
    const revSend = ctx.createGain();
    const dlySend = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;
    const splitter = ctx.createChannelSplitter(2);
    const meterL = ctx.createAnalyser(); meterL.fftSize = 512;
    const meterR = ctx.createAnalyser(); meterR.fftSize = 512;

    let prev = input;
    for (const f of filters) { prev.connect(f); prev = f; }
    prev.connect(gainNode);
    gainNode.connect(panNode);
    panNode.connect(this.masterBus);
    panNode.connect(analyser);
    panNode.connect(splitter);
    splitter.connect(meterL, 0);
    splitter.connect(meterR, 1);
    gainNode.connect(revSend).connect(this.reverbSendBus);
    gainNode.connect(dlySend).connect(this.delaySendBus);

    track._nodes = { input, filters, gainNode, panNode, revSend, dlySend, analyser, meterL, meterR };
    this.syncTrackDsp(track);
  }

  syncAllTrackDsp() {
    for (const t of this.tracks) this.syncTrackDsp(t);
  }

  syncTrackDsp(track) {
    if (!track._nodes || !this.ctx) return;
    const now = this.ctx.currentTime;
    const anySolo = this.tracks.some((t) => t.solo);
    const audible = anySolo ? track.solo : !track.mute;
    const totalDb = track.gainDb + (track.clipGainDb || 0);
    const sign = track.phaseInvert ? -1 : 1;
    const g = audible ? dbToGain(totalDb) * sign : 0;

    track._nodes.gainNode.gain.setTargetAtTime(g, now, 0.012);
    track._nodes.panNode.pan.setTargetAtTime(clamp(track.pan, -1, 1), now, 0.012);
    track._nodes.revSend.gain.setTargetAtTime(audible ? clamp(track.revSend, 0, 1) * 0.85 : 0, now, 0.015);
    track._nodes.dlySend.gain.setTargetAtTime(audible ? clamp(track.dlySend, 0, 1) * 0.75 : 0, now, 0.015);

    track.eq.bands.forEach((b, idx) => {
      const f = track._nodes.filters[idx];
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

    this.tracks = tracks.map((t, idx) => {
      const tr = {
        id: t.id || `tr_${idx + 1}`,
        name: t.name || `Track ${idx + 1}`,
        kind: t.kind || "audio",
        colour: t.colour || TRACK_PALETTE[idx % TRACK_PALETTE.length],
        gainDb: Number.isFinite(t.gainDb) ? clamp(t.gainDb, -60, 6) : 0,
        clipGainDb: Number.isFinite(t.clipGainDb) ? clamp(t.clipGainDb, -12, 12) : 0,
        pan: Number.isFinite(t.pan) ? clamp(t.pan, -1, 1) : 0,
        mute: Boolean(t.mute),
        solo: Boolean(t.solo),
        phaseInvert: Boolean(t.phaseInvert),
        revSend: Number.isFinite(t.revSend) ? clamp(t.revSend, 0, 1) : 0.14,
        dlySend: Number.isFinite(t.dlySend) ? clamp(t.dlySend, 0, 1) : 0.0,
        startBar: Math.max(1, Number(t.startBar) || 1),
        timingOffsetMs: Number.isFinite(t.timingOffsetMs) ? clamp(t.timingOffsetMs, -200, 200) : 0,
        eq: t.eq ? eqFromProsodyJson(t.eq) : makeDefaultEq(),
        stemPath: t.stemPath || "",
        midiPath: t.midiPath || null,
        buffer: t.buffer || null,
        peaks: null
      };
      if (tr.buffer) tr.peaks = computeWaveformPeaks(tr.buffer, 240);
      this._buildTrackNodes(tr);
      return tr;
    });

    this.durationSec = this.tracks.reduce((mx, t) => {
      const barStart = (t.startBar - 1) * (240 / this.bpm);
      return Math.max(mx, barStart + (t.buffer ? t.buffer.duration : 0));
    }, 16 * (60 / this.bpm));
    this.loopStartSec = 0;
    this.loopEndSec = this.durationSec;
    this.playheadSec = 0;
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
    this._scheduleSourcesAt(startCtx, this.playheadSec);
    this._armLoopWatcher();
  }

  _scheduleSourcesAt(ctxTime, songPosSec) {
    const secPerBar = 240 / this.bpm;
    for (const track of this.tracks) {
      if (!track.buffer || !track._nodes) continue;
      const trackStartSec = (track.startBar - 1) * secPerBar + (track.timingOffsetMs / 1000);
      const offsetIntoBuf = songPosSec - trackStartSec;
      const src = this.ctx.createBufferSource();
      src.buffer = track.buffer;
      src.connect(track._nodes.input);

      if (offsetIntoBuf >= 0 && offsetIntoBuf < track.buffer.duration) {
        src.start(ctxTime, offsetIntoBuf);
        this.activeSources.push(src);
      } else if (offsetIntoBuf < 0) {
        src.start(ctxTime + (-offsetIntoBuf), 0);
        this.activeSources.push(src);
      }
    }
  }

  _armLoopWatcher() {
    if (this.loopTimer) clearInterval(this.loopTimer);
    this.loopTimer = setInterval(() => {
      if (!this.playing) return;
      const rawPos = this.playAnchorPosSec + (this.ctx.currentTime - this.playAnchorCtxTime);
      const endTarget = (this.loopEnabled && this.loopEndSec > this.loopStartSec + 0.1) ? this.loopEndSec : this.durationSec;
      if (rawPos >= endTarget) {
        if (this.loopEnabled) {
          this.play(this.loopStartSec);
        } else {
          this.stop();
        }
      }
    }, 35);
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

  getMasterMetrics() {
    if (!this.masterAnalyserL || !this.playing) return { l: 0, r: 0, lufs: -60 };
    const l = readPeakNorm(this.masterAnalyserL);
    const r = readPeakNorm(this.masterAnalyserR);
    const rms = readRmsDb(this.masterAnalyserL, this.masterAnalyserR);
    return { l, r, lufs: rms - 0.8 };
  }

  analyzeTrackRmsAndSpectrum(track) {
    if (!track.buffer) return { rmsDb: -60, lowRatio: 0.2, highRatio: 0.2 };
    const ch = track.buffer.getChannelData(0);
    let sumSq = 0;
    const step = Math.max(1, Math.floor(ch.length / 44100));
    let count = 0;
    let diffSq = 0;
    let prev = 0;
    for (let i = 0; i < ch.length; i += step) {
      const s = ch[i];
      sumSq += s * s;
      diffSq += (s - prev) * (s - prev);
      prev = s;
      count++;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    const rmsDb = gainToDb(rms) + track.gainDb + (track.clipGainDb || 0);
    const brightness = Math.sqrt(diffSq / Math.max(1, count)) / Math.max(0.0001, rms);
    return { rmsDb, brightness };
  }

  // Real Onset-Envelope Cross-Correlation Audio Timing Aligner (-150ms .. +150ms)
  autoAlignTrackToReference(targetTrack, refTrack) {
    if (!targetTrack?.buffer || !refTrack?.buffer || targetTrack === refTrack) {
      return { ok: false, offsetMs: 0, confidence: 0, reason: "Select a different audio track and reference." };
    }
    const envTarget = computeOnsetEnvelope(targetTrack.buffer, 200); // 5ms frames
    const envRef = computeOnsetEnvelope(refTrack.buffer, 200);
    const len = Math.min(envTarget.length, envRef.length);
    if (len < 40) return { ok: false, offsetMs: 0, confidence: 0, reason: "Audio too short to align." };

    const maxLagFrames = 30; // +/- 150ms at 5ms/frame
    let bestLag = 0;
    let bestCorr = -1;
    let zeroCorr = 0;

    for (let lag = -maxLagFrames; lag <= maxLagFrames; lag++) {
      let dot = 0, nA = 0, nB = 0;
      for (let i = maxLagFrames; i < len - maxLagFrames; i++) {
        const a = envRef[i];
        const b = envTarget[i + lag];
        dot += a * b;
        nA += a * a;
        nB += b * b;
      }
      const corr = dot / (Math.sqrt(nA * nB) + 1e-9);
      if (lag === 0) zeroCorr = corr;
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }

    // If target onset occurs at i + bestLag relative to ref at i, shifting target by -bestLag*5ms aligns them!
    const deltaMs = -bestLag * 5;
    const newOffset = clamp(targetTrack.timingOffsetMs + deltaMs, -200, 200);
    this.setTrackTimingOffsetMs(targetTrack, newOffset);
    const confidence = clamp(Math.round(bestCorr * 100), 10, 99);
    return { ok: true, deltaMs, offsetMs: newOffset, confidence, improved: bestCorr > zeroCorr + 0.01 };
  }

  // Instant Built-In 6-Track Musical Worship Multitrack Demo (with intentional raw mix + 25ms guitar drag!)
  async generateWorshipDemo() {
    const ctx = this.ensureContext();
    const sr = ctx.sampleRate;
    const bpm = 74;
    const beatSec = 60 / bpm;
    const bars = 8;
    const totalSec = bars * 4 * beatSec;
    const len = Math.floor(totalSec * sr);

    const makeBuf = () => ctx.createBuffer(2, len, sr);
    const drums = makeBuf(), bass = makeBuf(), piano = makeBuf(), pad = makeBuf(), guitar = makeBuf(), vocal = makeBuf();

    // Chord progression in G major: G -> D -> Em7 -> C2 (2 bars each)
    const chords = [
      { root: 196.00, notes: [196.00, 246.94, 293.66, 392.00, 493.88], bass: 98.00 },  // G
      { root: 146.83, notes: [146.83, 220.00, 293.66, 369.99, 440.00], bass: 73.42 },  // D
      { root: 164.81, notes: [164.81, 246.94, 293.66, 392.00, 493.88], bass: 82.41 },  // Em7
      { root: 130.81, notes: [130.81, 196.00, 261.63, 293.66, 392.00], bass: 65.41 }   // Cadd9
    ];

    const dL = drums.getChannelData(0), dR = drums.getChannelData(1);
    const bL = bass.getChannelData(0), bR = bass.getChannelData(1);
    const pL = piano.getChannelData(0), pR = piano.getChannelData(1);
    const aL = pad.getChannelData(0), aR = pad.getChannelData(1);
    const gL = guitar.getChannelData(0), gR = guitar.getChannelData(1);
    const vL = vocal.getChannelData(0), vR = vocal.getChannelData(1);

    // 1. Drums (Kick on 1 & 3+, Snare on 2 & 4, 8th Hats)
    const totalBeats = bars * 4;
    for (let bt = 0; bt < totalBeats; bt++) {
      const t0 = Math.floor(bt * beatSec * sr);
      const inBar = bt % 4;
      // Kick
      if (inBar === 0 || inBar === 2) {
        const kLen = Math.min(len - t0, Math.floor(0.28 * sr));
        for (let i = 0; i < kLen; i++) {
          const t = i / sr;
          const freq = 135 * Math.exp(-t * 28) + 46;
          const s = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 11) * 0.72;
          dL[t0 + i] += s; dR[t0 + i] += s;
        }
      }
      // Snare
      if (inBar === 1 || inBar === 3) {
        const sLen = Math.min(len - t0, Math.floor(0.22 * sr));
        for (let i = 0; i < sLen; i++) {
          const t = i / sr;
          const body = Math.sin(2 * Math.PI * 185 * t) * Math.exp(-t * 22) * 0.35;
          const noise = (Math.random() * 2 - 1) * Math.exp(-t * 18) * 0.32;
          dL[t0 + i] += body + noise; dR[t0 + i] += body + noise * 0.92;
        }
      }
      // 8th Hi-Hat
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

    // 2. Bass, Piano, Warm Pad, Electric Guitar (25ms late on purpose for Timing Helper!), Lead Vocal Melody
    const guitarLagSamples = Math.floor(0.025 * sr); // +25ms intentionally late so Auto-Align snaps it!
    const melody = [392.0, 440.0, 493.88, 587.33, 493.88, 440.0, 392.0, 329.63];

    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const beat = t / beatSec;
      const chordIdx = Math.floor(beat / 8) % chords.length;
      const ch = chords[chordIdx];
      const beatFrac = beat - Math.floor(beat);
      const chordFrac = (beat % 8) / 8;

      // Warm Sub/Finger Bass (slightly muddy 180Hz harmonic)
      const bEnv = Math.min(1, beatFrac * 25) * Math.exp(-beatFrac * 1.8);
      const bSig = (Math.sin(2 * Math.PI * ch.bass * t) * 0.42 + Math.sin(2 * Math.PI * ch.bass * 2 * t) * 0.18) * bEnv;
      bL[i] = bSig; bR[i] = bSig;

      // Grand Piano chords every 2 beats
      const pBeat = (beat % 2) * beatSec;
      const pEnv = Math.min(1, pBeat * 140) * Math.exp(-pBeat * 2.1);
      let pSigL = 0, pSigR = 0;
      for (let n = 0; n < ch.notes.length; n++) {
        const f = ch.notes[n];
        const v = (Math.sin(2 * Math.PI * f * t) + 0.32 * Math.sin(4 * Math.PI * f * t) * Math.exp(-pBeat * 4)) * 0.11 * pEnv;
        pSigL += v * (1 - n * 0.08);
        pSigR += v * (0.65 + n * 0.08);
      }
      pL[i] = pSigL; pR[i] = pSigR;

      // Lush Warm Shimmer Pad
      const swell = Math.sin(chordFrac * Math.PI);
      let aSigL = 0, aSigR = 0;
      for (let n = 0; n < 3; n++) {
        const f = ch.notes[n + 1];
        aSigL += Math.sin(2 * Math.PI * (f * 1.002) * t) * 0.085 * (0.35 + 0.65 * swell);
        aSigR += Math.sin(2 * Math.PI * (f * 0.998) * t) * 0.085 * (0.35 + 0.65 * swell);
      }
      aL[i] = aSigL; aR[i] = aSigR;

      // Electric Guitar Dotted-8th Pluck (written 25ms late!)
      const gIdx = i + guitarLagSamples;
      if (gIdx < len) {
        const gBeat = (beat % 0.75) * beatSec;
        const gEnv = Math.min(1, gBeat * 180) * Math.exp(-gBeat * 7.5);
        const gf = ch.notes[3];
        const gSig = (Math.sin(2 * Math.PI * gf * t) + 0.45 * Math.sin(6 * Math.PI * gf * t)) * 0.16 * gEnv;
        gL[gIdx] = gSig * 0.7; gR[gIdx] = gSig * 1.1;
      }

      // Expressive Lead Vocal Formant Melody (slightly buried raw level so AI Vocal Clarity shines!)
      const mStep = Math.floor(beat / 2) % melody.length;
      const mLocal = (beat % 2) * beatSec;
      const vFreq = melody[mStep] * (1 + 0.005 * Math.sin(2 * Math.PI * 5.2 * t));
      const vEnv = Math.min(1, mLocal * 18) * Math.exp(-mLocal * 1.1);
      const vSig = (Math.sin(2 * Math.PI * vFreq * t) * 0.55 + Math.sin(4 * Math.PI * vFreq * t) * 0.25 + Math.sin(6 * Math.PI * vFreq * t) * 0.12) * 0.18 * vEnv;
      vL[i] = vSig; vR[i] = vSig;
    }

    this.loadSession({
      projectName: "Grace & Glory (Worship Demo)",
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

function readPeakNorm(analyser) {
  const arr = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(arr);
  let peak = 0;
  for (let i = 0; i < arr.length; i += 2) {
    const a = Math.abs(arr[i]);
    if (a > peak) peak = a;
  }
  const db = gainToDb(peak);
  return clamp((db + 60) / 66, 0, 1);
}

function readRmsDb(aL, aR) {
  const arrL = new Float32Array(aL.fftSize);
  const arrR = new Float32Array(aR.fftSize);
  aL.getFloatTimeDomainData(arrL);
  aR.getFloatTimeDomainData(arrR);
  let sum = 0;
  for (let i = 0; i < arrL.length; i += 2) sum += arrL[i] * arrL[i] + arrR[i] * arrR[i];
  const rms = Math.sqrt(sum / arrL.length);
  return gainToDb(rms);
}

export function computeWaveformPeaks(buffer, buckets = 240) {
  const ch = buffer.getChannelData(0);
  const out = new Float32Array(buckets);
  const step = Math.max(1, Math.floor(ch.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let pk = 0;
    const s0 = b * step;
    const s1 = Math.min(ch.length, s0 + step);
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
    let sum = 0;
    const base = f * hop;
    for (let i = 0; i < hop; i += 2) {
      const s = ch[base + i];
      sum += s * s;
    }
    rms[f] = Math.sqrt(sum / (hop / 2));
  }
  const flux = new Float32Array(numFrames);
  for (let f = 1; f < numFrames; f++) {
    flux[f] = Math.max(0, rms[f] - rms[f - 1]);
  }
  return flux;
}
