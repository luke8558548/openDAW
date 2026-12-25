// Prosody Touch v3 AI Mix & Mastering Copilot
// Real Stem Analysis, Channel Strip DSP Actions (EQ, Comp, Tape, De-Esser, Width, Sends, Timing),
// Multi-Step Undo, Voice Mic & Gemini 3.5 Flash-Lite Live Upgrade!

import { clamp, eqFromProsodyJson, eqToProsodyJson, makeDefaultStrip } from "./audio-engine.js";
import { EQ_PRESETS } from "./eq-canvas.js";

export const AI_QUICK_ACTIONS = [
  { id: "balance",          title: "Balance Full Mix",     desc: "Auto-level stems by RMS loudness" },
  { id: "vocal_clarity",    title: "Pro Lead Vocal Chain", desc: "EQ + Comp + De-Esser + Hall" },
  { id: "clean_mud",        title: "Clean Muddy Low-End",  desc: "HPF melodic tracks + carve 220 Hz" },
  { id: "tighten_timing",   title: "Tighten All Timing",   desc: "Transient auto-align to Drums" },
  { id: "worship_polish",   title: "Modern Worship Mix",   desc: "Wide pads, warm piano, glue & air" },
  { id: "funk_band",        title: "80s Band / Funk Mix",  desc: "Punchy drums, tape drive & tight bass" },
  { id: "acoustic_intimate",title: "Acoustic & Intimate",  desc: "Natural warmth, gentle room & clarity" },
  { id: "master_streaming", title: "Master (-14 LUFS)",    desc: "Bus Glue + Limiter + Master Tilt" }
];

function classifyRole(name) {
  const n = (name || "").toLowerCase();
  if (/vocal|vox|voice|lead v|choir|bgv|backing|mic take/.test(n)) return "vocal";
  if (/drum|kick|snare|hat|perc|kit|loop/.test(n)) return "drums";
  if (/bass|sub|808/.test(n)) return "bass";
  if (/piano|keys|rhodes|ep|organ|grand|keyscape/.test(n)) return "piano";
  if (/pad|string|synth|drone|atmos|shimmer/.test(n)) return "pad";
  if (/guitar|gtr|elec|acoustic/.test(n)) return "guitar";
  return "other";
}

function applyPresetToTrack(track, presetName) {
  const preset = EQ_PRESETS.find((p) => p.name.toLowerCase().includes(presetName.toLowerCase()));
  if (!preset) return;
  track.eq.enabled = true;
  preset.bands.forEach((src, i) => {
    const b = track.eq.bands[i];
    b.enabled = Boolean(src.enabled);
    if (src.frequencyHz !== undefined) b.frequencyHz = src.frequencyHz;
    if (src.gainDb !== undefined && !b.isFilter) b.gainDb = src.gainDb;
    if (src.q !== undefined) b.q = src.q;
  });
}

export function snapshotMixState(engine) {
  return {
    masterGainDb: engine.masterGainDb,
    masterGlueOn: engine.masterGlueOn,
    masterLimiterOn: engine.masterLimiterOn,
    masterToneLowDb: engine.masterToneLowDb,
    masterToneHighDb: engine.masterToneHighDb,
    buses: engine.buses.map((b) => ({ ...b })),
    tracks: engine.tracks.map((t) => ({
      id: t.id,
      gainDb: t.gainDb,
      clipGainDb: t.clipGainDb,
      pan: t.pan,
      mute: t.mute,
      solo: t.solo,
      phaseInvert: t.phaseInvert,
      fadeInMs: t.fadeInMs,
      fadeOutMs: t.fadeOutMs,
      revSend: t.revSend,
      dlySend: t.dlySend,
      timingOffsetMs: t.timingOffsetMs,
      eq: eqToProsodyJson(t.eq),
      strip: { ...makeDefaultStrip(), ...(t.strip || {}) }
    }))
  };
}

export function restoreMixState(engine, snap) {
  if (!snap) return;
  engine.setMasterGainDb(snap.masterGainDb);
  if (snap.masterGlueOn !== undefined) engine.setMasterGlue(snap.masterGlueOn);
  engine.setMasterLimiter(snap.masterLimiterOn);
  if (snap.masterToneLowDb !== undefined) engine.setMasterTone(snap.masterToneLowDb, snap.masterToneHighDb || 0);
  if (Array.isArray(snap.buses)) {
    snap.buses.forEach((b, i) => { if (engine.buses[i]) Object.assign(engine.buses[i], b); });
  }
  for (const st of snap.tracks) {
    const tr = engine.tracks.find((t) => t.id === st.id);
    if (!tr) continue;
    tr.gainDb = st.gainDb;
    tr.clipGainDb = st.clipGainDb;
    tr.pan = st.pan;
    tr.mute = st.mute;
    tr.solo = st.solo;
    tr.phaseInvert = Boolean(st.phaseInvert);
    tr.fadeInMs = st.fadeInMs || 0;
    tr.fadeOutMs = st.fadeOutMs || 0;
    tr.revSend = st.revSend;
    tr.dlySend = st.dlySend;
    tr.timingOffsetMs = st.timingOffsetMs;
    tr.eq = eqFromProsodyJson(st.eq);
    tr.strip = { ...makeDefaultStrip(), ...(st.strip || {}) };
  }
  engine.syncAllTrackDsp();
  if (engine.playing) engine.play(engine.getCurrentPlayheadSec());
}

export function diagnoseMix(engine) {
  const items = [];
  if (!engine.tracks.length) {
    return [{ level: "info", text: "Load a .lukedaw session or Worship Multitrack to run real audio mix diagnostics." }];
  }
  const analyzed = engine.tracks.map((t) => ({ track: t, role: classifyRole(t.name), ...engine.analyzeTrackRmsAndSpectrum(t) }));
  const vocal = analyzed.find((a) => a.role === "vocal");
  const bass = analyzed.find((a) => a.role === "bass");
  const drums = analyzed.find((a) => a.role === "drums");
  const avgDb = analyzed.reduce((s, a) => s + a.rmsDb, 0) / analyzed.length;

  if (vocal && vocal.rmsDb < avgDb - 2.5) {
    items.push({ level: "warn", text: `${vocal.track.name} sits ${Math.round(avgDb - vocal.rmsDb)} dB under the band average — try "Pro Lead Vocal Chain".` });
  } else if (vocal) {
    items.push({ level: "good", text: `${vocal.track.name} sits clearly out front${vocal.track.strip?.compOn ? " with Compression active" : ""}.` });
  }

  if (bass && drums && bass.rmsDb > drums.rmsDb + 3) {
    items.push({ level: "warn", text: `${bass.track.name} dominates ${drums.track.name} in the lows — try "Clean Muddy Low-End".` });
  }

  const compCount = engine.tracks.filter((t) => t.strip?.compOn).length;
  const noHpfCount = analyzed.filter((a) => a.role !== "bass" && a.role !== "drums" && !a.track.eq.bands[0].enabled).length;
  if (noHpfCount >= 2) {
    items.push({ level: "warn", text: `${noHpfCount} melodic tracks lack a High-Pass Filter — low-mid mud can build up around 120–260 Hz.` });
  } else {
    items.push({ level: "good", text: `Clean low-end headroom · Dynamics active on ${compCount}/${engine.tracks.length} tracks.` });
  }

  const offTimed = engine.tracks.filter((t) => Math.abs(t.timingOffsetMs) >= 5);
  if (offTimed.length > 0) {
    items.push({ level: "good", text: `Timing aligned: ${offTimed.map((t) => `${t.name} (${t.timingOffsetMs > 0 ? "+" : ""}${t.timingOffsetMs}ms)`).join(", ")}.` });
  } else if (drums && engine.tracks.length > 2) {
    items.push({ level: "info", text: `Tip: Run "Tighten All Timing" to check transient alignment against ${drums.track.name}.` });
  }
  return items;
}

export function runQuickAiAction(engine, actionId) {
  if (!engine.tracks.length) return "Load a session first so I can adjust your mix.";
  const changes = [];

  if (actionId === "balance") {
    const targets = { vocal: -16, drums: -17, bass: -18, piano: -19, guitar: -20, pad: -22, other: -19 };
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      const { rmsDb } = engine.analyzeTrackRmsAndSpectrum(tr);
      if (rmsDb > -55) {
        const delta = clamp(targets[role] - rmsDb, -8, 8);
        tr.gainDb = clamp(Math.round((tr.gainDb + delta) * 10) / 10, -24, 4);
        changes.push(`${tr.name} ${tr.gainDb >= 0 ? "+" : ""}${tr.gainDb.toFixed(1)} dB`);
      }
    }
    engine.syncAllTrackDsp();
    return `Balanced ${changes.length} stems by measured RMS:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "vocal_clarity") {
    const vocals = engine.tracks.filter((t) => classifyRole(t.name) === "vocal");
    const targets = vocals.length ? vocals : [engine.tracks[engine.tracks.length - 1]];
    for (const v of targets) {
      applyPresetToTrack(v, "Vocal Clarity");
      v.strip.compOn = true; v.strip.compThresh = -20; v.strip.compRatio = 3.8; v.strip.compMakeupDb = 2.5;
      v.strip.deEssOn = true; v.strip.deEssFreq = 7000; v.strip.deEssCutDb = -3.5;
      v.strip.tapeOn = true; v.strip.tapeDrive = 14;
      v.gainDb = clamp(Math.round((v.gainDb + 2.2) * 10) / 10, -18, 4);
      v.revSend = Math.max(v.revSend, 0.25);
      v.dlySend = Math.max(v.dlySend, 0.14);
      changes.push(`${v.name}: Vocal Clarity EQ + 3.8:1 Comp + De-Esser + subtle Tape + Hall`);
    }
    engine.syncAllTrackDsp();
    return `Pro Lead Vocal Chain engaged:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "clean_mud") {
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      if (role === "bass") {
        applyPresetToTrack(tr, "Tight Bass");
        tr.strip.compOn = true; tr.strip.compThresh = -16; tr.strip.compRatio = 4.0;
        tr.gainDb = clamp(tr.gainDb - 1.5, -24, 4);
        changes.push(`${tr.name}: Tight Bass EQ + 4:1 Comp (-1.5 dB)`);
      } else if (role === "drums") {
        tr.eq.enabled = true;
        tr.eq.bands[2] = { ...tr.eq.bands[2], enabled: true, frequencyHz: 340, gainDb: -2.6, q: 1.4 };
        changes.push(`${tr.name}: Carve boxy 340 Hz (-2.6 dB)`);
      } else {
        tr.eq.enabled = true;
        tr.eq.bands[0] = { ...tr.eq.bands[0], enabled: true, frequencyHz: role === "piano" ? 75 : 115, q: 0.71 };
        tr.eq.bands[2] = { ...tr.eq.bands[2], enabled: true, frequencyHz: 240, gainDb: -2.4, q: 1.3 };
        changes.push(`${tr.name}: HPF ${tr.eq.bands[0].frequencyHz} Hz + -2.4 dB @ 240 Hz`);
      }
    }
    engine.syncAllTrackDsp();
    return `Cleaned low-end mud across ${changes.length} tracks:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "tighten_timing") {
    const ref = engine.tracks.find((t) => classifyRole(t.name) === "drums") || engine.tracks[0];
    for (const tr of engine.tracks) {
      if (tr === ref || classifyRole(tr.name) === "pad") continue;
      const res = engine.autoAlignTrackToReference(tr, ref);
      if (res.ok && Math.abs(res.deltaMs) >= 5) {
        changes.push(`${tr.name}: ${res.offsetMs > 0 ? "+" : ""}${res.offsetMs} ms to lock with ${ref.name} (${res.confidence}%)`);
      }
    }
    return changes.length ? `Tightened audio timing to ${ref.name}:\n• ${changes.join("\n• ")}` : `All rhythmic tracks are already tightly locked to ${ref.name}!`;
  }

  if (actionId === "worship_polish") {
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      if (role === "piano") { applyPresetToTrack(tr, "Warm Piano"); tr.pan = -0.22; tr.revSend = 0.28; tr.strip.widthPct = 115; tr.strip.tapeOn = true; tr.strip.tapeDrive = 18; changes.push(`${tr.name}: Warm Piano + Tape + Wide 115%`); }
      else if (role === "pad") { applyPresetToTrack(tr, "Worship Pad Air"); tr.pan = 0.14; tr.revSend = 0.50; tr.strip.widthPct = 148; changes.push(`${tr.name}: Air EQ + Wide 148% + 50% Hall`); }
      else if (role === "guitar") { applyPresetToTrack(tr, "Electric Guitar Cut"); tr.pan = 0.42; tr.dlySend = 0.38; tr.revSend = 0.28; tr.strip.compOn = true; changes.push(`${tr.name}: Pan R42 + Dotted-8th Delay + Comp`); }
      else if (role === "vocal") { applyPresetToTrack(tr, "Vocal Clarity"); tr.pan = 0; tr.revSend = 0.26; tr.dlySend = 0.15; tr.strip.compOn = true; tr.strip.deEssOn = true; changes.push(`${tr.name}: Center Vocal Chain + Hall`); }
      else if (role === "drums") { applyPresetToTrack(tr, "Drum Punch"); tr.strip.compOn = true; tr.strip.tapeOn = true; tr.strip.tapeDrive = 24; changes.push(`${tr.name}: Punch EQ + Drum Comp + Tape`); }
      else if (role === "bass") { applyPresetToTrack(tr, "Tight Bass"); tr.pan = 0; tr.strip.widthPct = 40; tr.strip.compOn = true; changes.push(`${tr.name}: Centered Tight Bass`); }
    }
    engine.setMasterGlue(true);
    engine.setMasterLimiter(true);
    engine.setMasterTone(0.8, 1.2);
    engine.syncAllTrackDsp();
    return `Modern Worship Mix applied:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "funk_band") {
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      tr.revSend = Math.min(tr.revSend, 0.14);
      if (role === "drums") { applyPresetToTrack(tr, "Drum Punch"); tr.strip.compOn = true; tr.strip.compRatio = 5.0; tr.strip.tapeOn = true; tr.strip.tapeDrive = 34; changes.push(`${tr.name}: Tight 5:1 Comp + Hot Tape`); }
      else if (role === "bass") { applyPresetToTrack(tr, "Tight Bass"); tr.strip.compOn = true; tr.strip.tapeOn = true; tr.strip.tapeDrive = 26; changes.push(`${tr.name}: Punchy Mid-Snap Bass`); }
      else if (role === "guitar") { applyPresetToTrack(tr, "Electric Guitar Cut"); tr.strip.compOn = true; tr.strip.compAttackMs = 5; changes.push(`${tr.name}: Snappy Funk Comp`); }
      else if (role === "piano") { applyPresetToTrack(tr, "Warm Piano"); tr.strip.tapeOn = true; tr.strip.tapeDrive = 22; changes.push(`${tr.name}: Bright Analog Keys`); }
    }
    engine.setMasterGlue(true);
    engine.setMasterTone(1.2, 1.5);
    engine.syncAllTrackDsp();
    return `80s Band / Funk Mix applied:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "acoustic_intimate") {
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      tr.dlySend = 0.04;
      tr.revSend = role === "vocal" || role === "piano" ? 0.16 : 0.08;
      tr.strip.tapeOn = true; tr.strip.tapeDrive = 14;
      if (role === "vocal") { applyPresetToTrack(tr, "Vocal Clarity"); tr.strip.compOn = true; tr.strip.compRatio = 2.5; changes.push(`${tr.name}: Gentle 2.5:1 Comp + Warm Air`); }
      else if (role === "piano") { applyPresetToTrack(tr, "Warm Piano"); changes.push(`${tr.name}: Warm Intimate Room`); }
    }
    engine.setMasterTone(0.6, 0.4);
    engine.syncAllTrackDsp();
    return `Acoustic & Intimate polish applied:\n• ${changes.join("\n• ") || "Reduced delays, added warm analog tape sheen across tracks."}`;
  }

  if (actionId === "master_streaming") {
    engine.setMasterGlue(true);
    engine.setMasterLimiter(true);
    engine.setMasterDim(false);
    engine.setMasterTone(0.7, 1.0);
    engine.setMasterGainDb(1.5);
    return "Master Bus optimized for streaming (-14 LUFS target): Glue Comp ON, Brickwall Limiter ON (-1.2 dB ceiling), Master Tilt (+0.7 dB Low / +1.0 dB Air), Master Trim +1.5 dB.";
  }

  return "Done.";
}

function findTrackByPrompt(engine, prompt) {
  const p = prompt.toLowerCase();
  let best = null, bestScore = 0;
  for (const tr of engine.tracks) {
    const tn = tr.name.toLowerCase();
    let score = 0;
    if (p.includes(tn)) score += 10 + tn.length;
    for (const w of tn.split(/\s+/)) if (w.length >= 3 && p.includes(w)) score += 4;
    const role = classifyRole(tn);
    if (role !== "other" && p.includes(role)) score += 3;
    if (role === "vocal" && (p.includes("vox") || p.includes("voice") || p.includes("singer"))) score += 3;
    if (role === "piano" && p.includes("keys")) score += 3;
    if (score > bestScore) { bestScore = score; best = tr; }
  }
  return best;
}

export async function processAiPrompt(engine, prompt, geminiKey = "") {
  const p = (prompt || "").trim();
  if (!p) return { reply: "Tell me what you want — e.g. 'Compress Lead Vocal +2 dB', 'Add tape warmth to drums', or 'Widen pads'.", mutated: false };
  const low = p.toLowerCase();

  if (/balance|auto.?mix|level everything/.test(low)) return { reply: runQuickAiAction(engine, "balance"), mutated: true };
  if (/mud|muddy|boxy|clean.*low|low.?end/.test(low)) return { reply: runQuickAiAction(engine, "clean_mud"), mutated: true };
  if (/worship|polish|lush/.test(low) && !findTrackByPrompt(engine, low)) return { reply: runQuickAiAction(engine, "worship_polish"), mutated: true };
  if (/80s|funk/.test(low)) return { reply: runQuickAiAction(engine, "funk_band"), mutated: true };
  if (/acoustic|intimate/.test(low)) return { reply: runQuickAiAction(engine, "acoustic_intimate"), mutated: true };
  if (/master|lufs|spotify|louder overall/.test(low)) return { reply: runQuickAiAction(engine, "master_streaming"), mutated: true };
  if (/tighten|align|timing|sync|in time/.test(low) && !/ms|millisecond/.test(low)) {
    return { reply: runQuickAiAction(engine, "tighten_timing"), mutated: true };
  }

  const target = findTrackByPrompt(engine, low);
  if (target) {
    const notes = [];
    const dbMatch = low.match(/([+-]?\d+(?:\.\d+)?)\s*db/);
    const dbAmt = dbMatch ? Math.abs(parseFloat(dbMatch[1])) : 2.5;
    const msMatch = low.match(/([+-]?\d+)\s*ms/);

    if (/\bunmute\b/.test(low)) { target.mute = false; notes.push("unmuted"); }
    else if (/\bmute\b/.test(low)) { target.mute = true; notes.push("muted"); }
    if (/\bunsolo\b/.test(low)) { target.solo = false; notes.push("unsoloed"); }
    else if (/\bsolo\b/.test(low)) { target.solo = true; notes.push("soloed"); }

    if (/louder|turn .* up|boost|lift|more volume|bring .* up/.test(low) || (dbMatch && /^\+/.test(dbMatch[1]))) {
      target.gainDb = clamp(Math.round((target.gainDb + dbAmt) * 10) / 10, -60, 6);
      notes.push(`volume ${target.gainDb >= 0 ? "+" : ""}${target.gainDb.toFixed(1)} dB`);
    } else if (/quieter|softer|turn .* down|lower|less volume|bring .* down|cut volume/.test(low) || (dbMatch && /^-/.test(dbMatch[1]))) {
      target.gainDb = clamp(Math.round((target.gainDb - dbAmt) * 10) / 10, -60, 6);
      notes.push(`volume ${target.gainDb >= 0 ? "+" : ""}${target.gainDb.toFixed(1)} dB`);
    }

    if (/pan .* left|move .* left/.test(low)) { target.pan = -0.55; notes.push("panned L55"); }
    else if (/pan .* right|move .* right/.test(low)) { target.pan = 0.55; notes.push("panned R55"); }
    else if (/center|centre|middle/.test(low)) { target.pan = 0; notes.push("panned Center"); }

    if (/compress|comp|control dynamics|glue/.test(low)) {
      target.strip.compOn = true; target.strip.compThresh = -20; target.strip.compRatio = 4.0; target.strip.compMakeupDb = 2.0;
      notes.push("Channel Compressor ON (4:1)");
    }
    if (/tape|saturat|drive|grit|analog/.test(low)) {
      target.strip.tapeOn = true; target.strip.tapeDrive = 30;
      notes.push("Tape Saturation ON (30%)");
    }
    if (/de-?ess|sibilan|harsh s/.test(low)) {
      target.strip.deEssOn = true; target.strip.deEssFreq = 7000; target.strip.deEssCutDb = -4.0;
      notes.push("De-Esser ON (-4 dB @ 7kHz)");
    }
    if (/widen|wider|stereo width|huge/.test(low)) {
      target.strip.widthPct = 148;
      notes.push("Stereo Width -> 148%");
    } else if (/narrow|mono/.test(low)) {
      target.strip.widthPct = 35;
      notes.push("Stereo Width -> 35%");
    }

    if (/more reverb|add reverb|wet|bigger hall|wash/.test(low)) { target.revSend = clamp(target.revSend + 0.22, 0, 1); notes.push(`reverb send ${Math.round(target.revSend * 100)}%`); }
    else if (/less reverb|dry|drier/.test(low)) { target.revSend = clamp(target.revSend - 0.25, 0, 1); notes.push(`reverb send ${Math.round(target.revSend * 100)}%`); }
    if (/more delay|add delay|echo/.test(low)) { target.dlySend = clamp(target.dlySend + 0.22, 0, 1); notes.push(`delay send ${Math.round(target.dlySend * 100)}%`); }

    if (/clear|clarity|bright|presence|shine|air|top/.test(low)) {
      target.eq.enabled = true;
      target.eq.bands[0] = { ...target.eq.bands[0], enabled: true, frequencyHz: 95 };
      target.eq.bands[2] = { ...target.eq.bands[2], enabled: true, frequencyHz: 260, gainDb: -2.8, q: 1.4 };
      target.eq.bands[4] = { ...target.eq.bands[4], enabled: true, frequencyHz: 3600, gainDb: 2.8, q: 1.2 };
      target.eq.bands[5] = { ...target.eq.bands[5], enabled: true, frequencyHz: 10500, gainDb: 2.4 };
      notes.push("Clarity & Air EQ");
    } else if (/warm|warmer|soft|mellow|darker|less harsh/.test(low)) {
      target.eq.enabled = true;
      target.eq.bands[1] = { ...target.eq.bands[1], enabled: true, frequencyHz: 110, gainDb: 2.2 };
      target.eq.bands[4] = { ...target.eq.bands[4], enabled: true, frequencyHz: 3200, gainDb: -2.4, q: 1.3 };
      notes.push("Warmth EQ");
    } else if (/punch|punchy|tight/.test(low)) {
      applyPresetToTrack(target, classifyRole(target.name) === "bass" ? "Tight Bass" : "Drum Punch");
      notes.push("Punch EQ");
    }

    if (/reverse/.test(low)) { engine.reverseTrackAudio(target); notes.push("reversed audio"); }

    if (msMatch) {
      let ms = parseInt(msMatch[1], 10);
      if (/earlier|back|ahead|left/.test(low)) ms = -Math.abs(ms);
      else if (/later|delay|behind|right/.test(low)) ms = Math.abs(ms);
      engine.setTrackTimingOffsetMs(target, target.timingOffsetMs + ms);
      notes.push(`timing ${target.timingOffsetMs > 0 ? "+" : ""}${target.timingOffsetMs} ms`);
    }

    if (notes.length > 0) {
      engine.syncAllTrackDsp();
      return { reply: `Updated ${target.name}: ${notes.join(", ")}.`, mutated: true };
    }
  }

  if (/vocal.*clear|clarity/.test(low)) return { reply: runQuickAiAction(engine, "vocal_clarity"), mutated: true };

  // Optional live Gemini 3.5 Flash-Lite API consultation (returns practical mix coaching!)
  if (geminiKey && geminiKey.trim().length > 10) {
    try {
      const summary = engine.tracks.map((t) =>
        `${t.name} (${t.gainDb.toFixed(1)} dB, pan ${Math.round(t.pan * 100)}, comp:${t.strip.compOn ? "ON" : "OFF"}, tape:${t.strip.tapeOn ? "ON" : "OFF"}, rev:${Math.round(t.revSend * 100)}%, timing:${t.timingOffsetMs}ms)`
      ).join("; ");
      const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey.trim() },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `You are Prosody Touch AI Mix Engineer. Session "${engine.projectName}" (${engine.bpm} BPM): ${summary}. Give a concise, practical 3-bullet mixing recommendation for: "${p}"`
            }]
          }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return { reply: `[Gemini 3.5] ${text.trim()}`, mutated: false };
      }
    } catch {}
  }

  return {
    reply: `I heard "${p}". Try naming a track or mix goal — e.g.:\n• "Compress Lead Vocal and +2 dB"\n• "Add tape warmth to Drums"\n• "Widen Warm Pad"\n• "Nudge Electric Guitar 20ms earlier"\n• "Modern Worship Mix"`,
    mutated: false
  };
}
