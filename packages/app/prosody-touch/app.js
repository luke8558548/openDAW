// Prosody Touch v4.4 — Pro Tablet DAW Controller
// 5 Integrated Views: ARRANGE Timeline + Inspector | PRO MIX CONSOLE + Aux Buses | STRIP & 7-BAND EQ | DUAL-WAVE TIMING | AI MIX COPILOT

import { readZip, createZip } from "./zip.js";
import {
  ProsodyMixEngine,
  REVAMP_BAND_META,
  TRACK_PALETTE,
  clamp,
  dbToGain,
  gainToDb,
  eqToProsodyJson
} from "./audio-engine.js";
import { TouchEqCanvas, EQ_PRESETS, drawMiniEqCurve } from "./eq-canvas.js";
import {
  AI_QUICK_ACTIONS,
  diagnoseMix,
  processAiPrompt,
  runQuickAiAction,
  snapshotMixState,
  restoreMixState
} from "./ai-mix.js";
import {
  saveSessionToIdb,
  loadSessionSummaryFromIdb,
  loadFullSessionFromIdb
} from "./idb-autosave.js";

const engine = new ProsodyMixEngine();
let activeView = "arrange";
let selectedTrackIdx = 0;
let selectedEqBand = 2;
let activeSectionIdx = 0;
let inspectorOpen = true;
let snapToBar = true;
let timelineZoom = 1.0;
let eqCanvasController = null;
const undoStack = [];
const redoStack = [];
const meterDomMap = new Map();
const grDomMap = new Map();
const busMeterMap = new Map();
const miniEqMap = new Map();
const arrangeWaveMap = new Map();

// Key dB magnetic latches matching Prosody Stage & Prosody Remote (-60..+6 dB)
const DB_DETENTS = [
  { db: 0,   radius: 2.3, strong: true },
  { db: -6,  radius: 1.0, strong: false },
  { db: -12, radius: 0.9, strong: false },
  { db: -24, radius: 0.8, strong: false }
];

function snapDbWithLatch(rawDb) {
  for (const d of DB_DETENTS) {
    if (Math.abs(rawDb - d.db) <= d.radius) return { db: d.db, latched: d.db, strong: d.strong };
  }
  return { db: Math.round(rawDb * 10) / 10, latched: null, strong: false };
}

function dbToNorm(db) { return clamp((db + 60) / 66, 0, 1); }
function normToDb(n)  { return clamp(-60 + n * 66, -60, 6); }
function fmtDb(db)    { return db <= -59.5 ? "-inf" : Math.abs(db) < 0.15 ? "0.0 dB" : `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`; }
function fmtPan(p)    { return Math.abs(p) < 0.03 ? "C" : p < 0 ? `L${Math.round(-p * 100)}` : `R${Math.round(p * 100)}`; }
function fmtFreq(f)   { return f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 1 : 2)}k` : `${Math.round(f)}Hz`; }
function vibrate(ms = 10) { try { if (navigator.vibrate) navigator.vibrate(ms); } catch {} }
function toast(msg) { const el = document.getElementById("status-toast"); if (el) el.textContent = msg; }

function pushUndoSnapshot() {
  if (!engine.tracks.length) return;
  undoStack.push(snapshotMixState(engine));
  if (undoStack.length > 30) undoStack.shift();
  redoStack.length = 0;
  updateUndoRedoButtons();
  scheduleOfflineAutosave();
}

let autosaveTimer = null;
function scheduleOfflineAutosave() {
  if (!engine.tracks.length) return;
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    saveSessionToIdb(engine, snapshotMixState(engine), mixSnapshots).catch(() => {});
  }, 2200);
}

async function resumeOfflineSession() {
  const rec = await loadFullSessionFromIdb();
  if (!rec) { toast("No auto-saved offline session found."); return; }
  toast(`Restoring offline session "${rec.projectName}"…`);
  const ctx = engine.ensureContext();
  const rebuilt = rec.tracks.map((st, idx) => {
    const chCount = Math.max(1, (st.channels || []).length);
    const frameLen = chCount > 0 && st.channels[0] ? st.channels[0].length : 48000;
    const ab = ctx.createBuffer(chCount, frameLen, st.sampleRate || 48000);
    for (let c = 0; c < chCount; c++) {
      if (st.channels[c]) ab.getChannelData(c).set(st.channels[c]);
    }
    return {
      id: st.id || `track_${idx}`,
      name: st.name || `Track ${idx + 1}`,
      color: st.color || TRACK_PALETTE[idx % TRACK_PALETTE.length],
      startBar: st.startBar || 1,
      stackName: st.stackName || "",
      groupId: st.groupId || 0,
      buffer: ab
    };
  });
  engine.loadTracks(rebuilt, {
    projectName: rec.projectName || "Resumed Session",
    bpm: rec.bpm || 120,
    markers: rec.markers || []
  });
  if (rec.mixState) restoreMixState(engine, rec.mixState);
  onSessionReady(`Resumed offline auto-saved session "${rec.projectName}" (${rebuilt.length} tracks)`);
  if (rec.mixSnapshots) {
    mixSnapshots.A = rec.mixSnapshots.A || mixSnapshots.A;
    mixSnapshots.B = rec.mixSnapshots.B || null;
    mixSnapshots.C = rec.mixSnapshots.C || null;
    updateMixSnapshotButtons();
  }
}

function updateUndoRedoButtons() {
  const u = document.getElementById("btn-undo");
  const r = document.getElementById("btn-redo");
  const aiU = document.getElementById("btn-ai-undo");
  if (u) u.disabled = undoStack.length === 0;
  if (r) r.disabled = redoStack.length === 0;
  if (aiU) aiU.disabled = undoStack.length === 0;
}

// ============================================================================
// SESSION IMPORT (.lukedaw from Prosody Studio Mac OR Raw Audio Stems)
// ============================================================================
async function handlePickedFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  toast("Loading session audio…");
  const ctx = engine.ensureContext();

  const zipFile = files.find((f) => /\.(lukedaw|zip)$/i.test(f.name));
  if (zipFile) {
    try {
      const map = await readZip(await zipFile.arrayBuffer());
      const normKey = (k) => k.replace(/^\.?\//, "").toLowerCase();
      const byNorm = new Map();
      for (const [k, v] of map.entries()) byNorm.set(normKey(k), { k, v });

      let manifestEntry = null;
      for (const [nk, item] of byNorm.entries()) {
        if (nk === "tablet/manifest.json" || nk.endsWith("/tablet/manifest.json")) { manifestEntry = item; break; }
      }
      if (!manifestEntry) {
        for (const [nk, item] of byNorm.entries()) {
          if (nk === "project.json" || nk.endsWith("/project.json")) { manifestEntry = item; break; }
        }
      }

      const dec = new TextDecoder();
      const manifest = manifestEntry ? JSON.parse(dec.decode(manifestEntry.v)) : null;
      const rootPrefix = manifestEntry
        ? manifestEntry.k.slice(0, manifestEntry.k.length - (manifestEntry.k.toLowerCase().endsWith("tablet/manifest.json") ? "tablet/manifest.json".length : "project.json".length))
        : "";
      let projectJson = null;
      const projEntry = byNorm.get(normKey(rootPrefix + "project.json"));
      if (projEntry) { try { projectJson = JSON.parse(dec.decode(projEntry.v)); } catch {} }

      const loadedTracks = [];
      if (manifest && Array.isArray(manifest.tracks)) {
        for (let i = 0; i < manifest.tracks.length; i++) {
          const mt = manifest.tracks[i];
          const pt = (projectJson && Array.isArray(projectJson.tracks)) ? projectJson.tracks[i] : null;
          let buffer = null;
          if (mt.stem) {
            const found = byNorm.get(normKey(rootPrefix + mt.stem)) || byNorm.get(normKey(mt.stem));
            if (found) {
              try {
                buffer = await ctx.decodeAudioData(found.v.buffer.slice(found.v.byteOffset, found.v.byteOffset + found.v.byteLength));
              } catch {}
            }
          }
          const gainDb = Number.isFinite(Number(mt.gainDb))
            ? Number(mt.gainDb)
            : gainToDb(Number.isFinite(Number(mt.volume)) ? Number(mt.volume) : 1);
          const sends = mt.sends || pt?.sends || [];
          const revSend = Array.isArray(sends) && sends[0] ? clamp(dbToGain(Number(sends[0].levelDb ?? -18)), 0, 1) : 0.14;
          const dlySend = Array.isArray(sends) && sends[1] ? clamp(dbToGain(Number(sends[1].levelDb ?? -24)), 0, 1) : 0.0;

          loadedTracks.push({
            id: mt.id || `tr_${i + 1}`,
            name: mt.name || `Track ${i + 1}`,
            kind: mt.kind || "audio",
            colour: mt.colour || TRACK_PALETTE[i % TRACK_PALETTE.length],
            gainDb,
            pan: Number(mt.pan) || 0,
            mute: Boolean(mt.mute),
            solo: Boolean(mt.solo),
            revSend, dlySend,
            startBar: Number(mt.startBar) || 1,
            timingOffsetMs: Number(mt.timingOffsetMs) || 0,
            fadeInMs: Number(mt.fadeInMs) || 0,
            fadeOutMs: Number(mt.fadeOutMs) || 0,
            eq: mt.eq || pt?.eq || null,
            strip: mt.strip || pt?.strip || null,
            stemPath: mt.stem || "",
            midiPath: mt.midi || null,
            buffer
          });
        }
      } else {
        let idx = 0;
        for (const [k, bytes] of map.entries()) {
          if (!/\.(wav|mp3|m4a|aif|aiff|flac|ogg)$/i.test(k)) continue;
          try {
            const buffer = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
            loadedTracks.push({ id: `stem_${++idx}`, name: k.split("/").pop().replace(/\.[^.]+$/, ""), buffer });
          } catch {}
        }
      }

      if (!loadedTracks.length) { toast("No playable audio stems found in that package."); return; }
      const markers = Array.isArray(manifest?.markers)
        ? manifest.markers.map((m) => ({ label: m.label || m.name || "Section", bar: Math.max(1, Number(m.bar) || 1) }))
        : [];
      engine.loadSession({
        projectName: manifest?.project || zipFile.name.replace(/\.(lukedaw|zip)$/i, ""),
        bpm: manifest?.tempo || 120,
        markers,
        tracks: loadedTracks
      });
      onSessionReady(`Loaded "${engine.projectName}" (${loadedTracks.length} tracks) from Prosody Studio`);
      return;
    } catch (err) {
      toast(`Could not read .lukedaw: ${err.message}`);
      return;
    }
  }

  const audioFiles = files.filter((f) => /\.(wav|aif|aiff|mp3|m4a|flac|ogg)$/i.test(f.name));
  if (!audioFiles.length) { toast("Pick a .lukedaw package or audio stems (WAV, MP3, M4A, FLAC)."); return; }
  const loaded = [];
  for (let i = 0; i < audioFiles.length; i++) {
    try {
      const buf = await ctx.decodeAudioData(await audioFiles[i].arrayBuffer());
      loaded.push({ id: `stem_${i + 1}`, name: audioFiles[i].name.replace(/\.[^.]+$/, ""), colour: TRACK_PALETTE[i % TRACK_PALETTE.length], buffer: buf });
    } catch {}
  }
  if (!loaded.length) { toast("Could not decode those audio files."); return; }
  engine.loadSession({
    projectName: audioFiles.length === 1 ? loaded[0].name : `Stems Session (${loaded.length} tracks)`,
    bpm: 120,
    markers: [{ label: "Intro", bar: 1 }, { label: "Verse", bar: 5 }, { label: "Chorus", bar: 9 }, { label: "Bridge", bar: 13 }],
    tracks: loaded
  });
  onSessionReady(`Loaded ${loaded.length} audio stems ready to arrange & mix`);
  scheduleOfflineAutosave();
}

function downloadBlob(blob, filename) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

function exportMixToMac() {
  if (!engine.tracks.length) { toast("Load a session first before exporting."); return; }
  const tracksPayload = engine.tracks.map((t) => ({
    id: t.id, name: t.name, kind: t.kind, colour: t.colour,
    volume: Math.round(dbToGain(t.gainDb) * 10000) / 10000,
    gainDb: Math.round(t.gainDb * 100) / 100,
    clipGainDb: Math.round((t.clipGainDb || 0) * 100) / 100,
    pan: Math.round(t.pan * 1000) / 1000,
    mute: t.mute, solo: t.solo, startBar: t.startBar,
    timingOffsetMs: t.timingOffsetMs, fadeInMs: t.fadeInMs, fadeOutMs: t.fadeOutMs,
    stem: t.stemPath || `stems/${t.id}.wav`,
    midi: t.midiPath || null,
    eq: eqToProsodyJson(t.eq),
    strip: t.strip,
    sends: [
      { busIndex: 0, enabled: t.revSend > 0.01, levelDb: Math.round(gainToDb(Math.max(0.001, t.revSend)) * 10) / 10 },
      { busIndex: 1, enabled: t.dlySend > 0.01, levelDb: Math.round(gainToDb(Math.max(0.001, t.dlySend)) * 10) / 10 }
    ]
  }));

  const basePayload = {
    format: "tabletdaw-import/2",
    app: "Prosody Touch v4.4",
    project: engine.projectName,
    tempo: engine.bpm,
    revision: `touch-mix-${Date.now()}`,
    masterGainDb: Math.round(engine.masterGainDb * 100) / 100,
    markers: engine.markers.map((m) => ({ label: m.label, name: m.label, bar: m.bar, colour: "#cfac77" })),
    tracks: tracksPayload
  };

  const zipBuf = createZip([
    { name: "tablet/manifest.json", data: JSON.stringify(basePayload, null, 2) },
    { name: "project.json", data: JSON.stringify({ ...basePayload, format: "lukedaw/1" }, null, 2) }
  ]);
  const safeName = engine.projectName.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Prosody_Mix";
  downloadBlob(new Blob([zipBuf], { type: "application/octet-stream" }), `${safeName}_Mix.lukedaw`);
  toast(`Exported ${safeName}_Mix.lukedaw — pull into Prosody Studio on Mac (all Mac plugins stay intact!)`);
}

async function bounceStereoWav() {
  if (!engine.tracks.length) { toast("Load a session first before bouncing."); return; }
  toast("Rendering offline 24-bit / 48 kHz Stereo WAV (with Reverb & Delay buses)…");
  try {
    const res = await engine.renderStereoWavBounce();
    const wavBuf = res instanceof ArrayBuffer ? res : res.wavBuf;
    const safeName = engine.projectName.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Prosody_Mix";
    downloadBlob(new Blob([wavBuf], { type: "audio/wav" }), `${safeName}_24bit_Mix.wav`);
    const meta = res?.approxLufs !== undefined
      ? ` (${res.approxLufs.toFixed(1)} LUFS, ${res.peakDb.toFixed(1)} dB Peak)`
      : "";
    toast(`Bounced 24-bit/48kHz ${safeName}_24bit_Mix.wav${meta} — ready to share!`);
  } catch (err) {
    toast(`WAV bounce failed: ${err.message}`);
  }
}

// ============================================================================
// F7: INSTANT MIX SNAPSHOTS (A / B / C) WITH LOCALSTORAGE PERSISTENCE
// ============================================================================
const mixSnapshots = { A: null, B: null, C: null };
let activeMixSlot = "A";

function snapStorageKey() {
  const safe = (engine.projectName || "default").replace(/[^a-zA-Z0-9_-]+/g, "_");
  return `prosody_touch_snaps_${safe}`;
}

function persistMixSnapshots() {
  try { localStorage.setItem(snapStorageKey(), JSON.stringify(mixSnapshots)); } catch {}
}

function loadMixSnapshotsForSession() {
  mixSnapshots.A = null; mixSnapshots.B = null; mixSnapshots.C = null;
  try {
    const raw = localStorage.getItem(snapStorageKey());
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.A) mixSnapshots.A = parsed.A;
      if (parsed.B) mixSnapshots.B = parsed.B;
      if (parsed.C) mixSnapshots.C = parsed.C;
    }
  } catch {}
  if (!mixSnapshots.A && engine.tracks.length) {
    mixSnapshots.A = snapshotMixState(engine);
    persistMixSnapshots();
  }
  activeMixSlot = "A";
  updateMixSnapshotButtons();
}

function updateMixSnapshotButtons() {
  ["A", "B", "C"].forEach((slot) => {
    const btn = document.getElementById(`btn-snap-${slot.toLowerCase()}`);
    if (!btn) return;
    btn.classList.toggle("saved", Boolean(mixSnapshots[slot]));
    btn.classList.toggle("active", activeMixSlot === slot && Boolean(mixSnapshots[slot]));
    btn.title = mixSnapshots[slot]
      ? `Recall Mix Snapshot ${slot} (click Save to overwrite)`
      : `Tap to save current mix into Snapshot ${slot}`;
  });
}

function handleMixSnapshotTap(slot) {
  if (!engine.tracks.length) { toast("Load a session first to use Mix A/B/C snapshots."); return; }
  vibrate(12);
  if (!mixSnapshots[slot]) {
    mixSnapshots[slot] = snapshotMixState(engine);
    activeMixSlot = slot;
    persistMixSnapshots();
    updateMixSnapshotButtons();
    toast(`Saved current mix into Snapshot ${slot} — tap A / B / C to A/B compare!`);
  } else {
    pushUndoSnapshot();
    restoreMixState(engine, mixSnapshots[slot]);
    activeMixSlot = slot;
    updateMixSnapshotButtons();
    renderAllViews();
    toast(`Recalled Mix Snapshot ${slot} (all faders, pans, 7-Band EQ, Strip & Aux Buses)`);
  }
}

function overwriteActiveMixSnapshot() {
  if (!engine.tracks.length) { toast("Load a session first."); return; }
  vibrate(16);
  mixSnapshots[activeMixSlot] = snapshotMixState(engine);
  persistMixSnapshots();
  updateMixSnapshotButtons();
  toast(`Updated Mix Snapshot ${activeMixSlot} with current console settings.`);
}

// ============================================================================
// SESSION & VIEW ROUTING
// ============================================================================
function onSessionReady(msg) {
  selectedTrackIdx = 0;
  activeSectionIdx = 0;
  undoStack.length = 0;
  redoStack.length = 0;
  updateUndoRedoButtons();
  loadMixSnapshotsForSession();
  document.getElementById("song-subtitle").textContent = `${engine.projectName} · ${engine.tracks.length} tracks`;
  document.getElementById("lcd-bpm").textContent = `${Math.round(engine.bpm)} BPM`;
  document.getElementById("view-welcome").classList.add("hidden");
  renderSectionBar();
  renderAllViews();
  switchView(activeView);
  addChatMessage("ai", `Session "${engine.projectName}" loaded (${engine.tracks.length} tracks). Explore Arrange, Mix Console + Aux Buses, Strip & 7-Band EQ, Dual-Wave Timing, or tell me what to adjust!`);
  toast(msg);
}

function switchView(viewName) {
  activeView = viewName;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
  if (!engine.tracks.length) return;
  ["arrange", "mix", "eq", "timing", "ai"].forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle("hidden", v !== viewName);
  });
  if (viewName === "arrange") renderArrangeView();
  else if (viewName === "mix") renderMixer();
  else if (viewName === "eq") { renderEqView(); requestAnimationFrame(() => eqCanvasController?.render()); }
  else if (viewName === "timing") renderTimingView();
  else if (viewName === "ai") renderAiDiagnostics();
}

function renderAllViews() {
  if (!engine.tracks.length) return;
  renderArrangeView();
  renderMixer();
  renderEqView();
  renderTimingView();
  renderAiDiagnostics();
}

function renderSectionBar() {
  const wrap = document.getElementById("section-chips");
  wrap.innerHTML = "";
  engine.markers.forEach((m, idx) => {
    const btn = document.createElement("button");
    btn.className = `sec-chip${idx === activeSectionIdx ? " active" : ""}`;
    btn.textContent = `${m.label} (B${m.bar})`;
    btn.onclick = () => {
      activeSectionIdx = idx;
      engine.jumpToSection(idx, engine.loopEnabled);
      vibrate(8);
      renderSectionBar();
      if (activeView === "arrange") drawArrangeRuler();
      toast(`Jumped to ${m.label} (Bar ${m.bar})${engine.loopEnabled ? " — Loop active" : ""}`);
    };
    wrap.appendChild(btn);
  });
}

// ============================================================================
// VIEW 1: ARRANGE TIMELINE + LOGIC-STYLE INSPECTOR
// ============================================================================
function renderArrangeView() {
  if (!engine.tracks.length) return;
  const insp = document.getElementById("arrange-inspector");
  insp.classList.toggle("hidden", !inspectorOpen);
  renderArrangeInspector();

  const listEl = document.getElementById("arrange-tracks");
  listEl.innerHTML = "";
  arrangeWaveMap.clear();

  engine.tracks.forEach((tr, idx) => {
    const row = document.createElement("div");
    row.className = `arr-track-row${idx === selectedTrackIdx ? " selected" : ""}`;
    row.style.minHeight = `${Math.round(76 * clamp(timelineZoom, 0.75, 1.5))}px`;
    row.innerHTML = `
      <div class="arr-track-head">
        <div class="arr-track-stripe" style="background:${tr.colour}"></div>
        <div class="arr-head-top">
          <span class="arr-track-name" title="${tr.name}">${tr.name}</span>
          <span class="arr-track-db">${fmtDb(tr.gainDb)}</span>
        </div>
        <div class="arr-head-btns">
          <button class="arr-mini-btn m${tr.mute ? " active" : ""}">M</button>
          <button class="arr-mini-btn s${tr.solo ? " active" : ""}">S</button>
          <button class="arr-mini-btn fx" title="Open Strip & 7-Band EQ">EQ</button>
        </div>
      </div>
      <div class="arr-lane"><canvas></canvas></div>
    `;

    row.onclick = () => {
      selectedTrackIdx = idx;
      document.querySelectorAll(".arr-track-row").forEach((r, ri) => r.classList.toggle("selected", ri === idx));
      renderArrangeInspector();
    };

    row.querySelector(".arr-mini-btn.m").onclick = (e) => {
      e.stopPropagation();
      pushUndoSnapshot();
      tr.mute = !tr.mute;
      engine.syncAllTrackDsp();
      e.currentTarget.classList.toggle("active", tr.mute);
      vibrate(8);
    };
    row.querySelector(".arr-mini-btn.s").onclick = (e) => {
      e.stopPropagation();
      pushUndoSnapshot();
      tr.solo = !tr.solo;
      engine.syncAllTrackDsp();
      e.currentTarget.classList.toggle("active", tr.solo);
      vibrate(8);
    };
    row.querySelector(".arr-mini-btn.fx").onclick = (e) => {
      e.stopPropagation();
      selectedTrackIdx = idx;
      switchView("eq");
    };

    const lane = row.querySelector(".arr-lane");
    const canvas = lane.querySelector("canvas");
    arrangeWaveMap.set(tr.id, { canvas, track: tr });

    // Tap anywhere on waveform lane to select track & jump playhead!
    lane.addEventListener("pointerdown", (e) => {
      selectedTrackIdx = idx;
      const r = lane.getBoundingClientRect();
      const norm = clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
      let sec = norm * engine.durationSec;
      if (snapToBar) {
        const beatSec = 60 / engine.bpm;
        sec = Math.round(sec / beatSec) * beatSec;
      }
      engine.seekToSec(sec);
      renderArrangeInspector();
      drawArrangeRuler();
      drawAllArrangeWaveforms();
    });

    listEl.appendChild(row);
  });

  requestAnimationFrame(() => {
    drawArrangeRuler();
    drawAllArrangeWaveforms();
  });
}

function renderArrangeInspector() {
  const insp = document.getElementById("arrange-inspector");
  const tr = engine.tracks[selectedTrackIdx];
  if (!insp || !tr) return;

  insp.innerHTML = `
    <div class="insp-card">
      <div class="insp-title"><span>SELECTED TRACK</span><span style="color:${tr.colour}">${tr.name}</span></div>
      <div class="insp-row"><span>Volume</span><strong id="insp-vol-lbl">${fmtDb(tr.gainDb)}</strong></div>
      <input id="insp-vol" class="eq-range" type="range" min="-48" max="6" step="0.5" value="${tr.gainDb}" />
      <div class="insp-row"><span>Pan</span><strong id="insp-pan-lbl">${fmtPan(tr.pan)}</strong></div>
      <input id="insp-pan" class="eq-range" type="range" min="-1" max="1" step="0.02" value="${tr.pan}" />
      <div class="insp-row"><span>Hall Reverb Send</span><strong id="insp-rev-lbl">${Math.round(tr.revSend * 100)}%</strong></div>
      <input id="insp-rev" class="eq-range" type="range" min="0" max="1" step="0.02" value="${tr.revSend}" />
    </div>
    <div class="insp-card">
      <div class="insp-title"><span>REGION &amp; FADES</span><span>${tr.reversed ? "REV" : "FWD"}</span></div>
      <div class="insp-row"><span>Clip Gain</span><strong id="insp-cg-lbl">${(tr.clipGainDb || 0) >= 0 ? "+" : ""}${(tr.clipGainDb || 0).toFixed(1)} dB</strong></div>
      <input id="insp-cg" class="eq-range" type="range" min="-12" max="12" step="0.5" value="${tr.clipGainDb || 0}" />
      <div class="insp-row"><span>Fade In</span><strong id="insp-fi-lbl">${Math.round(tr.fadeInMs || 0)} ms</strong></div>
      <input id="insp-fi" class="eq-range" type="range" min="0" max="2000" step="20" value="${tr.fadeInMs || 0}" />
      <div class="insp-row"><span>Fade Out</span><strong id="insp-fo-lbl">${Math.round(tr.fadeOutMs || 0)} ms</strong></div>
      <input id="insp-fo" class="eq-range" type="range" min="0" max="2000" step="20" value="${tr.fadeOutMs || 0}" />
      <div class="insp-row"><span>Timing Slip</span><strong>${tr.timingOffsetMs > 0 ? "+" : ""}${tr.timingOffsetMs} ms</strong></div>
    </div>
    <div class="insp-card">
      <div class="insp-title"><span>ACTIVE PROCESSING</span></div>
      <div class="insp-badge-row">
        <button class="fx-dot-badge${tr.eq.enabled ? " on" : ""}" id="insp-go-eq">7-BAND EQ</button>
        <button class="fx-dot-badge${tr.strip.compOn ? " on" : ""}" id="insp-go-comp">COMP</button>
        <button class="fx-dot-badge${tr.strip.tapeOn ? " on" : ""}" id="insp-go-tape">TAPE</button>
        <button class="fx-dot-badge${tr.strip.deEssOn ? " on" : ""}" id="insp-go-deess">DE-ESS</button>
      </div>
    </div>
  `;

  document.getElementById("insp-vol").oninput = (e) => {
    let v = parseFloat(e.target.value);
    if (Math.abs(v) < 0.7) v = 0;
    tr.gainDb = v;
    document.getElementById("insp-vol-lbl").textContent = fmtDb(v);
    engine.syncTrackDsp(tr);
  };
  document.getElementById("insp-pan").oninput = (e) => {
    let p = parseFloat(e.target.value);
    if (Math.abs(p) < 0.05) p = 0;
    tr.pan = p;
    document.getElementById("insp-pan-lbl").textContent = fmtPan(p);
    engine.syncTrackDsp(tr);
  };
  document.getElementById("insp-rev").oninput = (e) => {
    tr.revSend = parseFloat(e.target.value);
    document.getElementById("insp-rev-lbl").textContent = `${Math.round(tr.revSend * 100)}%`;
    engine.syncTrackDsp(tr);
  };
  document.getElementById("insp-cg").oninput = (e) => {
    tr.clipGainDb = parseFloat(e.target.value);
    document.getElementById("insp-cg-lbl").textContent = `${tr.clipGainDb >= 0 ? "+" : ""}${tr.clipGainDb.toFixed(1)} dB`;
    engine.syncTrackDsp(tr);
  };
  document.getElementById("insp-fi").oninput = (e) => {
    tr.fadeInMs = parseInt(e.target.value, 10);
    document.getElementById("insp-fi-lbl").textContent = `${tr.fadeInMs} ms`;
    drawAllArrangeWaveforms();
  };
  document.getElementById("insp-fo").oninput = (e) => {
    tr.fadeOutMs = parseInt(e.target.value, 10);
    document.getElementById("insp-fo-lbl").textContent = `${tr.fadeOutMs} ms`;
    drawAllArrangeWaveforms();
  };
  ["insp-go-eq", "insp-go-comp", "insp-go-tape", "insp-go-deess"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.onclick = () => switchView("eq");
  });
}

function drawArrangeRuler() {
  const el = document.getElementById("ruler-canvas");
  if (!el || !engine.durationSec) return;
  const w = el.clientWidth, h = el.clientHeight;
  if (w < 10 || h < 10) return;
  const dpr = window.devicePixelRatio || 1;
  if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) {
    el.width = Math.round(w * dpr); el.height = Math.round(h * dpr);
  }
  const c = el.getContext("2d");
  c.save(); c.scale(dpr, dpr); c.clearRect(0, 0, w, h);

  // Cycle/Loop amber bar along top
  if (engine.loopEnabled && engine.loopEndSec > engine.loopStartSec) {
    const lx0 = (engine.loopStartSec / engine.durationSec) * w;
    const lx1 = (engine.loopEndSec / engine.durationSec) * w;
    c.fillStyle = "rgba(207, 172, 119, 0.35)";
    c.fillRect(lx0, 0, Math.max(4, lx1 - lx0), 9);
    c.fillStyle = "#cfac77";
    c.fillRect(lx0, 0, Math.max(4, lx1 - lx0), 2.5);
  }

  // Bar ticks & numbers
  const secPerBar = 240 / engine.bpm;
  const numBars = Math.max(4, Math.ceil(engine.durationSec / secPerBar));
  c.font = "700 10px ui-monospace, monospace";
  c.fillStyle = "#a7a090";
  for (let b = 0; b <= numBars; b++) {
    const x = ((b * secPerBar) / engine.durationSec) * w;
    c.strokeStyle = "rgba(235, 229, 213, 0.22)";
    c.beginPath(); c.moveTo(x, 12); c.lineTo(x, h); c.stroke();
    c.fillText(`${b + 1}`, x + 4, h - 6);
  }

  // Section Markers
  engine.markers.forEach((m) => {
    const mx = (((m.bar - 1) * secPerBar) / engine.durationSec) * w;
    c.fillStyle = "#46b5d8";
    c.fillRect(mx, 10, 2, h - 10);
    c.fillStyle = "#f3d08d";
    c.fillText(m.label, mx + 5, 20);
  });

  // Playhead triangle
  const px = (engine.getCurrentPlayheadSec() / engine.durationSec) * w;
  c.fillStyle = "#f3d08d";
  c.beginPath(); c.moveTo(px - 6, 0); c.lineTo(px + 6, 0); c.lineTo(px, 11); c.closePath(); c.fill();
  c.strokeStyle = "#f3d08d"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(px, 10); c.lineTo(px, h); c.stroke();
  c.restore();
}

function drawAllArrangeWaveforms() {
  if (!engine.durationSec) return;
  const playNorm = engine.getCurrentPlayheadSec() / engine.durationSec;
  const secPerBar = 240 / engine.bpm;
  const numBars = Math.max(4, Math.ceil(engine.durationSec / secPerBar));

  for (const { canvas, track } of arrangeWaveMap.values()) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 10 || h < 10) continue;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    const c = canvas.getContext("2d");
    c.save(); c.scale(dpr, dpr); c.clearRect(0, 0, w, h);

    // Bar lines
    c.strokeStyle = "rgba(235, 229, 213, 0.07)";
    for (let b = 0; b <= numBars; b++) {
      const bx = ((b * secPerBar) / engine.durationSec) * w;
      c.beginPath(); c.moveTo(bx, 0); c.lineTo(bx, h); c.stroke();
    }

    // Region body
    if (track.buffer && track.peaks) {
      const startSec = Math.max(0, (track.startBar - 1) * secPerBar + (track.timingOffsetMs / 1000));
      const rx = (startSec / engine.durationSec) * w;
      const rw = Math.max(12, (track.buffer.duration / engine.durationSec) * w);

      c.fillStyle = `${track.colour}2a`;
      c.fillRect(rx, 4, rw, h - 8);
      c.strokeStyle = `${track.colour}aa`;
      c.lineWidth = 1.2;
      c.strokeRect(rx + 0.5, 4.5, rw - 1, h - 9);

      // Header pill inside region
      c.fillStyle = `${track.colour}cc`;
      c.fillRect(rx, 4, rw, 14);
      c.fillStyle = "#101513";
      c.font = "800 10px -apple-system, sans-serif";
      c.fillText(`${track.name}${track.reversed ? " [REV]" : ""}`, rx + 6, 14);

      // Waveform peaks
      const n = track.peaks.length;
      const barW = Math.max(1.2, rw / n);
      c.fillStyle = `${track.colour}dd`;
      for (let i = 0; i < n; i++) {
        const bh = Math.max(2, track.peaks[i] * (h - 28));
        c.fillRect(rx + (i / n) * rw, 18 + (h - 24 - bh) * 0.5, barW - 0.3, bh);
      }

      // Visual Fade In / Fade Out curves
      if (track.fadeInMs > 10) {
        const fw = Math.min(rw * 0.45, ((track.fadeInMs / 1000) / track.buffer.duration) * rw);
        c.fillStyle = "rgba(16, 21, 19, 0.55)";
        c.beginPath(); c.moveTo(rx, 18); c.lineTo(rx + fw, 18); c.lineTo(rx, h - 4); c.closePath(); c.fill();
        c.strokeStyle = "#f3d08d"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(rx, h - 4); c.lineTo(rx + fw, 18); c.stroke();
      }
      if (track.fadeOutMs > 10) {
        const fw = Math.min(rw * 0.45, ((track.fadeOutMs / 1000) / track.buffer.duration) * rw);
        c.fillStyle = "rgba(16, 21, 19, 0.55)";
        c.beginPath(); c.moveTo(rx + rw, 18); c.lineTo(rx + rw - fw, 18); c.lineTo(rx + rw, h - 4); c.closePath(); c.fill();
        c.strokeStyle = "#f3d08d"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(rx + rw - fw, 18); c.lineTo(rx + rw, h - 4); c.stroke();
      }
    }

    // Playhead line
    const px = playNorm * w;
    c.strokeStyle = "#f3d08d";
    c.lineWidth = 1.8;
    c.beginPath(); c.moveTo(px, 0); c.lineTo(px, h); c.stroke();
    c.restore();
  }
}

// ============================================================================
// VIEW 2: PRO MIX CONSOLE + AUX BUS STRIPS + MASTER BUS
// ============================================================================
function bindHorizontalSlider(el, { centerDetent = false, getNorm, onMove }) {
  let dragging = false, lastTap = 0, startX = 0, startNorm = 0.5;
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    const now = performance.now();
    if (now - lastTap < 300) { onMove(centerDetent ? 0.5 : 0); vibrate(12); lastTap = 0; return; }
    lastTap = now;
    dragging = true;
    startX = e.clientX;
    startNorm = typeof getNorm === "function" ? getNorm() : (centerDetent ? 0.5 : 0);
  });
  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const r = el.getBoundingClientRect();
    // Weighted relative drag (0.62x): calm precision with no jump on touch-down!
    const delta = ((e.clientX - startX) * 0.62) / Math.max(1, r.width);
    let n = clamp(startNorm + delta, 0, 1);
    if (centerDetent && Math.abs(n - 0.5) < 0.045) n = 0.5;
    onMove(n);
  });
  const end = () => { dragging = false; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
}

function bindVerticalDbFader(el, getDb, setDb) {
  let dragging = false, lastLatch = null, lastTap = 0, startY = 0, startNorm = 0.8;
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    const now = performance.now();
    if (now - lastTap < 300) { vibrate(16); setDb(0.0); lastTap = 0; return; }
    lastTap = now;
    dragging = true;
    startY = e.clientY;
    startNorm = dbToNorm(getDb());
  });
  el.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const r = el.getBoundingClientRect();
    // Weighted relative vertical fader drag (0.58x): smooth hardware fader feel, zero touch-down jump!
    const delta = (-(e.clientY - startY) * 0.58) / Math.max(1, r.height);
    const norm = clamp(startNorm + delta, 0, 1);
    const { db, latched, strong } = snapDbWithLatch(normToDb(norm));
    if (latched !== null && latched !== lastLatch) vibrate(strong ? 16 : 8);
    lastLatch = latched;
    setDb(db);
  });
  const end = () => { dragging = false; lastLatch = null; };
  el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
}

function createFaderTicksHtml() {
  return [{ db: 0, label: "0", unity: true }, { db: -6, label: "-6" }, { db: -12, label: "-12" }, { db: -24, label: "-24" }]
    .map((m) => `<div class="v-tick${m.unity ? " unity" : ""}" style="bottom:${dbToNorm(m.db) * 100}%"><span>${m.label}</span></div>`).join("");
}

function renderMixer() {
  const stripsEl = document.getElementById("mixer-strips");
  const busesEl = document.getElementById("bus-strips");
  const masterEl = document.getElementById("master-strip");
  stripsEl.innerHTML = "";
  busesEl.innerHTML = "";
  meterDomMap.clear(); grDomMap.clear(); busMeterMap.clear(); miniEqMap.clear();

  engine.tracks.forEach((tr, idx) => {
    const strip = document.createElement("div");
    strip.className = `channel-strip${idx === selectedTrackIdx ? " selected" : ""}`;
    const isUnity = Math.abs(tr.gainDb) < 0.15;
    const normVol = dbToNorm(tr.gainDb);

    const stackBadge = tr.stackName ? `<span class="stack-chip" title="Track Stack: ${tr.stackName}">${tr.stackName.slice(0, 10)}</span>` : "";
    const grpBadge   = tr.groupIdx > 0 ? `<span class="grp-chip" title="Phase-Locked Group ${tr.groupIdx}">G${tr.groupIdx}</span>` : "";

    strip.innerHTML = `
      <div class="strip-accent" style="background:${tr.colour}"></div>
      <div class="strip-body">
        ${(stackBadge || grpBadge) ? `<div class="strip-meta-row">${stackBadge}${grpBadge}</div>` : ""}
        <div class="strip-name-row">
          <span class="strip-name" title="${tr.name}">${tr.name}</span>
          <div class="strip-badges">
            <span class="fx-dot-badge${tr.strip.compOn ? " on" : ""}" title="Channel Comp">C</span>
            <span class="fx-dot-badge${tr.strip.tapeOn ? " on" : ""}" title="Tape Drive">T</span>
          </div>
        </div>
        <div class="mini-eq-box" title="Tap to edit Strip & 7-Band EQ"><canvas></canvas></div>
        <div class="strip-ms-row">
          <button class="ms-btn mute${tr.mute ? " active" : ""}">M</button>
          <button class="ms-btn solo${tr.solo ? " active" : ""}">S</button>
        </div>
        <div class="strip-knob-block">
          <div class="knob-head"><span>PAN</span><span class="pan-val">${fmtPan(tr.pan)}</span></div>
          <div class="h-slider pan-slider">
            <div class="h-slider-center"></div>
            <div class="h-slider-thumb" style="left:${(tr.pan * 0.5 + 0.5) * 100}%"></div>
          </div>
        </div>
        <div class="sends-row">
          <div class="strip-knob-block">
            <div class="knob-head"><span>REV</span><span class="rev-val">${Math.round(tr.revSend * 100)}%</span></div>
            <div class="h-slider rev-slider"><div class="h-slider-fill" style="left:0;width:${tr.revSend * 100}%;background:#9b66e0"></div></div>
          </div>
          <div class="strip-knob-block">
            <div class="knob-head"><span>DLY</span><span class="dly-val">${Math.round(tr.dlySend * 100)}%</span></div>
            <div class="h-slider dly-slider"><div class="h-slider-fill" style="left:0;width:${tr.dlySend * 100}%;background:#46c77c"></div></div>
          </div>
        </div>
        <div class="fader-deck">
          <div class="v-fader-track${isUnity ? " at-unity" : ""}">
            ${createFaderTicksHtml()}
            <div class="v-fader-fill" style="height:${normVol * 100}%;background:${tr.colour}"></div>
            <div class="v-fader-cap" style="bottom:${normVol * 100}%"></div>
          </div>
          <div class="gr-bar" title="Compressor Gain Reduction"><div class="gr-fill"></div></div>
          <div class="meter-col">
            <div class="meter-bar"><div class="meter-fill meter-l"></div></div>
            <div class="meter-bar"><div class="meter-fill meter-r"></div></div>
          </div>
        </div>
        <div class="db-readout${isUnity ? " unity" : ""}">${fmtDb(tr.gainDb)}</div>
      </div>
    `;

    strip.addEventListener("pointerdown", () => {
      if (selectedTrackIdx !== idx) {
        selectedTrackIdx = idx;
        document.querySelectorAll(".channel-strip").forEach((s, si) => s.classList.toggle("selected", si === idx));
      }
    });

    const miniCanvas = strip.querySelector(".mini-eq-box canvas");
    miniEqMap.set(tr.id, miniCanvas);
    strip.querySelector(".mini-eq-box").onclick = () => { selectedTrackIdx = idx; switchView("eq"); };
    strip.querySelector(".strip-badges").onclick = () => { selectedTrackIdx = idx; switchView("eq"); };

    const muteBtn = strip.querySelector(".ms-btn.mute");
    const soloBtn = strip.querySelector(".ms-btn.solo");
    muteBtn.onclick = () => { pushUndoSnapshot(); tr.mute = !tr.mute; muteBtn.classList.toggle("active", tr.mute); engine.syncAllTrackDsp(); vibrate(10); };
    soloBtn.onclick = () => { pushUndoSnapshot(); tr.solo = !tr.solo; soloBtn.classList.toggle("active", tr.solo); engine.syncAllTrackDsp(); vibrate(10); };

    const panThumb = strip.querySelector(".pan-slider .h-slider-thumb"), panVal = strip.querySelector(".pan-val");
    bindHorizontalSlider(strip.querySelector(".pan-slider"), {
      centerDetent: true,
      getNorm: () => (tr.pan + 1) * 0.5,
      onMove: (n) => { tr.pan = (n - 0.5) * 2; panThumb.style.left = `${n * 100}%`; panVal.textContent = fmtPan(tr.pan); engine.syncTrackDsp(tr); }
    });
    const revFill = strip.querySelector(".rev-slider .h-slider-fill"), revVal = strip.querySelector(".rev-val");
    bindHorizontalSlider(strip.querySelector(".rev-slider"), {
      getNorm: () => tr.revSend,
      onMove: (n) => { tr.revSend = n; revFill.style.width = `${n * 100}%`; revVal.textContent = `${Math.round(n * 100)}%`; engine.syncTrackDsp(tr); }
    });
    const dlyFill = strip.querySelector(".dly-slider .h-slider-fill"), dlyVal = strip.querySelector(".dly-val");
    bindHorizontalSlider(strip.querySelector(".dly-slider"), {
      getNorm: () => tr.dlySend,
      onMove: (n) => { tr.dlySend = n; dlyFill.style.width = `${n * 100}%`; dlyVal.textContent = `${Math.round(n * 100)}%`; engine.syncTrackDsp(tr); }
    });

    const fTrack = strip.querySelector(".v-fader-track"), fFill = strip.querySelector(".v-fader-fill"), fCap = strip.querySelector(".v-fader-cap"), dbR = strip.querySelector(".db-readout");
    bindVerticalDbFader(fTrack, () => tr.gainDb, (db) => {
      tr.gainDb = db;
      const nv = dbToNorm(db);
      fFill.style.height = `${nv * 100}%`; fCap.style.bottom = `${nv * 100}%`;
      const at0 = Math.abs(db) < 0.15;
      fTrack.classList.toggle("at-unity", at0); dbR.classList.toggle("unity", at0); dbR.textContent = fmtDb(db);
      engine.syncTrackDsp(tr);
    });

    meterDomMap.set(tr.id, { l: strip.querySelector(".meter-l"), r: strip.querySelector(".meter-r") });
    grDomMap.set(tr.id, strip.querySelector(".gr-fill"));
    stripsEl.appendChild(strip);
    requestAnimationFrame(() => drawMiniEqCurve(miniCanvas, tr));
  });

  // Render Dedicated AUX BUS Strips (Bus 1 Hall Reverb + Bus 2 Stereo Delay)
  engine.buses.forEach((bus, bi) => {
    const el = document.createElement("div");
    el.className = "bus-strip";
    const is0 = Math.abs(bus.gainDb) < 0.15;
    const nv = dbToNorm(bus.gainDb);
    el.innerHTML = `
      <div class="strip-accent" style="background:${bus.color}"></div>
      <div class="strip-body">
        <div class="strip-name-row"><span class="strip-name" style="color:${bus.color}">${bus.name}</span></div>
        <button class="ms-btn mute${bus.mute ? " active" : ""}" style="min-height:36px">${bus.mute ? "MUTED" : "BUS ON"}</button>
        <div class="strip-knob-block">
          <div class="knob-head"><span>${bi === 0 ? "HI-CUT" : "LO-PASS"}</span><span class="tone-lbl">${fmtFreq(bi === 0 ? bus.highCutHz : bus.loPassHz)}</span></div>
          <input class="eq-range bus-tone" type="range" min="1000" max="15000" step="200" value="${bi === 0 ? bus.highCutHz : bus.loPassHz}" />
        </div>
        ${bi === 1 ? `
        <div class="strip-knob-block">
          <div class="knob-head"><span>FDBK</span><span class="fb-lbl">${Math.round(bus.feedback * 100)}%</span></div>
          <input class="eq-range bus-fb" type="range" min="0.05" max="0.72" step="0.02" value="${bus.feedback}" />
        </div>` : `<div style="font-size:10px;color:#a7a090;text-align:center">Lush 2.5s Studio Hall</div>`}
        <div class="fader-deck">
          <div class="v-fader-track${is0 ? " at-unity" : ""}">
            ${createFaderTicksHtml()}
            <div class="v-fader-fill" style="height:${nv * 100}%;background:${bus.color}"></div>
            <div class="v-fader-cap" style="bottom:${nv * 100}%"></div>
          </div>
          <div class="meter-col" style="width:10px">
            <div class="meter-bar"><div class="meter-fill bus-meter"></div></div>
          </div>
        </div>
        <div class="db-readout${is0 ? " unity" : ""}">${fmtDb(bus.gainDb)}</div>
      </div>
    `;
    el.querySelector(".ms-btn.mute").onclick = (e) => {
      bus.mute = !bus.mute;
      e.currentTarget.classList.toggle("active", bus.mute);
      e.currentTarget.textContent = bus.mute ? "MUTED" : "BUS ON";
      engine.syncBusesDsp();
    };
    const toneRng = el.querySelector(".bus-tone"), toneLbl = el.querySelector(".tone-lbl");
    toneRng.oninput = () => {
      const hz = parseInt(toneRng.value, 10);
      if (bi === 0) bus.highCutHz = hz; else bus.loPassHz = hz;
      toneLbl.textContent = fmtFreq(hz);
      engine.syncBusesDsp();
    };
    const fbRng = el.querySelector(".bus-fb");
    if (fbRng) {
      const fbLbl = el.querySelector(".fb-lbl");
      fbRng.oninput = () => { bus.feedback = parseFloat(fbRng.value); fbLbl.textContent = `${Math.round(bus.feedback * 100)}%`; engine.syncBusesDsp(); };
    }
    const fTrack = el.querySelector(".v-fader-track"), fFill = el.querySelector(".v-fader-fill"), fCap = el.querySelector(".v-fader-cap"), dbR = el.querySelector(".db-readout");
    bindVerticalDbFader(fTrack, () => bus.gainDb, (db) => {
      bus.gainDb = db;
      const n = dbToNorm(db);
      fFill.style.height = `${n * 100}%`; fCap.style.bottom = `${n * 100}%`;
      const at0 = Math.abs(db) < 0.15;
      fTrack.classList.toggle("at-unity", at0); dbR.classList.toggle("unity", at0); dbR.textContent = fmtDb(db);
      engine.syncBusesDsp();
    });
    busMeterMap.set(bi, el.querySelector(".bus-meter"));
    busesEl.appendChild(el);
  });

  // Render Pinned MASTER STEREO BUS
  const mUnity = Math.abs(engine.masterGainDb) < 0.15;
  const mNorm = dbToNorm(engine.masterGainDb);
  masterEl.innerHTML = `
    <div class="strip-accent" style="background:linear-gradient(90deg,#8a6845,#f3d08d,#8a6845)"></div>
    <div class="strip-body">
      <div class="strip-name-row"><span class="strip-name" style="color:#f3d08d">MASTER OUT</span></div>
      <div class="master-lufs-box">
        <div id="master-lufs-val" class="master-lufs-val">-inf LUFS</div>
        <div id="master-tp-val" class="master-lufs-sub">PEAK -inf dBTP</div>
      </div>
      <div class="strip-ms-row">
        <button id="btn-master-dim" class="ms-btn dim${engine.masterDim ? " active" : ""}">DIM</button>
        <button id="btn-master-mono" class="ms-btn mono${engine.masterMono ? " active" : ""}">MONO</button>
      </div>
      <div class="strip-ms-row">
        <button id="btn-master-glue" class="pill-btn${engine.masterGlueOn ? " active" : ""}" style="flex:1;padding:0 4px;font-size:10.5px">GLUE</button>
        <button id="btn-master-lim" class="pill-btn${engine.masterLimiterOn ? " active" : ""}" style="flex:1;padding:0 4px;font-size:10.5px">LIMIT</button>
      </div>
      <div class="fader-deck">
        <div id="master-fader-track" class="v-fader-track${mUnity ? " at-unity" : ""}">
          ${createFaderTicksHtml()}
          <div id="master-fader-fill" class="v-fader-fill" style="height:${mNorm * 100}%;background:#cfac77"></div>
          <div id="master-fader-cap" class="v-fader-cap" style="bottom:${mNorm * 100}%"></div>
        </div>
        <div class="meter-col" style="width:18px">
          <div class="meter-bar"><div id="master-meter-l" class="meter-fill"></div></div>
          <div class="meter-bar"><div id="master-meter-r" class="meter-fill"></div></div>
        </div>
      </div>
      <div id="master-db-readout" class="db-readout${mUnity ? " unity" : ""}">${fmtDb(engine.masterGainDb)}</div>
    </div>
  `;

  document.getElementById("btn-master-dim").onclick = (e) => { engine.setMasterDim(!engine.masterDim); e.currentTarget.classList.toggle("active", engine.masterDim); };
  document.getElementById("btn-master-mono").onclick = (e) => { engine.setMasterMono(!engine.masterMono); e.currentTarget.classList.toggle("active", engine.masterMono); };
  document.getElementById("btn-master-glue").onclick = (e) => { engine.setMasterGlue(!engine.masterGlueOn); e.currentTarget.classList.toggle("active", engine.masterGlueOn); };
  document.getElementById("btn-master-lim").onclick = (e) => { engine.setMasterLimiter(!engine.masterLimiterOn); e.currentTarget.classList.toggle("active", engine.masterLimiterOn); };

  const mTrack = document.getElementById("master-fader-track"), mFill = document.getElementById("master-fader-fill"), mCap = document.getElementById("master-fader-cap"), mRead = document.getElementById("master-db-readout");
  bindVerticalDbFader(mTrack, () => engine.masterGainDb, (db) => {
    engine.setMasterGainDb(db);
    const nv = dbToNorm(db);
    mFill.style.height = `${nv * 100}%`; mCap.style.bottom = `${nv * 100}%`;
    const at0 = Math.abs(db) < 0.15;
    mTrack.classList.toggle("at-unity", at0); mRead.classList.toggle("unity", at0); mRead.textContent = fmtDb(db);
  });
}

// ============================================================================
// VIEW 3: PRO CHANNEL STRIP RACK + 7-BAND TOUCH EQ
// ============================================================================
function renderEqView() {
  if (!engine.tracks.length) return;
  const track = engine.tracks[selectedTrackIdx] || engine.tracks[0];
  if (!eqCanvasController) {
    eqCanvasController = new TouchEqCanvas(
      document.getElementById("eq-canvas"),
      () => {
        engine.syncTrackDsp(engine.tracks[selectedTrackIdx]);
        renderEqBandCards();
        const mc = miniEqMap.get(engine.tracks[selectedTrackIdx].id);
        if (mc) drawMiniEqCurve(mc, engine.tracks[selectedTrackIdx]);
      },
      (bandIdx) => { selectedEqBand = bandIdx; renderEqBandCards(); }
    );
  }
  eqCanvasController.setTrack(track, selectedEqBand);

  const pills = document.getElementById("eq-track-pills");
  pills.innerHTML = "";
  engine.tracks.forEach((tr, idx) => {
    const b = document.createElement("button");
    b.className = `track-pill${idx === selectedTrackIdx ? " active" : ""}`;
    b.textContent = tr.name;
    b.onclick = () => { selectedTrackIdx = idx; renderEqView(); };
    pills.appendChild(b);
  });

  const bypassBtn = document.getElementById("eq-bypass-btn");
  bypassBtn.classList.toggle("active", track.eq.enabled);
  bypassBtn.textContent = track.eq.enabled ? "EQ ACTIVE" : "EQ BYPASSED";
  bypassBtn.onclick = () => { pushUndoSnapshot(); track.eq.enabled = !track.eq.enabled; engine.syncTrackDsp(track); renderEqView(); };

  document.getElementById("eq-reset-btn").onclick = () => {
    const flat = EQ_PRESETS.find((p) => p.name === "Flat");
    if (flat) applyEqPresetToSelected(flat);
  };

  const presetsRow = document.getElementById("eq-presets-row");
  presetsRow.innerHTML = "";
  EQ_PRESETS.forEach((p) => {
    const chip = document.createElement("button");
    chip.className = "preset-chip";
    chip.textContent = p.name;
    chip.onclick = () => applyEqPresetToSelected(p);
    presetsRow.appendChild(chip);
  });

  renderEqBandCards();
  renderChannelStripRack(track);
}

function applyEqPresetToSelected(preset) {
  const track = engine.tracks[selectedTrackIdx];
  if (!track) return;
  pushUndoSnapshot();
  track.eq.enabled = true;
  preset.bands.forEach((src, i) => {
    const b = track.eq.bands[i];
    b.enabled = Boolean(src.enabled);
    if (src.frequencyHz !== undefined) b.frequencyHz = src.frequencyHz;
    if (src.gainDb !== undefined && !b.isFilter) b.gainDb = src.gainDb;
    if (src.q !== undefined) b.q = src.q;
  });
  engine.syncTrackDsp(track);
  renderEqView();
  toast(`Applied "${preset.name}" EQ to ${track.name}`);
}

function renderEqBandCards() {
  const track = engine.tracks[selectedTrackIdx];
  const wrap = document.getElementById("eq-band-controls");
  if (!track || !wrap) return;
  wrap.innerHTML = "";

  track.eq.bands.forEach((b, idx) => {
    const meta = REVAMP_BAND_META[idx];
    const card = document.createElement("div");
    card.className = `eq-band-card${idx === selectedEqBand ? " selected" : ""}`;
    const logVal = Math.log10(clamp(b.frequencyHz, 20, 20000));
    card.innerHTML = `
      <div class="eq-band-head">
        <span style="font-weight:800;font-size:10.5px;color:${meta.color}">${idx + 1}. ${meta.label}</span>
        <button class="eq-band-toggle${b.enabled ? " on" : ""}" style="${b.enabled ? `background:${meta.color}` : ""}">${b.enabled ? "ON" : "OFF"}</button>
      </div>
      <div class="eq-param-row">
        <div class="eq-param-label"><span>FREQ</span><span class="f-lbl">${fmtFreq(b.frequencyHz)}</span></div>
        <input class="eq-range f-rng" type="range" min="1.301" max="4.301" step="0.005" value="${logVal.toFixed(3)}" />
      </div>
      ${b.isFilter ? `
      <div class="eq-param-row">
        <div class="eq-param-label"><span>Q</span><span class="q-lbl">${b.q.toFixed(2)}</span></div>
        <input class="eq-range q-rng" type="range" min="0.4" max="4.0" step="0.05" value="${b.q.toFixed(2)}" />
      </div>` : `
      <div class="eq-param-row">
        <div class="eq-param-label"><span>GAIN</span><span class="g-lbl">${b.gainDb > 0 ? "+" : ""}${b.gainDb.toFixed(1)}</span></div>
        <input class="eq-range g-rng" type="range" min="-15" max="15" step="0.2" value="${b.gainDb.toFixed(1)}" />
      </div>`}
    `;

    card.onclick = () => { selectedEqBand = idx; eqCanvasController?.setTrack(track, idx); document.querySelectorAll(".eq-band-card").forEach((c, ci) => c.classList.toggle("selected", ci === idx)); };
    card.querySelector(".eq-band-toggle").onclick = (ev) => { ev.stopPropagation(); pushUndoSnapshot(); b.enabled = !b.enabled; track.eq.enabled = true; engine.syncTrackDsp(track); renderEqBandCards(); };
    const fRng = card.querySelector(".f-rng"), fLbl = card.querySelector(".f-lbl");
    fRng.oninput = () => { b.enabled = true; track.eq.enabled = true; b.frequencyHz = Math.round(Math.pow(10, parseFloat(fRng.value))); fLbl.textContent = fmtFreq(b.frequencyHz); engine.syncTrackDsp(track); };
    const gRng = card.querySelector(".g-rng");
    if (gRng) {
      const gLbl = card.querySelector(".g-lbl");
      gRng.oninput = () => { b.enabled = true; track.eq.enabled = true; let g = parseFloat(gRng.value); if (Math.abs(g) < 0.45) g = 0; b.gainDb = g; gLbl.textContent = `${g > 0 ? "+" : ""}${g.toFixed(1)}`; engine.syncTrackDsp(track); };
    }
    const qRng = card.querySelector(".q-rng");
    if (qRng) {
      const qLbl = card.querySelector(".q-lbl");
      qRng.oninput = () => { b.enabled = true; track.eq.enabled = true; b.q = parseFloat(qRng.value); qLbl.textContent = b.q.toFixed(2); engine.syncTrackDsp(track); };
    }
    wrap.appendChild(card);
  });
}

function renderChannelStripRack(track) {
  const rack = document.getElementById("channel-strip-rack");
  if (!rack || !track) return;
  const st = track.strip;

  rack.innerHTML = `
    <div style="font-size:10.5px;font-weight:800;letter-spacing:0.1em;color:#cfac77;padding:2px 2px 0">PRO CHANNEL STRIP · ${track.name.toUpperCase()}</div>
    <div class="rack-module${st.compOn ? " on" : ""}">
      <div class="rack-head"><span>1176 / OPTO COMP</span><button id="st-comp-on" class="rack-power${st.compOn ? " on" : ""}">${st.compOn ? "ON" : "OFF"}</button></div>
      <div class="gr-meter-horiz"><div id="rack-gr-fill" class="gr-meter-horiz-fill"></div></div>
      <div class="eq-param-row"><div class="eq-param-label"><span>THRESH</span><span id="st-ct-lbl">${st.compThresh} dB</span></div><input id="st-ct" class="eq-range" type="range" min="-42" max="0" step="1" value="${st.compThresh}" /></div>
      <div class="eq-param-row"><div class="eq-param-label"><span>RATIO</span><span id="st-cr-lbl">${st.compRatio.toFixed(1)}:1</span></div><input id="st-cr" class="eq-range" type="range" min="1.2" max="12" step="0.2" value="${st.compRatio}" /></div>
      <div class="eq-param-row"><div class="eq-param-label"><span>MAKEUP</span><span id="st-cm-lbl">+${st.compMakeupDb.toFixed(1)} dB</span></div><input id="st-cm" class="eq-range" type="range" min="-3" max="10" step="0.5" value="${st.compMakeupDb}" /></div>
    </div>
    <div class="rack-module${st.tapeOn ? " on" : ""}">
      <div class="rack-head"><span>ANALOG TAPE DRIVE</span><button id="st-tape-on" class="rack-power${st.tapeOn ? " on" : ""}">${st.tapeOn ? "ON" : "OFF"}</button></div>
      <div class="eq-param-row"><div class="eq-param-label"><span>SATURATION</span><span id="st-td-lbl">${Math.round(st.tapeDrive)}%</span></div><input id="st-td" class="eq-range" type="range" min="0" max="100" step="1" value="${st.tapeDrive}" /></div>
    </div>
    <div class="rack-module${st.deEssOn ? " on" : ""}">
      <div class="rack-head"><span>VOCAL DE-ESSER</span><button id="st-de-on" class="rack-power${st.deEssOn ? " on" : ""}">${st.deEssOn ? "ON" : "OFF"}</button></div>
      <div class="eq-param-row"><div class="eq-param-label"><span>FREQ</span><span id="st-df-lbl">${fmtFreq(st.deEssFreq)}</span></div><input id="st-df" class="eq-range" type="range" min="4500" max="9500" step="100" value="${st.deEssFreq}" /></div>
      <div class="eq-param-row"><div class="eq-param-label"><span>CUT</span><span id="st-dc-lbl">${st.deEssCutDb.toFixed(1)} dB</span></div><input id="st-dc" class="eq-range" type="range" min="-9" max="0" step="0.5" value="${st.deEssCutDb}" /></div>
    </div>
    <div class="rack-module${st.widthPct !== 100 ? " on" : ""}">
      <div class="rack-head"><span>STEREO IMAGER</span><span id="st-w-lbl" style="color:#46b5d8">${Math.round(st.widthPct)}%</span></div>
      <input id="st-w" class="eq-range" type="range" min="0" max="165" step="5" value="${st.widthPct}" />
    </div>
  `;

  document.getElementById("st-comp-on").onclick = () => { pushUndoSnapshot(); st.compOn = !st.compOn; engine.syncTrackDsp(track); renderChannelStripRack(track); };
  document.getElementById("st-ct").oninput = (e) => { st.compOn = true; st.compThresh = parseInt(e.target.value, 10); document.getElementById("st-ct-lbl").textContent = `${st.compThresh} dB`; engine.syncTrackDsp(track); };
  document.getElementById("st-cr").oninput = (e) => { st.compOn = true; st.compRatio = parseFloat(e.target.value); document.getElementById("st-cr-lbl").textContent = `${st.compRatio.toFixed(1)}:1`; engine.syncTrackDsp(track); };
  document.getElementById("st-cm").oninput = (e) => { st.compOn = true; st.compMakeupDb = parseFloat(e.target.value); document.getElementById("st-cm-lbl").textContent = `${st.compMakeupDb >= 0 ? "+" : ""}${st.compMakeupDb.toFixed(1)} dB`; engine.syncTrackDsp(track); };

  document.getElementById("st-tape-on").onclick = () => { pushUndoSnapshot(); st.tapeOn = !st.tapeOn; engine.syncTrackDsp(track); renderChannelStripRack(track); };
  document.getElementById("st-td").oninput = (e) => { st.tapeOn = true; st.tapeDrive = parseInt(e.target.value, 10); document.getElementById("st-td-lbl").textContent = `${st.tapeDrive}%`; engine.syncTrackDsp(track); };

  document.getElementById("st-de-on").onclick = () => { pushUndoSnapshot(); st.deEssOn = !st.deEssOn; engine.syncTrackDsp(track); renderChannelStripRack(track); };
  document.getElementById("st-df").oninput = (e) => { st.deEssOn = true; st.deEssFreq = parseInt(e.target.value, 10); document.getElementById("st-df-lbl").textContent = fmtFreq(st.deEssFreq); engine.syncTrackDsp(track); };
  document.getElementById("st-dc").oninput = (e) => { st.deEssOn = true; st.deEssCutDb = parseFloat(e.target.value); document.getElementById("st-dc-lbl").textContent = `${st.deEssCutDb.toFixed(1)} dB`; engine.syncTrackDsp(track); };

  document.getElementById("st-w").oninput = (e) => {
    let v = parseInt(e.target.value, 10);
    if (Math.abs(v - 100) <= 5) v = 100;
    st.widthPct = v;
    document.getElementById("st-w-lbl").textContent = `${v}%`;
    engine.syncTrackDsp(track);
  };
}

// ============================================================================
// VIEW 4: AUDIO TIMING & DUAL-WAVEFORM GHOST OVERLAY
// ============================================================================
function renderTimingView() {
  if (!engine.tracks.length) return;
  const refSel = document.getElementById("timing-ref-select");
  const prevRef = refSel.value;
  refSel.innerHTML = "";
  engine.tracks.forEach((tr, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx); opt.textContent = tr.name;
    refSel.appendChild(opt);
  });
  if (prevRef && Number(prevRef) < engine.tracks.length) refSel.value = prevRef;
  const refTrack = engine.tracks[parseInt(refSel.value, 10) || 0];

  const lanesEl = document.getElementById("timing-lanes");
  lanesEl.innerHTML = "";

  engine.tracks.forEach((tr, idx) => {
    const row = document.createElement("div");
    row.className = `timing-row${idx === selectedTrackIdx ? " selected" : ""}`;
    row.innerHTML = `
      <div class="timing-row-top">
        <div class="timing-track-title">
          <span class="timing-dot" style="background:${tr.colour}"></span>
          <span>${tr.name}</span>
          <span class="timing-ms-readout">${tr.timingOffsetMs > 0 ? "+" : ""}${tr.timingOffsetMs} ms</span>
        </div>
        <div class="nudge-group">
          <button class="nudge-btn" data-d="-25">-25</button>
          <button class="nudge-btn" data-d="-5">-5</button>
          <button class="nudge-btn" data-d="-1">-1</button>
          <button class="nudge-btn zero" data-d="0">0ms</button>
          <button class="nudge-btn" data-d="1">+1</button>
          <button class="nudge-btn" data-d="5">+5</button>
          <button class="nudge-btn" data-d="25">+25</button>
          <button class="nudge-btn phase-btn" style="${tr.phaseInvert ? "background:#cfac77;color:#101513" : ""}" title="Phase Invert">Ø</button>
        </div>
      </div>
      <div class="timing-wave-wrap"><canvas></canvas></div>
      <div class="timing-bottom-row">
        <div class="timing-slider-wrap"><span>SLIP</span><input class="eq-range slip-rng" type="range" min="-150" max="150" step="1" value="${tr.timingOffsetMs}" /></div>
        <div class="timing-slider-wrap"><span>CLIP</span><input class="eq-range clip-rng" type="range" min="-12" max="12" step="0.5" value="${tr.clipGainDb || 0}" /><span class="clip-lbl">${(tr.clipGainDb || 0) >= 0 ? "+" : ""}${(tr.clipGainDb || 0).toFixed(1)}dB</span></div>
      </div>
    `;

    row.onclick = () => { selectedTrackIdx = idx; document.querySelectorAll(".timing-row").forEach((r, ri) => r.classList.toggle("selected", ri === idx)); };
    const msLbl = row.querySelector(".timing-ms-readout"), slipRng = row.querySelector(".slip-rng"), waveCanvas = row.querySelector(".timing-wave-wrap canvas");
    const updateMs = (newMs) => {
      engine.setTrackTimingOffsetMs(tr, newMs);
      msLbl.textContent = `${tr.timingOffsetMs > 0 ? "+" : ""}${tr.timingOffsetMs} ms`;
      slipRng.value = String(tr.timingOffsetMs);
      drawTimingWaveform(waveCanvas, tr, refTrack);
    };

    row.querySelectorAll(".nudge-btn[data-d]").forEach((btn) => {
      btn.onclick = (e) => { e.stopPropagation(); pushUndoSnapshot(); selectedTrackIdx = idx; const d = parseInt(btn.dataset.d, 10); updateMs(d === 0 ? 0 : tr.timingOffsetMs + d); vibrate(8); };
    });
    row.querySelector(".phase-btn").onclick = (e) => {
      e.stopPropagation(); pushUndoSnapshot(); tr.phaseInvert = !tr.phaseInvert;
      e.currentTarget.style.background = tr.phaseInvert ? "#cfac77" : ""; e.currentTarget.style.color = tr.phaseInvert ? "#101513" : "";
      engine.syncTrackDsp(tr);
    };
    slipRng.oninput = () => updateMs(parseInt(slipRng.value, 10));
    const clipRng = row.querySelector(".clip-rng"), clipLbl = row.querySelector(".clip-lbl");
    clipRng.oninput = () => { tr.clipGainDb = parseFloat(clipRng.value); clipLbl.textContent = `${tr.clipGainDb >= 0 ? "+" : ""}${tr.clipGainDb.toFixed(1)}dB`; engine.syncTrackDsp(tr); };

    lanesEl.appendChild(row);
    requestAnimationFrame(() => drawTimingWaveform(waveCanvas, tr, refTrack));
  });
}

function drawTimingWaveform(canvas, track, refTrack) {
  const w = canvas.clientWidth || 400, h = canvas.clientHeight || 64;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  c.save(); c.scale(dpr, dpr); c.clearRect(0, 0, w, h);

  const beats = Math.max(8, Math.round(engine.durationSec / (60 / engine.bpm)));
  c.strokeStyle = "rgba(235, 229, 213, 0.08)";
  for (let b = 0; b <= beats; b++) {
    const bx = (b / beats) * w;
    c.beginPath(); c.moveTo(bx, 0); c.lineTo(bx, h); c.stroke();
  }

  // Ghost Reference Track Waveform behind in translucent Champagne Amber so user sees peak alignment!
  if (refTrack && refTrack !== track && refTrack.peaks) {
    c.fillStyle = "rgba(207, 172, 119, 0.24)";
    const rn = refTrack.peaks.length;
    const rbw = Math.max(1.5, w / rn);
    for (let i = 0; i < rn; i++) {
      const bh = Math.max(2, refTrack.peaks[i] * (h * 0.86));
      c.fillRect((i / rn) * w, (h - bh) * 0.5, rbw - 0.5, bh);
    }
  }

  if (track.peaks) {
    const pxShift = (track.timingOffsetMs / 1000 / Math.max(1, engine.durationSec)) * w * 6;
    c.fillStyle = `${track.colour}cc`;
    const n = track.peaks.length;
    const bw = Math.max(1.5, w / n);
    for (let i = 0; i < n; i++) {
      const bh = Math.max(2, track.peaks[i] * (h * 0.84));
      c.fillRect((i / n) * w + pxShift, (h - bh) * 0.5, bw - 0.5, bh);
    }
  }
  c.restore();
}

// ============================================================================
// VIEW 5: AI MIX COPILOT
// ============================================================================
function renderAiDiagnostics() {
  const diagEl = document.getElementById("ai-diagnostics");
  const quickEl = document.getElementById("ai-quick-actions");
  diagEl.innerHTML = diagnoseMix(engine).map((it) => `<div class="diag-item ${it.level}">${it.text}</div>`).join("");

  if (!quickEl.childElementCount) {
    AI_QUICK_ACTIONS.forEach((act) => {
      const btn = document.createElement("button");
      btn.className = "ai-quick-btn";
      btn.innerHTML = `<strong>${act.title}</strong><span>${act.desc}</span>`;
      btn.onclick = () => {
        if (!engine.tracks.length) { toast("Load a session or Demo Mix first."); return; }
        pushUndoSnapshot();
        const reply = runQuickAiAction(engine, act.id);
        addChatMessage("user", act.title);
        addChatMessage("ai", reply);
        renderAllViews();
        vibrate(14);
        toast(`AI applied: ${act.title}`);
      };
      quickEl.appendChild(btn);
    });
  }
  updateUndoRedoButtons();
}

function addChatMessage(who, text) {
  const log = document.getElementById("ai-chat-log");
  if (!log) return;
  const div = document.createElement("div");
  div.className = `chat-msg ${who}`;
  div.textContent = text;
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
}

// ============================================================================
// LIVE ANIMATION LOOP (LCD, Playhead, Meters, GR & FFT Spectrum)
// ============================================================================
function animationLoop() {
  if (engine.tracks.length) {
    const pos = engine.getCurrentPlayheadSec();
    const beats = pos / (60 / engine.bpm);
    document.getElementById("lcd-bar").textContent = `${Math.floor(beats / 4) + 1}.${Math.floor(beats % 4) + 1}`;
    const mm = String(Math.floor(pos / 60)).padStart(2, "0");
    const ss = String(Math.floor(pos % 60)).padStart(2, "0");
    document.getElementById("lcd-time").textContent = `${mm}:${ss}.${Math.floor((pos % 1) * 10)}`;

    const m = engine.getMasterMetrics();
    const lufsTxt = engine.playing && m.lufs > -55 ? `${m.lufs.toFixed(1)} LUFS` : "-inf LUFS";
    document.getElementById("lcd-lufs").textContent = lufsTxt;
    const mLufsEl = document.getElementById("master-lufs-val");
    const mTpEl = document.getElementById("master-tp-val");
    if (mLufsEl) mLufsEl.textContent = lufsTxt;
    if (mTpEl) mTpEl.textContent = engine.playing && m.truePeakDb > -55 ? `PEAK ${m.truePeakDb.toFixed(1)} dBTP` : "PEAK -inf dBTP";

    const mL = document.getElementById("master-meter-l"), mR = document.getElementById("master-meter-r");
    if (mL && mR) { mL.style.height = `${Math.round(m.l * 100)}%`; mR.style.height = `${Math.round(m.r * 100)}%`; }

    if (activeView === "arrange" && engine.playing) {
      drawArrangeRuler();
      drawAllArrangeWaveforms();
    } else if (activeView === "mix") {
      for (const tr of engine.tracks) {
        const dom = meterDomMap.get(tr.id);
        if (dom) {
          const [l, r] = engine.getTrackPeakLevels(tr);
          dom.l.style.height = `${Math.round(l * 100)}%`;
          dom.r.style.height = `${Math.round(r * 100)}%`;
        }
        const grEl = grDomMap.get(tr.id);
        if (grEl) grEl.style.height = `${Math.min(100, Math.round((engine.getTrackCompReductionDb(tr) / 14) * 100))}%`;
      }
      for (const [bi, el] of busMeterMap.entries()) {
        el.style.height = `${Math.round(engine.getBusPeakLevel(bi) * 100)}%`;
      }
    } else if (activeView === "eq") {
      if (eqCanvasController) eqCanvasController.render();
      const tr = engine.tracks[selectedTrackIdx];
      const rackGr = document.getElementById("rack-gr-fill");
      if (tr && rackGr) rackGr.style.width = `${Math.min(100, Math.round((engine.getTrackCompReductionDb(tr) / 14) * 100))}%`;
    }
  }
  requestAnimationFrame(animationLoop);
}

// ============================================================================
// BOOT & EVENT WIRING
// ============================================================================
function boot() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

  const fileInput = document.getElementById("file-input");
  const openPicker = () => { fileInput.value = ""; fileInput.click(); };
  fileInput.addEventListener("change", () => handlePickedFiles(fileInput.files));
  document.getElementById("btn-open").onclick = openPicker;
  document.getElementById("welcome-open").onclick = openPicker;
  document.getElementById("welcome-stems").onclick = openPicker;
  document.getElementById("btn-export").onclick = exportMixToMac;
  document.getElementById("btn-bounce").onclick = bounceStereoWav;

  // Direct Mac LAN Wi-Fi Sync Modal (Prosody Studio port 8766)
  const macModal = document.getElementById("mac-wifi-modal");
  const macUrlEl = document.getElementById("mac-wifi-url");
  const macStatEl = document.getElementById("mac-wifi-status");
  if (macUrlEl) {
    const saved = localStorage.getItem("prosody_mac_wifi_url");
    if (saved) macUrlEl.value = saved;
  }
  const getMacBase = () => {
    let u = (macUrlEl?.value || "").trim();
    if (!u) { if (macStatEl) macStatEl.textContent = "Enter your Mac IP first — Prosody Studio on the Mac shows its Wi-Fi address (port 8766)."; return null; }
    u = u.replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(u)) u = "http://" + u;
    if (!/:\d+$/.test(u)) u += ":8766";
    localStorage.setItem("prosody_mac_wifi_url", u);
    return u;
  };
  const openMacModal = () => macModal?.classList.remove("hidden");
  const closeMacModal = () => macModal?.classList.add("hidden");
  document.getElementById("btn-mac-wifi")?.addEventListener("click", openMacModal);
  document.getElementById("btn-mac-close")?.addEventListener("click", closeMacModal);
  macModal?.addEventListener("click", (e) => { if (e.target === macModal) closeMacModal(); });

  document.getElementById("btn-mac-pull")?.addEventListener("click", async () => {
    const base = getMacBase();
    if (!base) return;
    if (macStatEl) macStatEl.textContent = `Pulling live session from ${base}…`;
    try {
      const resp = await fetch(`${base}/api/touch/export`, { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (!Array.isArray(data.tracks)) throw new Error("Invalid session payload");
      if (!engine.tracks.length) {
        await engine.generateWorshipDemo();
      }
      pushUndoSnapshot();
      data.tracks.forEach((mt, i) => {
        const tr = engine.tracks[i] || engine.tracks.find((t) => t.name.toLowerCase() === (mt.name || "").toLowerCase());
        if (!tr) return;
        if (mt.name) tr.name = mt.name;
        if (mt.color) tr.colour = mt.color;
        if (typeof mt.volDb === "number") engine.setTrackGain(tr, mt.volDb);
        if (typeof mt.pan === "number") engine.setTrackPan(tr, mt.pan);
        if (typeof mt.mute === "boolean") engine.setTrackMute(tr, mt.mute);
        if (typeof mt.solo === "boolean") engine.setTrackSolo(tr, mt.solo);
        if (typeof mt.send1Db === "number") engine.setTrackSend(tr, "rev", mt.send1Db <= -59 ? 0 : clamp((mt.send1Db + 60) / 66, 0, 1));
        if (typeof mt.send2Db === "number") engine.setTrackSend(tr, "dly", mt.send2Db <= -59 ? 0 : clamp((mt.send2Db + 60) / 66, 0, 1));
        tr.stackName = mt.stackName || "";
        tr.groupIdx = mt.groupIdx || 0;
        if (mt.eq && Array.isArray(mt.eq.bands)) {
          tr.eq.enabled = !!mt.eq.enabled;
          mt.eq.bands.slice(0, 7).forEach((b, bi) => {
            if (tr.eq.bands[bi]) {
              if (typeof b.freq === "number") tr.eq.bands[bi].freq = b.freq;
              if (typeof b.gainDb === "number") tr.eq.bands[bi].gainDb = b.gainDb;
              if (typeof b.q === "number") tr.eq.bands[bi].q = b.q;
            }
          });
          engine.applyTrackEq(tr);
        }
      });
      if (typeof data.masterVolDb === "number") engine.setMasterGain(data.masterVolDb);
      if (data.song) engine.songTitle = data.song;
      if (typeof data.bpm === "number" && data.bpm > 20) engine.bpm = data.bpm;
      renderAllViews();
      const msg = `Pulled live mix, Stacks, Groups & 7-Band EQ for ${data.tracks.length} tracks from Mac!`;
      if (macStatEl) macStatEl.textContent = msg;
      toast(msg);
      vibrate(15);
    } catch (err) {
      const msg = `Could not reach ${base} (${err.message || "offline"}). Open Prosody Studio on Mac on the same Wi-Fi.`;
      if (macStatEl) macStatEl.textContent = msg;
    }
  });

  document.getElementById("btn-mac-push")?.addEventListener("click", async () => {
    const base = getMacBase();
    if (!base) return;
    if (!engine.tracks.length) {
      if (macStatEl) macStatEl.textContent = "Load a session or pull from Mac first.";
      return;
    }
    if (macStatEl) macStatEl.textContent = `Pushing live mix & 7-Band EQ to ${base}…`;
    try {
      const payload = {
        masterVolDb: engine.masterGainDb,
        tracks: engine.tracks.map((tr, index) => ({
          index,
          name: tr.name,
          volDb: tr.gainDb,
          pan: tr.pan,
          mute: tr.mute,
          solo: tr.solo,
          send1Db: tr.revSend <= 0.005 ? -60 : normToDb(tr.revSend),
          send2Db: tr.dlySend <= 0.005 ? -60 : normToDb(tr.dlySend),
          eq: eqToProsodyJson(tr.eq)
        }))
      };
      const resp = await fetch(`${base}/api/touch/import`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const msg = `Pushed live mix & 7-Band EQ (${engine.tracks.length} tracks) straight to Prosody Studio on Mac!`;
      if (macStatEl) macStatEl.textContent = msg;
      toast(msg);
      vibrate(15);
    } catch (err) {
      const msg = `Push failed to ${base} (${err.message || "offline"}).`;
      if (macStatEl) macStatEl.textContent = msg;
    }
  });

  document.getElementById("welcome-demo").onclick = async () => {
    toast("Building 6-track Worship Multitrack Demo…");
    await engine.generateWorshipDemo();
    onSessionReady("Worship Multitrack ready — scrub timeline, mix with Aux Buses, sculpt Strip/EQ, or ask AI!");
  };

  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer?.files?.length) handlePickedFiles(e.dataTransfer.files); });

  // Undo / Redo
  const doUndo = () => {
    if (!undoStack.length) return;
    redoStack.push(snapshotMixState(engine));
    restoreMixState(engine, undoStack.pop());
    updateUndoRedoButtons();
    renderAllViews();
    toast("Undid last change.");
  };
  document.getElementById("btn-undo").onclick = doUndo;
  document.getElementById("btn-ai-undo").onclick = doUndo;
  document.getElementById("btn-redo").onclick = () => {
    if (!redoStack.length) return;
    undoStack.push(snapshotMixState(engine));
    restoreMixState(engine, redoStack.pop());
    updateUndoRedoButtons();
    renderAllViews();
    toast("Redid change.");
  };

  // Transport + Record Mic + Click
  const playBtn = document.getElementById("btn-play");
  const recBtn = document.getElementById("btn-rec");
  const loopBtn = document.getElementById("btn-loop");
  const clickBtn = document.getElementById("btn-click");
  loopBtn.classList.add("active");

  playBtn.onclick = () => {
    if (!engine.tracks.length) { toast("Open a .lukedaw or load the Worship Demo first."); return; }
    if (engine.playing) { engine.stop(); playBtn.textContent = "▶ PLAY"; playBtn.classList.remove("playing"); }
    else { engine.play(); playBtn.textContent = "■ STOP"; playBtn.classList.add("playing"); }
    vibrate(10);
  };
  document.getElementById("btn-rewind").onclick = () => {
    engine.seekToSec(engine.loopEnabled ? engine.loopStartSec : 0);
    drawArrangeRuler(); drawAllArrangeWaveforms();
  };
  loopBtn.onclick = () => { engine.loopEnabled = !engine.loopEnabled; loopBtn.classList.toggle("active", engine.loopEnabled); drawArrangeRuler(); };
  clickBtn.onclick = () => { engine.clickEnabled = !engine.clickEnabled; clickBtn.classList.toggle("active", engine.clickEnabled); };

  recBtn.onclick = async () => {
    if (!engine.tracks.length) { toast("Open a session or Demo first to record an overdub."); return; }
    if (!engine.recording) {
      try {
        await engine.startMicRecording();
        recBtn.classList.add("recording");
        recBtn.textContent = "■ STOP REC";
        playBtn.textContent = "■ STOP"; playBtn.classList.add("playing");
        toast("Recording audio overdub from tablet mic… tap STOP REC when done!");
      } catch (err) { toast(`Mic recording unavailable: ${err.message}`); }
    } else {
      const tr = await engine.stopMicRecording();
      recBtn.classList.remove("recording"); recBtn.textContent = "● REC";
      playBtn.textContent = "▶ PLAY"; playBtn.classList.remove("playing");
      if (tr) { selectedTrackIdx = engine.tracks.length - 1; renderAllViews(); toast(`Recorded "${tr.name}" onto the timeline!`); }
    }
  };

  // Add Section Marker at Playhead
  document.getElementById("btn-add-marker").onclick = () => {
    if (!engine.tracks.length) return;
    const bar = Math.max(1, Math.floor(engine.getCurrentPlayheadSec() / (240 / engine.bpm)) + 1);
    const label = prompt("New section marker name:", `Section ${engine.markers.length + 1}`);
    if (label && label.trim()) {
      engine.markers.push({ label: label.trim(), bar });
      engine.markers.sort((a, b) => a.bar - b.bar);
      renderSectionBar(); drawArrangeRuler();
      toast(`Added marker "${label.trim()}" at Bar ${bar}`);
    }
  };

  // Arrange Ruler Scrubbing
  const rulerCanvas = document.getElementById("ruler-canvas");
  let scrubbingRuler = false;
  const scrubAt = (clientX) => {
    const r = rulerCanvas.getBoundingClientRect();
    const norm = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    engine.seekToSec(norm * engine.durationSec);
    drawArrangeRuler(); drawAllArrangeWaveforms();
  };
  rulerCanvas.addEventListener("pointerdown", (e) => { rulerCanvas.setPointerCapture(e.pointerId); scrubbingRuler = true; scrubAt(e.clientX); });
  rulerCanvas.addEventListener("pointermove", (e) => { if (scrubbingRuler) scrubAt(e.clientX); });
  rulerCanvas.addEventListener("pointerup", () => { scrubbingRuler = false; });

  // Arrange Toolbar Buttons
  document.getElementById("btn-toggle-inspector").onclick = (e) => {
    inspectorOpen = !inspectorOpen;
    e.currentTarget.classList.toggle("active", inspectorOpen);
    document.getElementById("arrange-inspector").classList.toggle("hidden", !inspectorOpen);
    requestAnimationFrame(() => { drawArrangeRuler(); drawAllArrangeWaveforms(); });
  };
  document.getElementById("btn-tool-split").onclick = () => {
    const tr = engine.tracks[selectedTrackIdx];
    const part2 = engine.splitTrackAtPlayhead(tr);
    if (part2) { renderAllViews(); toast(`Split "${tr.name}" at playhead.`); }
    else toast("Move playhead inside the selected audio track to split.");
  };
  document.getElementById("btn-tool-reverse").onclick = () => {
    const tr = engine.tracks[selectedTrackIdx];
    if (!tr) return;
    engine.reverseTrackAudio(tr);
    renderArrangeView();
    toast(`${tr.reversed ? "Reversed" : "Restored"} "${tr.name}".`);
  };
  document.getElementById("btn-tool-fade").onclick = () => {
    const tr = engine.tracks[selectedTrackIdx];
    if (!tr) return;
    pushUndoSnapshot();
    const on = (tr.fadeInMs || 0) === 0 && (tr.fadeOutMs || 0) === 0;
    tr.fadeInMs = on ? 450 : 0; tr.fadeOutMs = on ? 850 : 0;
    renderArrangeView();
    toast(on ? `Added smooth Fade In/Out on "${tr.name}".` : `Cleared fades on "${tr.name}".`);
  };
  document.getElementById("btn-tool-snap").onclick = (e) => {
    snapToBar = !snapToBar;
    e.currentTarget.classList.toggle("active", snapToBar);
    e.currentTarget.textContent = snapToBar ? "⊞ Snap: Bar" : "⊞ Snap: Free";
  };
  document.getElementById("btn-zoom-in").onclick = () => { timelineZoom = clamp(timelineZoom + 0.2, 0.75, 1.5); renderArrangeView(); };
  document.getElementById("btn-zoom-out").onclick = () => { timelineZoom = clamp(timelineZoom - 0.2, 0.75, 1.5); renderArrangeView(); };

  // Bottom 5-Tab Navigation
  document.querySelectorAll(".nav-btn").forEach((btn) => { btn.onclick = () => switchView(btn.dataset.view); });

  // Timing Toolbar
  document.getElementById("timing-ref-select").onchange = () => renderTimingView();
  document.getElementById("btn-auto-align").onclick = () => {
    pushUndoSnapshot();
    const refIdx = parseInt(document.getElementById("timing-ref-select").value, 10) || 0;
    const ref = engine.tracks[refIdx], target = engine.tracks[selectedTrackIdx];
    const res = engine.autoAlignTrackToReference(target, ref);
    document.getElementById("timing-result-badge").textContent = res.ok
      ? `Aligned ${target.name} to ${ref.name}: ${res.offsetMs > 0 ? "+" : ""}${res.offsetMs} ms (${res.confidence}% lock)`
      : res.reason;
    if (res.ok) { renderTimingView(); renderMixer(); vibrate(15); }
  };
  document.getElementById("btn-auto-align-all").onclick = () => {
    pushUndoSnapshot();
    const msg = runQuickAiAction(engine, "tighten_timing");
    document.getElementById("timing-result-badge").textContent = msg.replace(/\n/g, " ");
    renderAllViews(); vibrate(15);
  };
  document.getElementById("btn-reset-timing").onclick = () => {
    pushUndoSnapshot();
    for (const tr of engine.tracks) tr.timingOffsetMs = 0;
    if (engine.playing) engine.play(engine.getCurrentPlayheadSec());
    renderTimingView(); renderMixer();
    document.getElementById("timing-result-badge").textContent = "Reset all tracks to 0 ms.";
  };

  // AI Copilot + Gemini 3.5 Key + Voice Mic
  const geminiInput = document.getElementById("gemini-key-input");
  const geminiStatus = document.getElementById("gemini-status");
  const savedKey = localStorage.getItem("prosody_touch_gemini_key") || "";
  if (savedKey) { geminiInput.value = savedKey; geminiStatus.textContent = "Gemini 3.5 Ready"; }
  document.getElementById("btn-save-gemini").onclick = () => {
    const k = geminiInput.value.trim();
    localStorage.setItem("prosody_touch_gemini_key", k);
    geminiStatus.textContent = k ? "Gemini 3.5 Ready" : "Built-in AI Active";
    toast(k ? "Gemini 3.5 Flash-Lite key saved locally on tablet." : "Cleared Gemini key.");
  };
  document.getElementById("btn-ai-scan").onclick = () => { renderAiDiagnostics(); toast("Rescanned mix."); };

  const promptInput = document.getElementById("ai-prompt-input");
  const submitPrompt = async () => {
    const text = promptInput.value.trim();
    if (!text) return;
    promptInput.value = "";
    addChatMessage("user", text);
    const snap = snapshotMixState(engine);
    const res = await processAiPrompt(engine, text, localStorage.getItem("prosody_touch_gemini_key") || "");
    if (res.mutated) { undoStack.push(snap); updateUndoRedoButtons(); renderAllViews(); }
    addChatMessage("ai", res.reply);
  };
  document.getElementById("btn-ai-send").onclick = submitPrompt;
  promptInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submitPrompt(); });

  const micBtn = document.getElementById("btn-ai-mic");
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec) {
    const rec = new SpeechRec();
    rec.lang = "en-US"; rec.interimResults = false;
    rec.onstart = () => micBtn.classList.add("listening");
    rec.onend = () => micBtn.classList.remove("listening");
    rec.onresult = (ev) => { const s = ev.results?.[0]?.[0]?.transcript || ""; if (s) { promptInput.value = s; submitPrompt(); } };
    micBtn.onclick = () => { try { rec.start(); } catch {} };
  } else {
    micBtn.onclick = () => toast("Voice input unavailable in this browser — type your mix command!");
  }

  // D4: Two-finger Touch Pinch-to-Zoom on Arrange Timeline!
  const arrWrap = document.getElementById("arrange-tracks");
  if (arrWrap) {
    const activePointers = new Map();
    let pinchStartDist = 0;
    let pinchStartZoom = 1.0;
    arrWrap.addEventListener("pointerdown", (e) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2) {
        const pts = Array.from(activePointers.values());
        pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        pinchStartZoom = timelineZoom;
      }
    });
    arrWrap.addEventListener("pointermove", (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 2 && pinchStartDist > 20) {
        const pts = Array.from(activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        timelineZoom = clamp(pinchStartZoom * (dist / pinchStartDist), 0.5, 4.0);
        drawArrangeRuler();
        drawAllArrangeWaveforms();
      }
    });
    const clearPtr = (e) => activePointers.delete(e.pointerId);
    arrWrap.addEventListener("pointerup", clearPtr);
    arrWrap.addEventListener("pointercancel", clearPtr);
  }

  // E4: Bluetooth Keyboard Shortcuts on Galaxy Tab S12 Ultra (Space=Play, Cmd/Ctrl+Z=Undo, M=Mute, S=Solo)
  window.addEventListener("keydown", (e) => {
    const tag = (document.activeElement?.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea" || tag === "select") return;
    if (e.code === "Space") {
      e.preventDefault();
      document.getElementById("btn-play")?.click();
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) document.getElementById("btn-redo")?.click();
      else document.getElementById("btn-undo")?.click();
    } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "m") {
      const tr = engine.tracks[selectedTrackIdx];
      if (tr) { pushUndoSnapshot(); engine.setTrackMute(tr, !tr.mute); renderMixer(); renderArrange(); }
    } else if (!e.metaKey && !e.ctrlKey && e.key.toLowerCase() === "s") {
      const tr = engine.tracks[selectedTrackIdx];
      if (tr) { pushUndoSnapshot(); engine.setTrackSolo(tr, !tr.solo); renderMixer(); renderArrange(); }
    }
  });

  // D4: Gentle Auto-Detect Mac Wi-Fi Studio Status Pill + Latency Readout
  const wifiBtn = document.getElementById("btn-mac-wifi");
  const probeMacWifi = async () => {
    if (!wifiBtn) return;
    const saved = localStorage.getItem("prosody_mac_wifi_url");
    if (!saved) { wifiBtn.textContent = "⚡ Mac Wi-Fi"; wifiBtn.classList.remove("mac-live"); return; }
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 900);
      const t0 = performance.now();
      const r = await fetch(`${saved.replace(/\/+$/, "")}/api/ping`, { signal: ctrl.signal, cache: "no-store" });
      clearTimeout(t);
      if (r.ok) {
        const ms = Math.max(1, Math.round(performance.now() - t0));
        wifiBtn.textContent = `⚡ MAC ${ms}ms`;
        wifiBtn.classList.add("mac-live");
        return;
      }
    } catch {}
    wifiBtn.textContent = "⚡ Mac Wi-Fi";
    wifiBtn.classList.remove("mac-live");
  };
  probeMacWifi();
  setInterval(probeMacWifi, 12000);

  // F7: Wire Mix Snapshots A / B / C buttons
  ["A", "B", "C"].forEach((slot) => {
    document.getElementById(`btn-snap-${slot.toLowerCase()}`)?.addEventListener("click", () => handleMixSnapshotTap(slot));
  });
  document.getElementById("btn-snap-store")?.addEventListener("click", overwriteActiveMixSnapshot);
  updateMixSnapshotButtons();

  // Wave G: Offline IndexedDB Auto-Save Resume Card & Tab-Hide Flush
  document.getElementById("welcome-resume")?.addEventListener("click", resumeOfflineSession);
  loadSessionSummaryFromIdb().then((sum) => {
    if (!sum) return;
    const btn = document.getElementById("welcome-resume");
    const titleEl = document.getElementById("welcome-resume-title");
    const subEl = document.getElementById("welcome-resume-sub");
    if (btn && titleEl && subEl) {
      const agoMin = Math.max(1, Math.round((Date.now() - sum.savedAt) / 60000));
      const agoStr = agoMin < 60 ? `${agoMin}m ago` : `${Math.round(agoMin / 60)}h ago`;
      titleEl.textContent = `Resume "${sum.projectName}"`;
      subEl.textContent = `${sum.trackCount} tracks · ${Math.round(sum.bpm)} BPM · Auto-saved ${agoStr} (Offline IndexedDB)`;
      btn.classList.remove("hidden");
    }
  }).catch(() => {});
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && engine.tracks.length) {
      saveSessionToIdb(engine, snapshotMixState(engine), mixSnapshots).catch(() => {});
    }
  });
  window.addEventListener("pagehide", () => {
    if (engine.tracks.length) {
      saveSessionToIdb(engine, snapshotMixState(engine), mixSnapshots).catch(() => {});
    }
  });

  renderAiDiagnostics();
  animationLoop();
}

boot();
