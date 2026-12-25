// Interactive 7-Band Touch Revamp EQ Canvas + Live FFT Spectrum Analyzer

import { REVAMP_BAND_META, clamp } from "./audio-engine.js";

export const EQ_PRESETS = [
  {
    name: "Vocal Clarity",
    bands: [
      { enabled: true, frequencyHz: 95, q: 0.71 },
      { enabled: false, frequencyHz: 110, gainDb: 0 },
      { enabled: true, frequencyHz: 260, gainDb: -3.2, q: 1.4 },
      { enabled: false, frequencyHz: 900, gainDb: 0, q: 1.0 },
      { enabled: true, frequencyHz: 3500, gainDb: 3.0, q: 1.2 },
      { enabled: true, frequencyHz: 10500, gainDb: 2.5 },
      { enabled: false, frequencyHz: 16000, q: 0.71 }
    ]
  },
  {
    name: "Warm Piano",
    bands: [
      { enabled: true, frequencyHz: 55, q: 0.71 },
      { enabled: true, frequencyHz: 110, gainDb: 1.8 },
      { enabled: true, frequencyHz: 320, gainDb: -1.8, q: 1.2 },
      { enabled: false, frequencyHz: 850, gainDb: 0, q: 1.0 },
      { enabled: true, frequencyHz: 2800, gainDb: 1.5, q: 1.0 },
      { enabled: true, frequencyHz: 9500, gainDb: 1.4 },
      { enabled: false, frequencyHz: 16000, q: 0.71 }
    ]
  },
  {
    name: "Tight Bass",
    bands: [
      { enabled: true, frequencyHz: 34, q: 0.71 },
      { enabled: true, frequencyHz: 68, gainDb: 2.4 },
      { enabled: true, frequencyHz: 210, gainDb: -2.5, q: 1.5 },
      { enabled: true, frequencyHz: 820, gainDb: 2.2, q: 1.2 },
      { enabled: false, frequencyHz: 3000, gainDb: 0, q: 1.0 },
      { enabled: false, frequencyHz: 8000, gainDb: 0 },
      { enabled: true, frequencyHz: 4200, q: 0.71 }
    ]
  },
  {
    name: "Drum Punch",
    bands: [
      { enabled: true, frequencyHz: 32, q: 0.71 },
      { enabled: true, frequencyHz: 75, gainDb: 2.8 },
      { enabled: true, frequencyHz: 380, gainDb: -3.0, q: 1.4 },
      { enabled: false, frequencyHz: 900, gainDb: 0, q: 1.0 },
      { enabled: true, frequencyHz: 4200, gainDb: 2.6, q: 1.1 },
      { enabled: true, frequencyHz: 11000, gainDb: 2.0 },
      { enabled: false, frequencyHz: 16000, q: 0.71 }
    ]
  },
  {
    name: "Worship Pad Air",
    bands: [
      { enabled: true, frequencyHz: 120, q: 0.71 },
      { enabled: false, frequencyHz: 120, gainDb: 0 },
      { enabled: true, frequencyHz: 280, gainDb: -2.4, q: 1.1 },
      { enabled: true, frequencyHz: 1200, gainDb: -1.5, q: 0.9 },
      { enabled: false, frequencyHz: 3500, gainDb: 0, q: 1.0 },
      { enabled: true, frequencyHz: 9000, gainDb: 3.4 },
      { enabled: false, frequencyHz: 16000, q: 0.71 }
    ]
  },
  {
    name: "Electric Guitar Cut",
    bands: [
      { enabled: true, frequencyHz: 110, q: 0.71 },
      { enabled: false, frequencyHz: 120, gainDb: 0 },
      { enabled: true, frequencyHz: 250, gainDb: -2.2, q: 1.3 },
      { enabled: true, frequencyHz: 1800, gainDb: 2.4, q: 1.2 },
      { enabled: true, frequencyHz: 4400, gainDb: 1.6, q: 1.3 },
      { enabled: false, frequencyHz: 10000, gainDb: 0 },
      { enabled: true, frequencyHz: 9500, q: 0.71 }
    ]
  },
  {
    name: "Flat",
    bands: REVAMP_BAND_META.map((m) => ({ enabled: false, frequencyHz: m.defaultFreq, gainDb: 0, q: m.defaultQ }))
  }
];

const MIN_F = 20;
const MAX_F = 20000;
const LOG_MIN = Math.log10(MIN_F);
const LOG_MAX = Math.log10(MAX_F);

export function freqToX(f, w) {
  return ((Math.log10(clamp(f, MIN_F, MAX_F)) - LOG_MIN) / (LOG_MAX - LOG_MIN)) * w;
}
export function xToFreq(x, w) {
  const norm = clamp(x / Math.max(1, w), 0, 1);
  return Math.pow(10, LOG_MIN + norm * (LOG_MAX - LOG_MIN));
}
export function dbToY(db, h) {
  return h * 0.5 - (clamp(db, -18, 18) / 18) * (h * 0.42);
}
export function yToDb(y, h) {
  return clamp(((h * 0.5 - y) / (h * 0.42)) * 18, -18, 18);
}

export function drawMiniEqCurve(canvas, track) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth || 120;
  const h = canvas.clientHeight || 36;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  c.save();
  c.scale(dpr, dpr);
  c.clearRect(0, 0, w, h);

  // Zero dB line
  c.strokeStyle = "rgba(207, 172, 119, 0.25)";
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(0, h * 0.5);
  c.lineTo(w, h * 0.5);
  c.stroke();

  const pts = sampleEqResponse(track, 64);
  c.strokeStyle = track.eq.enabled ? "#cfac77" : "#6c675d";
  c.lineWidth = 1.8;
  c.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const x = (i / (pts.length - 1)) * w;
    const y = h * 0.5 - (clamp(pts[i], -18, 18) / 18) * (h * 0.42);
    if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
  }
  c.stroke();
  c.restore();
}

export function sampleEqResponse(track, numPts = 180) {
  const out = new Float32Array(numPts);
  if (!track || !track.eq.enabled) return out;
  const freqs = new Float32Array(numPts);
  for (let i = 0; i < numPts; i++) {
    freqs[i] = Math.pow(10, LOG_MIN + (i / (numPts - 1)) * (LOG_MAX - LOG_MIN));
  }
  if (track._nodes && track._nodes.filters) {
    const mag = new Float32Array(numPts);
    const phase = new Float32Array(numPts);
    for (let bIdx = 0; bIdx < 7; bIdx++) {
      if (!track.eq.bands[bIdx].enabled) continue;
      track._nodes.filters[bIdx].getFrequencyResponse(freqs, mag, phase);
      for (let i = 0; i < numPts; i++) {
        out[i] += 20 * Math.log10(Math.max(1e-5, mag[i]));
      }
    }
  }
  return out;
}

export class TouchEqCanvas {
  constructor(canvas, onBandChange, onBandSelect) {
    this.canvas = canvas;
    this.onBandChange = onBandChange;
    this.onBandSelect = onBandSelect;
    this.track = null;
    this.selectedBand = 2;
    this.draggingBand = -1;
    this.lastTapTime = 0;
    this.lastTapBand = -1;
    this._bindEvents();
  }

  setTrack(track, selectedBand = 2) {
    this.track = track;
    this.selectedBand = selectedBand;
    this.render();
  }

  _bindEvents() {
    const el = this.canvas;
    const getPos = (ev) => {
      const r = el.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top, w: r.width, h: r.height };
    };

    el.addEventListener("pointerdown", (ev) => {
      if (!this.track) return;
      el.setPointerCapture(ev.pointerId);
      const { x, y, w, h } = getPos(ev);

      // Find nearest band node within 34px touch radius
      let best = -1, bestDist = 36;
      this.track.eq.bands.forEach((b, idx) => {
        const bx = freqToX(b.frequencyHz, w);
        const by = b.isFilter ? h * 0.5 : dbToY(b.gainDb, h);
        const d = Math.hypot(x - bx, y - by);
        if (d < bestDist) { bestDist = d; best = idx; }
      });

      if (best >= 0) {
        const now = performance.now();
        if (best === this.lastTapBand && now - this.lastTapTime < 320) {
          // Double-tap resets band gain to 0 dB or toggles filter off
          const b = this.track.eq.bands[best];
          b.gainDb = 0;
          if (b.isFilter) b.enabled = !b.enabled;
          this.onBandChange(best, b);
          this.lastTapTime = 0;
          return;
        }
        this.lastTapBand = best;
        this.lastTapTime = now;
        this.draggingBand = best;
        this.selectedBand = best;
        this.track.eq.enabled = true;
        this.track.eq.bands[best].enabled = true;
        this.onBandSelect(best);
        this.onBandChange(best, this.track.eq.bands[best]);
      }
    });

    el.addEventListener("pointermove", (ev) => {
      if (this.draggingBand < 0 || !this.track) return;
      const { x, y, w, h } = getPos(ev);
      const b = this.track.eq.bands[this.draggingBand];
      b.frequencyHz = Math.round(xToFreq(x, w));
      if (!b.isFilter) {
        let db = yToDb(y, h);
        if (Math.abs(db) < 0.55) db = 0; // Gentle 0 dB snap on EQ drag!
        b.gainDb = Math.round(db * 10) / 10;
      }
      this.onBandChange(this.draggingBand, b);
    });

    const endDrag = () => { this.draggingBand = -1; };
    el.addEventListener("pointerup", endDrag);
    el.addEventListener("pointercancel", endDrag);
  }

  render() {
    const el = this.canvas;
    const w = el.clientWidth;
    const h = el.clientHeight;
    if (w < 10 || h < 10) return;
    const dpr = window.devicePixelRatio || 1;
    if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
      el.width = Math.round(w * dpr);
      el.height = Math.round(h * dpr);
    }
    const c = el.getContext("2d");
    c.save();
    c.scale(dpr, dpr);
    c.clearRect(0, 0, w, h);

    // Grid lines: frequencies & dB
    const gridFreqs = [30, 60, 100, 200, 500, 1000, 2000, 5000, 10000, 16000];
    c.font = "600 10px ui-monospace, monospace";
    c.textAlign = "center";
    for (const f of gridFreqs) {
      const gx = freqToX(f, w);
      c.strokeStyle = "rgba(235, 229, 213, 0.08)";
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(gx, 0); c.lineTo(gx, h); c.stroke();
      c.fillStyle = "rgba(167, 160, 144, 0.65)";
      c.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, gx, h - 8);
    }

    const gridDbs = [-12, -6, 0, 6, 12];
    c.textAlign = "left";
    for (const db of gridDbs) {
      const gy = dbToY(db, h);
      c.strokeStyle = db === 0 ? "rgba(207, 172, 119, 0.4)" : "rgba(235, 229, 213, 0.08)";
      c.lineWidth = db === 0 ? 1.5 : 1;
      c.beginPath(); c.moveTo(0, gy); c.lineTo(w, gy); c.stroke();
      c.fillStyle = db === 0 ? "#cfac77" : "rgba(167, 160, 144, 0.55)";
      c.fillText(db > 0 ? `+${db}` : `${db}dB`, 8, gy - 4);
    }

    if (!this.track) { c.restore(); return; }

    // Live Real-Time FFT Spectrum Analyzer behind EQ curve
    if (this.track._nodes && this.track._nodes.analyser) {
      const analyser = this.track._nodes.analyser;
      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      const nyq = analyser.context.sampleRate * 0.5;
      c.beginPath();
      c.moveTo(0, h);
      for (let i = 1; i < bins.length; i++) {
        const f = (i / bins.length) * nyq;
        if (f < MIN_F || f > MAX_F) continue;
        const x = freqToX(f, w);
        const y = h - (bins[i] / 255) * (h * 0.78);
        c.lineTo(x, y);
      }
      c.lineTo(w, h);
      c.closePath();
      const grad = c.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, "rgba(70, 199, 124, 0.34)");
      grad.addColorStop(1, "rgba(70, 181, 216, 0.04)");
      c.fillStyle = grad;
      c.fill();
    }

    // Combined 7-band EQ Response Curve
    const pts = sampleEqResponse(this.track, 200);
    c.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = (i / (pts.length - 1)) * w;
      const y = dbToY(pts[i], h);
      if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
    }
    c.strokeStyle = this.track.eq.enabled ? "#f3d08d" : "rgba(167, 160, 144, 0.5)";
    c.lineWidth = 2.8;
    c.stroke();

    // Fill area between curve and 0 dB line
    c.lineTo(w, dbToY(0, h));
    c.lineTo(0, dbToY(0, h));
    c.closePath();
    c.fillStyle = this.track.eq.enabled ? "rgba(207, 172, 119, 0.14)" : "rgba(167, 160, 144, 0.05)";
    c.fill();

    // 7 Draggable Glowing Nodes
    this.track.eq.bands.forEach((b, idx) => {
      const meta = REVAMP_BAND_META[idx];
      const bx = freqToX(b.frequencyHz, w);
      const by = b.isFilter ? dbToY(0, h) : dbToY(b.gainDb, h);
      const isSel = idx === this.selectedBand;
      const active = this.track.eq.enabled && b.enabled;
      const rad = isSel ? 17 : 13;

      if (isSel) {
        c.beginPath();
        c.arc(bx, by, rad + 7, 0, Math.PI * 2);
        c.fillStyle = `${meta.color}33`;
        c.fill();
      }
      c.beginPath();
      c.arc(bx, by, rad, 0, Math.PI * 2);
      c.fillStyle = active ? meta.color : "#232b27";
      c.fill();
      c.lineWidth = isSel ? 2.6 : 1.6;
      c.strokeStyle = isSel ? "#fff" : (active ? "#f3d08d" : "#6b5a45");
      c.stroke();

      c.fillStyle = active ? "#101513" : "#ebe5d5";
      c.font = "800 10px -apple-system, sans-serif";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(`${idx + 1}`, bx, by);
    });
    c.restore();
  }
}
