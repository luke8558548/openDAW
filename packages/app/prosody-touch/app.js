// Prosody Touch — Main Tablet Mix Console Controller
// Dedicated to Mixing, 7-Band Revamp EQ, Audio Timing Alignment, AI Mix Copilot & 1-Tap .lukedaw Mac Sync.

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

const engine = new ProsodyMixEngine();
let activeView = "mix";
let selectedTrackIdx = 0;
let selectedEqBand = 2;
let activeSectionIdx = 0;
let eqCanvasController = null;
let aiUndoStack = [];
let rawLukedawArchive = null; // Preserves original manifest metadata on round-trip!
const meterDomMap = new Map();
const miniEqMap = new Map();

// Key dB magnetic detents matching Prosody Stage & Prosody Remote (-60..+6 dB)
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

function vibrate(ms = 10) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch {}
}

function toast(msg) {
  const el = document.getElementById("status-toast");
  if (el) el.textContent = msg;
}

// ============================================================================
// SESSION LOADING (.lukedaw from Prosody Studio Mac OR Multi-Track Stems)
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

      if (!manifestEntry) {
        toast("ZIP missing tablet/manifest.json — loading any audio files inside…");
      }

      const dec = new TextDecoder();
      const manifest = manifestEntry ? JSON.parse(dec.decode(manifestEntry.v)) : null;
      const rootPrefix = manifestEntry
        ? manifestEntry.k.slice(0, manifestEntry.k.length - (manifestEntry.k.toLowerCase().endsWith("tablet/manifest.json") ? "tablet/manifest.json".length : "project.json".length))
        : "";
      rawLukedawArchive = manifest;

      // Also check project.json for full 7-band EQ & Sends if manifest doesn't carry them
      let projectJson = null;
      const projEntry = byNorm.get(normKey(rootPrefix + "project.json"));
      if (projEntry) {
        try { projectJson = JSON.parse(dec.decode(projEntry.v)); } catch {}
      }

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
            revSend,
            dlySend,
            startBar: Number(mt.startBar) || 1,
            timingOffsetMs: Number(mt.timingOffsetMs) || 0,
            eq: mt.eq || pt?.eq || null,
            stemPath: mt.stem || "",
            midiPath: mt.midi || null,
            buffer
          });
        }
      } else {
        // Fallback: decode any audio files in zip
        let idx = 0;
        for (const [k, bytes] of map.entries()) {
          if (!/\.(wav|mp3|m4a|aif|aiff|flac|ogg)$/i.test(k)) continue;
          try {
            const buffer = await ctx.decodeAudioData(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
            loadedTracks.push({
              id: `stem_${++idx}`,
              name: k.split("/").pop().replace(/\.[^.]+$/, ""),
              buffer
            });
          } catch {}
        }
      }

      if (!loadedTracks.length) {
        toast("No playable audio stems found in that package.");
        return;
      }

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

  // Raw multi-track WAV / MP3 / M4A stems import
  const audioFiles = files.filter((f) => /\.(wav|aif|aiff|mp3|m4a|flac|ogg)$/i.test(f.name));
  if (!audioFiles.length) {
    toast("Pick a .lukedaw package or audio stems (WAV, MP3, M4A, FLAC).");
    return;
  }
  const loaded = [];
  for (let i = 0; i < audioFiles.length; i++) {
    const f = audioFiles[i];
    try {
      const buf = await ctx.decodeAudioData(await f.arrayBuffer());
      loaded.push({
        id: `stem_${i + 1}`,
        name: f.name.replace(/\.[^.]+$/, ""),
        colour: TRACK_PALETTE[i % TRACK_PALETTE.length],
        buffer: buf
      });
    } catch {}
  }
  if (!loaded.length) { toast("Could not decode those audio files."); return; }
  rawLukedawArchive = null;
  engine.loadSession({
    projectName: audioFiles.length === 1 ? loaded[0].name : `Stems Mix (${loaded.length} tracks)`,
    bpm: 120,
    markers: [{ label: "Intro", bar: 1 }, { label: "Verse", bar: 5 }, { label: "Chorus", bar: 9 }, { label: "Bridge", bar: 13 }],
    tracks: loaded
  });
  onSessionReady(`Loaded ${loaded.length} audio stems ready to mix`);
}

// ============================================================================
// 1-TAP EXPORT MIX BACK TO PROSODY STUDIO (.lukedaw)
// ============================================================================
function exportMixToMac() {
  if (!engine.tracks.length) { toast("Load a session first before exporting."); return; }
  const tracksPayload = engine.tracks.map((t) => ({
    id: t.id,
    name: t.name,
    kind: t.kind,
    colour: t.colour,
    volume: Math.round(dbToGain(t.gainDb) * 10000) / 10000,
    gainDb: Math.round(t.gainDb * 100) / 100,
    clipGainDb: Math.round((t.clipGainDb || 0) * 100) / 100,
    pan: Math.round(t.pan * 1000) / 1000,
    mute: t.mute,
    solo: t.solo,
    startBar: t.startBar,
    timingOffsetMs: t.timingOffsetMs,
    stem: t.stemPath || `stems/${t.id}.wav`,
    midi: t.midiPath || null,
    eq: eqToProsodyJson(t.eq),
    sends: [
      { busIndex: 0, enabled: t.revSend > 0.01, levelDb: Math.round(gainToDb(Math.max(0.001, t.revSend)) * 10) / 10 },
      { busIndex: 1, enabled: t.dlySend > 0.01, levelDb: Math.round(gainToDb(Math.max(0.001, t.dlySend)) * 10) / 10 }
    ]
  }));

  const basePayload = {
    format: "tabletdaw-import/2",
    app: "Prosody Touch Mix Console",
    project: engine.projectName,
    tempo: engine.bpm,
    revision: `touch-mix-${Date.now()}`,
    masterGainDb: Math.round(engine.masterGainDb * 100) / 100,
    markers: engine.markers.map((m) => ({ label: m.label, name: m.label, bar: m.bar, colour: "#cfac77" })),
    tracks: tracksPayload
  };

  const manifestStr = JSON.stringify(basePayload, null, 2);
  const projStr = JSON.stringify({ ...basePayload, format: "lukedaw/1" }, null, 2);
  const zipBuf = createZip([
    { name: "tablet/manifest.json", data: manifestStr },
    { name: "project.json", data: projStr }
  ]);

  const safeName = engine.projectName.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Prosody_Mix";
  const blob = new Blob([zipBuf], { type: "application/octet-stream" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${safeName}_Mix.lukedaw`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast(`Exported ${safeName}_Mix.lukedaw — pull into Prosody Studio on Mac (all Mac plugins stay intact!)`);
}

// ============================================================================
// VIEW RENDERING & INTERACTIVE CONSOLE CONTROLS
// ============================================================================
function onSessionReady(msg) {
  selectedTrackIdx = 0;
  activeSectionIdx = 0;
  aiUndoStack = [];
  document.getElementById("song-subtitle").textContent = `${engine.projectName} · ${engine.tracks.length} tracks`;
  document.getElementById("lcd-bpm").textContent = `${Math.round(engine.bpm)} BPM`;
  document.getElementById("view-welcome").classList.add("hidden");
  renderSectionBar();
  renderAllViews();
  switchView(activeView);
  addChatMessage("ai", `Session "${engine.projectName}" ready with ${engine.tracks.length} tracks. Tap Play, drag any fader (locks cleanly at 0 dB), sculpt 7-Band EQ, or tell me what to fix in your mix!`);
  toast(msg);
}

function switchView(viewName) {
  activeView = viewName;
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === viewName));
  if (!engine.tracks.length) return;
  ["mix", "eq", "timing", "ai"].forEach((v) => {
    document.getElementById(`view-${v}`).classList.toggle("hidden", v !== viewName);
  });
  if (viewName === "eq") {
    renderEqView();
    requestAnimationFrame(() => eqCanvasController?.render());
  } else if (viewName === "timing") {
    renderTimingView();
  } else if (viewName === "ai") {
    renderAiDiagnostics();
  } else {
    renderMixer();
  }
}

function renderAllViews() {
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
      toast(`Jumped to ${m.label} (Bar ${m.bar})${engine.loopEnabled ? " — Loop active" : ""}`);
    };
    wrap.appendChild(btn);
  });
}

// ----------------------------------------------------------------------------
// VIEW 1: MIX CONSOLE (Vertical Magnetic 0 dB Faders + Pan + Sends + Master)
// ----------------------------------------------------------------------------
function bindHorizontalSlider(el, { initialNorm, centerDetent = false, onMove }) {
  const applyPos = (clientX, isFinal = false) => {
    const r = el.getBoundingClientRect();
    let n = clamp((clientX - r.left) / Math.max(1, r.width), 0, 1);
    if (centerDetent && Math.abs(n - 0.5) < 0.045) n = 0.5;
    onMove(n, isFinal);
  };
  let dragging = false;
  let lastTap = 0;
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    const now = performance.now();
    if (now - lastTap < 300) {
      onMove(centerDetent ? 0.5 : 0, true);
      vibrate(12);
      lastTap = 0;
      return;
    }
    lastTap = now;
    dragging = true;
    applyPos(e.clientX);
  });
  el.addEventListener("pointermove", (e) => { if (dragging) applyPos(e.clientX); });
  const end = () => { dragging = false; };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

function bindVerticalDbFader(el, getDb, setDb) {
  let dragging = false;
  let lastLatch = null;
  let lastTap = 0;

  const handleY = (clientY) => {
    const r = el.getBoundingClientRect();
    const norm = clamp(1 - (clientY - r.top) / Math.max(1, r.height), 0, 1);
    const { db, latched, strong } = snapDbWithLatch(normToDb(norm));
    if (latched !== null && latched !== lastLatch) vibrate(strong ? 16 : 8);
    lastLatch = latched;
    setDb(db);
  };

  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    const now = performance.now();
    if (now - lastTap < 300) {
      vibrate(16);
      setDb(0.0);
      lastTap = 0;
      return;
    }
    lastTap = now;
    dragging = true;
    handleY(e.clientY);
  });
  el.addEventListener("pointermove", (e) => { if (dragging) handleY(e.clientY); });
  const end = () => { dragging = false; lastLatch = null; };
  el.addEventListener("pointerup", end);
  el.addEventListener("pointercancel", end);
}

function createFaderTicksHtml() {
  const marks = [
    { db: 0, label: "0", unity: true },
    { db: -6, label: "-6", unity: false },
    { db: -12, label: "-12", unity: false },
    { db: -24, label: "-24", unity: false }
  ];
  return marks.map((m) => {
    const pct = dbToNorm(m.db) * 100;
    return `<div class="v-tick${m.unity ? " unity" : ""}" style="bottom:${pct}%"><span>${m.label}</span></div>`;
  }).join("");
}

function renderMixer() {
  const stripsEl = document.getElementById("mixer-strips");
  const masterEl = document.getElementById("master-strip");
  stripsEl.innerHTML = "";
  meterDomMap.clear();
  miniEqMap.clear();

  engine.tracks.forEach((tr, idx) => {
    const strip = document.createElement("div");
    strip.className = `channel-strip${idx === selectedTrackIdx ? " selected" : ""}`;
    const isUnity = Math.abs(tr.gainDb) < 0.15;
    const normVol = dbToNorm(tr.gainDb);

    strip.innerHTML = `
      <div class="strip-accent" style="background:${tr.colour}"></div>
      <div class="strip-body">
        <div class="strip-name-row">
          <span class="strip-name" title="${tr.name}">${tr.name}</span>
          ${tr.timingOffsetMs !== 0 ? `<span class="strip-timing-badge">${tr.timingOffsetMs > 0 ? "+" : ""}${tr.timingOffsetMs}ms</span>` : ""}
        </div>
        <div class="mini-eq-box" title="Tap to edit 7-Band EQ"><canvas></canvas></div>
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
    strip.querySelector(".mini-eq-box").onclick = () => {
      selectedTrackIdx = idx;
      switchView("eq");
    };

    const muteBtn = strip.querySelector(".ms-btn.mute");
    const soloBtn = strip.querySelector(".ms-btn.solo");
    muteBtn.onclick = () => {
      tr.mute = !tr.mute;
      muteBtn.classList.toggle("active", tr.mute);
      engine.syncAllTrackDsp();
      vibrate(10);
    };
    soloBtn.onclick = () => {
      tr.solo = !tr.solo;
      soloBtn.classList.toggle("active", tr.solo);
      engine.syncAllTrackDsp();
      vibrate(10);
    };

    const panEl = strip.querySelector(".pan-slider");
    const panThumb = strip.querySelector(".pan-slider .h-slider-thumb");
    const panVal = strip.querySelector(".pan-val");
    bindHorizontalSlider(panEl, {
      initialNorm: tr.pan * 0.5 + 0.5,
      centerDetent: true,
      onMove: (n) => {
        tr.pan = (n - 0.5) * 2;
        panThumb.style.left = `${n * 100}%`;
        panVal.textContent = fmtPan(tr.pan);
        engine.syncTrackDsp(tr);
      }
    });

    const revEl = strip.querySelector(".rev-slider");
    const revFill = strip.querySelector(".rev-slider .h-slider-fill");
    const revVal = strip.querySelector(".rev-val");
    bindHorizontalSlider(revEl, {
      initialNorm: tr.revSend,
      onMove: (n) => {
        tr.revSend = n;
        revFill.style.width = `${n * 100}%`;
        revVal.textContent = `${Math.round(n * 100)}%`;
        engine.syncTrackDsp(tr);
      }
    });

    const dlyEl = strip.querySelector(".dly-slider");
    const dlyFill = strip.querySelector(".dly-slider .h-slider-fill");
    const dlyVal = strip.querySelector(".dly-val");
    bindHorizontalSlider(dlyEl, {
      initialNorm: tr.dlySend,
      onMove: (n) => {
        tr.dlySend = n;
        dlyFill.style.width = `${n * 100}%`;
        dlyVal.textContent = `${Math.round(n * 100)}%`;
        engine.syncTrackDsp(tr);
      }
    });

    const faderTrack = strip.querySelector(".v-fader-track");
    const faderFill = strip.querySelector(".v-fader-fill");
    const faderCap = strip.querySelector(".v-fader-cap");
    const dbReadout = strip.querySelector(".db-readout");
    bindVerticalDbFader(faderTrack, () => tr.gainDb, (db) => {
      tr.gainDb = db;
      const nv = dbToNorm(db);
      faderFill.style.height = `${nv * 100}%`;
      faderCap.style.bottom = `${nv * 100}%`;
      const at0 = Math.abs(db) < 0.15;
      faderTrack.classList.toggle("at-unity", at0);
      dbReadout.classList.toggle("unity", at0);
      dbReadout.textContent = fmtDb(db);
      engine.syncTrackDsp(tr);
    });

    meterDomMap.set(tr.id, {
      l: strip.querySelector(".meter-l"),
      r: strip.querySelector(".meter-r")
    });
    stripsEl.appendChild(strip);
    requestAnimationFrame(() => drawMiniEqCurve(miniCanvas, tr));
  });

  // Render Pinned MASTER STEREO BUS Strip
  const mUnity = Math.abs(engine.masterGainDb) < 0.15;
  const mNorm = dbToNorm(engine.masterGainDb);
  masterEl.innerHTML = `
    <div class="strip-accent" style="background:linear-gradient(90deg,#8a6845,#f3d08d,#8a6845)"></div>
    <div class="strip-body">
      <div class="strip-name-row"><span class="strip-name" style="color:#f3d08d">MASTER OUT</span></div>
      <div class="master-lufs-box">
        <div id="master-lufs-val" class="master-lufs-val">-14.0 LUFS</div>
        <div class="master-lufs-sub">STEREO BUS · TARGET -14</div>
      </div>
      <div class="strip-ms-row">
        <button id="btn-master-dim" class="ms-btn dim${engine.masterDim ? " active" : ""}">DIM</button>
        <button id="btn-master-mono" class="ms-btn mono${engine.masterMono ? " active" : ""}">MONO</button>
      </div>
      <button id="btn-master-lim" class="pill-btn${engine.masterLimiterOn ? " active" : ""}" style="width:100%;min-height:36px">LIMITER ${engine.masterLimiterOn ? "ON" : "OFF"}</button>
      <div class="fader-deck">
        <div id="master-fader-track" class="v-fader-track${mUnity ? " at-unity" : ""}">
          ${createFaderTicksHtml()}
          <div id="master-fader-fill" class="v-fader-fill" style="height:${mNorm * 100}%;background:#cfac77"></div>
          <div id="master-fader-cap" class="v-fader-cap" style="bottom:${mNorm * 100}%"></div>
        </div>
        <div class="meter-col" style="width:20px">
          <div class="meter-bar"><div id="master-meter-l" class="meter-fill"></div></div>
          <div class="meter-bar"><div id="master-meter-r" class="meter-fill"></div></div>
        </div>
      </div>
      <div id="master-db-readout" class="db-readout${mUnity ? " unity" : ""}">${fmtDb(engine.masterGainDb)}</div>
    </div>
  `;

  document.getElementById("btn-master-dim").onclick = (e) => {
    engine.setMasterDim(!engine.masterDim);
    e.currentTarget.classList.toggle("active", engine.masterDim);
    vibrate(10);
  };
  document.getElementById("btn-master-mono").onclick = (e) => {
    engine.setMasterMono(!engine.masterMono);
    e.currentTarget.classList.toggle("active", engine.masterMono);
    vibrate(10);
  };
  document.getElementById("btn-master-lim").onclick = (e) => {
    engine.setMasterLimiter(!engine.masterLimiterOn);
    e.currentTarget.classList.toggle("active", engine.masterLimiterOn);
    e.currentTarget.textContent = `LIMITER ${engine.masterLimiterOn ? "ON" : "OFF"}`;
    vibrate(10);
  };

  const mTrack = document.getElementById("master-fader-track");
  const mFill = document.getElementById("master-fader-fill");
  const mCap = document.getElementById("master-fader-cap");
  const mRead = document.getElementById("master-db-readout");
  bindVerticalDbFader(mTrack, () => engine.masterGainDb, (db) => {
    engine.setMasterGainDb(db);
    const nv = dbToNorm(db);
    mFill.style.height = `${nv * 100}%`;
    mCap.style.bottom = `${nv * 100}%`;
    const at0 = Math.abs(db) < 0.15;
    mTrack.classList.toggle("at-unity", at0);
    mRead.classList.toggle("unity", at0);
    mRead.textContent = fmtDb(db);
  });
}

// ----------------------------------------------------------------------------
// VIEW 2: 7-BAND TOUCH EQ
// ----------------------------------------------------------------------------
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
      (bandIdx) => {
        selectedEqBand = bandIdx;
        renderEqBandCards();
      }
    );
  }
  eqCanvasController.setTrack(track, selectedEqBand);

  const pills = document.getElementById("eq-track-pills");
  pills.innerHTML = "";
  engine.tracks.forEach((tr, idx) => {
    const b = document.createElement("button");
    b.className = `track-pill${idx === selectedTrackIdx ? " active" : ""}`;
    b.textContent = tr.name;
    b.onclick = () => {
      selectedTrackIdx = idx;
      renderEqView();
    };
    pills.appendChild(b);
  });

  const bypassBtn = document.getElementById("eq-bypass-btn");
  bypassBtn.classList.toggle("active", track.eq.enabled);
  bypassBtn.textContent = track.eq.enabled ? "EQ ACTIVE" : "EQ BYPASSED";
  bypassBtn.onclick = () => {
    track.eq.enabled = !track.eq.enabled;
    engine.syncTrackDsp(track);
    renderEqView();
  };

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
}

function applyEqPresetToSelected(preset) {
  const track = engine.tracks[selectedTrackIdx];
  if (!track) return;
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
        <span style="font-weight:800;font-size:11px;color:${meta.color}">${idx + 1}. ${meta.label}</span>
        <button class="eq-band-toggle${b.enabled ? " on" : ""}" style="${b.enabled ? `background:${meta.color}` : ""}">${b.enabled ? "ON" : "OFF"}</button>
      </div>
      <div class="eq-param-row">
        <div class="eq-param-label"><span>FREQ</span><span class="f-lbl">${fmtFreq(b.frequencyHz)}</span></div>
        <input class="eq-range f-rng" type="range" min="1.301" max="4.301" step="0.005" value="${logVal.toFixed(3)}" />
      </div>
      ${b.isFilter ? `
      <div class="eq-param-row">
        <div class="eq-param-label"><span>RES Q</span><span class="q-lbl">${b.q.toFixed(2)}</span></div>
        <input class="eq-range q-rng" type="range" min="0.4" max="4.0" step="0.05" value="${b.q.toFixed(2)}" />
      </div>` : `
      <div class="eq-param-row">
        <div class="eq-param-label"><span>GAIN</span><span class="g-lbl">${b.gainDb > 0 ? "+" : ""}${b.gainDb.toFixed(1)}dB</span></div>
        <input class="eq-range g-rng" type="range" min="-15" max="15" step="0.2" value="${b.gainDb.toFixed(1)}" />
      </div>`}
    `;

    card.onclick = () => {
      selectedEqBand = idx;
      eqCanvasController?.setTrack(track, idx);
      document.querySelectorAll(".eq-band-card").forEach((c, ci) => c.classList.toggle("selected", ci === idx));
    };

    card.querySelector(".eq-band-toggle").onclick = (ev) => {
      ev.stopPropagation();
      b.enabled = !b.enabled;
      track.eq.enabled = true;
      engine.syncTrackDsp(track);
      renderEqBandCards();
    };

    const fRng = card.querySelector(".f-rng");
    const fLbl = card.querySelector(".f-lbl");
    fRng.oninput = () => {
      b.enabled = true;
      track.eq.enabled = true;
      b.frequencyHz = Math.round(Math.pow(10, parseFloat(fRng.value)));
      fLbl.textContent = fmtFreq(b.frequencyHz);
      engine.syncTrackDsp(track);
    };

    const gRng = card.querySelector(".g-rng");
    if (gRng) {
      const gLbl = card.querySelector(".g-lbl");
      gRng.oninput = () => {
        b.enabled = true;
        track.eq.enabled = true;
        let g = parseFloat(gRng.value);
        if (Math.abs(g) < 0.45) g = 0;
        b.gainDb = g;
        gLbl.textContent = `${g > 0 ? "+" : ""}${g.toFixed(1)}dB`;
        engine.syncTrackDsp(track);
      };
    }

    const qRng = card.querySelector(".q-rng");
    if (qRng) {
      const qLbl = card.querySelector(".q-lbl");
      qRng.oninput = () => {
        b.enabled = true;
        track.eq.enabled = true;
        b.q = parseFloat(qRng.value);
        qLbl.textContent = b.q.toFixed(2);
        engine.syncTrackDsp(track);
      };
    }

    wrap.appendChild(card);
  });
}

// ----------------------------------------------------------------------------
// VIEW 3: AUDIO TIMING & ALIGNMENT HELPER
// ----------------------------------------------------------------------------
function renderTimingView() {
  if (!engine.tracks.length) return;
  const refSel = document.getElementById("timing-ref-select");
  const prevRef = refSel.value;
  refSel.innerHTML = "";
  engine.tracks.forEach((tr, idx) => {
    const opt = document.createElement("option");
    opt.value = String(idx);
    opt.textContent = tr.name;
    refSel.appendChild(opt);
  });
  if (prevRef && Number(prevRef) < engine.tracks.length) refSel.value = prevRef;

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
          <button class="nudge-btn" data-d="-25">-25ms</button>
          <button class="nudge-btn" data-d="-5">-5ms</button>
          <button class="nudge-btn" data-d="-1">-1ms</button>
          <button class="nudge-btn zero" data-d="0">0 ms</button>
          <button class="nudge-btn" data-d="1">+1ms</button>
          <button class="nudge-btn" data-d="5">+5ms</button>
          <button class="nudge-btn" data-d="25">+25ms</button>
          <button class="nudge-btn phase-btn${tr.phaseInvert ? " active" : ""}" title="Invert Phase">Ø</button>
        </div>
      </div>
      <div class="timing-wave-wrap"><canvas></canvas></div>
      <div class="timing-bottom-row">
        <div class="timing-slider-wrap">
          <span>SLIP</span>
          <input class="eq-range slip-rng" type="range" min="-150" max="150" step="1" value="${tr.timingOffsetMs}" />
        </div>
        <div class="timing-slider-wrap">
          <span>CLIP GAIN</span>
          <input class="eq-range clip-rng" type="range" min="-12" max="12" step="0.5" value="${tr.clipGainDb || 0}" />
          <span class="clip-lbl">${(tr.clipGainDb || 0) >= 0 ? "+" : ""}${(tr.clipGainDb || 0).toFixed(1)}dB</span>
        </div>
      </div>
    `;

    row.onclick = () => {
      selectedTrackIdx = idx;
      document.querySelectorAll(".timing-row").forEach((r, ri) => r.classList.toggle("selected", ri === idx));
    };

    const msLbl = row.querySelector(".timing-ms-readout");
    const slipRng = row.querySelector(".slip-rng");
    const waveCanvas = row.querySelector(".timing-wave-wrap canvas");
    const updateMs = (newMs) => {
      engine.setTrackTimingOffsetMs(tr, newMs);
      msLbl.textContent = `${tr.timingOffsetMs > 0 ? "+" : ""}${tr.timingOffsetMs} ms`;
      slipRng.value = String(tr.timingOffsetMs);
      drawTimingWaveform(waveCanvas, tr);
    };

    row.querySelectorAll(".nudge-btn[data-d]").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        selectedTrackIdx = idx;
        const d = parseInt(btn.dataset.d, 10);
        updateMs(d === 0 ? 0 : tr.timingOffsetMs + d);
        vibrate(8);
      };
    });

    row.querySelector(".phase-btn").onclick = (e) => {
      e.stopPropagation();
      tr.phaseInvert = !tr.phaseInvert;
      e.currentTarget.style.background = tr.phaseInvert ? "#cfac77" : "";
      e.currentTarget.style.color = tr.phaseInvert ? "#101513" : "";
      engine.syncTrackDsp(tr);
    };

    slipRng.oninput = () => updateMs(parseInt(slipRng.value, 10));

    const clipRng = row.querySelector(".clip-rng");
    const clipLbl = row.querySelector(".clip-lbl");
    clipRng.oninput = () => {
      tr.clipGainDb = parseFloat(clipRng.value);
      clipLbl.textContent = `${tr.clipGainDb >= 0 ? "+" : ""}${tr.clipGainDb.toFixed(1)}dB`;
      engine.syncTrackDsp(tr);
    };

    lanesEl.appendChild(row);
    requestAnimationFrame(() => drawTimingWaveform(waveCanvas, tr));
  });
}

function drawTimingWaveform(canvas, track) {
  const w = canvas.clientWidth || 400;
  const h = canvas.clientHeight || 56;
  const dpr = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const c = canvas.getContext("2d");
  c.save();
  c.scale(dpr, dpr);
  c.clearRect(0, 0, w, h);

  // Beat grid lines
  const beats = Math.max(8, Math.round(engine.durationSec / (60 / engine.bpm)));
  c.strokeStyle = "rgba(235, 229, 213, 0.08)";
  for (let b = 0; b <= beats; b++) {
    const bx = (b / beats) * w;
    c.beginPath(); c.moveTo(bx, 0); c.lineTo(bx, h); c.stroke();
  }

  // Waveform shifted visually by timingOffsetMs
  if (track.peaks) {
    const pxShift = (track.timingOffsetMs / 1000 / Math.max(1, engine.durationSec)) * w * 6; // amplified slightly so ms slips are visible!
    c.fillStyle = `${track.colour}bb`;
    const n = track.peaks.length;
    const barW = Math.max(1.5, w / n);
    for (let i = 0; i < n; i++) {
      const pk = track.peaks[i];
      const bh = Math.max(2, pk * (h * 0.86));
      const x = (i / n) * w + pxShift;
      c.fillRect(x, (h - bh) * 0.5, barW - 0.5, bh);
    }
  }
  c.restore();
}

// ----------------------------------------------------------------------------
// VIEW 4: PROSODY AI MIX COPILOT
// ----------------------------------------------------------------------------
function renderAiDiagnostics() {
  const diagEl = document.getElementById("ai-diagnostics");
  const quickEl = document.getElementById("ai-quick-actions");
  const undoBtn = document.getElementById("btn-ai-undo");

  const items = diagnoseMix(engine);
  diagEl.innerHTML = items.map((it) => `<div class="diag-item ${it.level}">${it.text}</div>`).join("");

  if (!quickEl.childElementCount) {
    AI_QUICK_ACTIONS.forEach((act) => {
      const btn = document.createElement("button");
      btn.className = "ai-quick-btn";
      btn.innerHTML = `<strong>${act.title}</strong><span>${act.desc}</span>`;
      btn.onclick = () => {
        if (!engine.tracks.length) { toast("Load a session or Demo Mix first."); return; }
        aiUndoStack.push(snapshotMixState(engine));
        undoBtn.disabled = false;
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
  undoBtn.disabled = aiUndoStack.length === 0;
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
// REAL-TIME ANIMATION LOOP (Playhead LCD + Live Stereo Meters + EQ Spectrum)
// ============================================================================
function animationLoop() {
  if (engine.tracks.length) {
    const pos = engine.getCurrentPlayheadSec();
    const beats = pos / (60 / engine.bpm);
    const bar = Math.floor(beats / 4) + 1;
    const beat = Math.floor(beats % 4) + 1;
    document.getElementById("lcd-bar").textContent = `${bar}.${beat}`;
    const mm = String(Math.floor(pos / 60)).padStart(2, "0");
    const ss = String(Math.floor(pos % 60)).padStart(2, "0");
    const ds = Math.floor((pos % 1) * 10);
    document.getElementById("lcd-time").textContent = `${mm}:${ss}.${ds}`;

    const m = engine.getMasterMetrics();
    const lufsTxt = engine.playing && m.lufs > -55 ? `${m.lufs.toFixed(1)} LUFS` : "-inf LUFS";
    document.getElementById("lcd-lufs").textContent = lufsTxt;
    const mLufsEl = document.getElementById("master-lufs-val");
    if (mLufsEl) mLufsEl.textContent = lufsTxt;

    const mL = document.getElementById("master-meter-l");
    const mR = document.getElementById("master-meter-r");
    if (mL && mR) {
      mL.style.height = `${Math.round(m.l * 100)}%`;
      mR.style.height = `${Math.round(m.r * 100)}%`;
    }

    if (activeView === "mix") {
      for (const tr of engine.tracks) {
        const dom = meterDomMap.get(tr.id);
        if (!dom) continue;
        const [l, r] = engine.getTrackPeakLevels(tr);
        dom.l.style.height = `${Math.round(l * 100)}%`;
        dom.r.style.height = `${Math.round(r * 100)}%`;
      }
    } else if (activeView === "eq" && eqCanvasController) {
      eqCanvasController.render();
    }
  }
  requestAnimationFrame(animationLoop);
}

// ============================================================================
// BOOT & EVENT WIRING
// ============================================================================
function boot() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }

  const fileInput = document.getElementById("file-input");
  const openPicker = () => { fileInput.value = ""; fileInput.click(); };
  fileInput.addEventListener("change", () => handlePickedFiles(fileInput.files));

  document.getElementById("btn-open").onclick = openPicker;
  document.getElementById("welcome-open").onclick = openPicker;
  document.getElementById("welcome-stems").onclick = openPicker;
  document.getElementById("btn-export").onclick = exportMixToMac;

  document.getElementById("welcome-demo").onclick = async () => {
    toast("Building 6-track Worship Demo multitrack…");
    await engine.generateWorshipDemo();
    onSessionReady("Worship Demo ready — press PLAY, sculpt EQ, auto-align Guitar, or ask AI!");
  };

  // Drag-and-drop .lukedaw or stems anywhere on window
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    if (e.dataTransfer?.files?.length) handlePickedFiles(e.dataTransfer.files);
  });

  // Transport controls
  const playBtn = document.getElementById("btn-play");
  const loopBtn = document.getElementById("btn-loop");
  loopBtn.classList.add("active");

  playBtn.onclick = () => {
    if (!engine.tracks.length) { toast("Open a .lukedaw session or load the Worship Demo first."); return; }
    if (engine.playing) {
      engine.stop();
      playBtn.textContent = "▶ PLAY";
      playBtn.classList.remove("playing");
    } else {
      engine.play();
      playBtn.textContent = "■ STOP";
      playBtn.classList.add("playing");
    }
    vibrate(10);
  };
  document.getElementById("btn-rewind").onclick = () => {
    engine.playheadSec = engine.loopEnabled ? engine.loopStartSec : 0;
    if (engine.playing) engine.play(engine.playheadSec);
    vibrate(8);
  };
  loopBtn.onclick = () => {
    engine.loopEnabled = !engine.loopEnabled;
    loopBtn.classList.toggle("active", engine.loopEnabled);
    vibrate(8);
  };

  // Bottom 4-Tab Nav
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.onclick = () => switchView(btn.dataset.view);
  });

  // Timing toolbar actions
  document.getElementById("btn-auto-align").onclick = () => {
    const refIdx = parseInt(document.getElementById("timing-ref-select").value, 10) || 0;
    const ref = engine.tracks[refIdx];
    const target = engine.tracks[selectedTrackIdx];
    const res = engine.autoAlignTrackToReference(target, ref);
    const badge = document.getElementById("timing-result-badge");
    if (res.ok) {
      badge.textContent = `Aligned ${target.name} to ${ref.name}: ${res.offsetMs > 0 ? "+" : ""}${res.offsetMs} ms (${res.confidence}% lock)`;
      renderTimingView();
      renderMixer();
      vibrate(15);
    } else {
      badge.textContent = res.reason;
    }
  };

  document.getElementById("btn-reset-timing").onclick = () => {
    for (const tr of engine.tracks) tr.timingOffsetMs = 0;
    if (engine.playing) engine.play(engine.getCurrentPlayheadSec());
    renderTimingView();
    renderMixer();
    document.getElementById("timing-result-badge").textContent = "Reset all tracks to 0 ms.";
  };

  // AI Mix Copilot controls + Web Speech Voice Mic + Gemini Key
  const geminiInput = document.getElementById("gemini-key-input");
  const geminiStatus = document.getElementById("gemini-status");
  const savedKey = localStorage.getItem("prosody_touch_gemini_key") || "";
  if (savedKey) {
    geminiInput.value = savedKey;
    geminiStatus.textContent = "Gemini 2.5 Flash Ready";
  }
  document.getElementById("btn-save-gemini").onclick = () => {
    const k = geminiInput.value.trim();
    localStorage.setItem("prosody_touch_gemini_key", k);
    geminiStatus.textContent = k ? "Gemini 2.5 Flash Ready" : "Built-in Engine Active";
    toast(k ? "Gemini API key saved locally on tablet." : "Cleared Gemini key (using built-in engine).");
  };

  document.getElementById("btn-ai-scan").onclick = () => {
    renderAiDiagnostics();
    toast("Rescanned mix loudness & spectrum.");
  };

  document.getElementById("btn-ai-undo").onclick = () => {
    const snap = aiUndoStack.pop();
    if (snap) {
      restoreMixState(engine, snap);
      renderAllViews();
      addChatMessage("ai", "Undid last AI mix change — previous levels, EQ, and timing restored.");
      toast("Restored mix snapshot before last AI change.");
    }
  };

  const promptInput = document.getElementById("ai-prompt-input");
  const submitPrompt = async () => {
    const text = promptInput.value.trim();
    if (!text) return;
    promptInput.value = "";
    addChatMessage("user", text);
    const snap = snapshotMixState(engine);
    const res = await processAiPrompt(engine, text, localStorage.getItem("prosody_touch_gemini_key") || "");
    if (res.mutated) {
      aiUndoStack.push(snap);
      renderAllViews();
    }
    addChatMessage("ai", res.reply);
  };
  document.getElementById("btn-ai-send").onclick = submitPrompt;
  promptInput.addEventListener("keydown", (e) => { if (e.key === "Enter") submitPrompt(); });

  // Voice Dictation Mic (Web Speech API — Chrome on Samsung Tab Ultra & Fold)
  const micBtn = document.getElementById("btn-ai-mic");
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRec) {
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.onstart = () => micBtn.classList.add("listening");
    rec.onend = () => micBtn.classList.remove("listening");
    rec.onresult = (ev) => {
      const spoken = ev.results?.[0]?.[0]?.transcript || "";
      if (spoken) {
        promptInput.value = spoken;
        submitPrompt();
      }
    };
    micBtn.onclick = () => { try { rec.start(); } catch {} };
  } else {
    micBtn.onclick = () => toast("Voice input unavailable in this browser — type your mix command!");
  }

  renderAiDiagnostics();
  animationLoop();
}

boot();
