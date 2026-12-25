// Prosody Touch AI Mix Copilot — Real Stem Analysis, Smart DSP Mix Actions, Undo Stack, Voice Mic & Optional Gemini 2.5 Flash

import { clamp, eqFromProsodyJson, eqToProsodyJson } from "./audio-engine.js";
import { EQ_PRESETS } from "./eq-canvas.js";

export const AI_QUICK_ACTIONS = [
  { id: "balance", title: "Balance Full Mix", desc: "Auto-level stems by RMS loudness" },
  { id: "vocal_clarity", title: "Vocal Clarity & Lift", desc: "Carve 260 Hz mud + 3.5 kHz presence + Hall" },
  { id: "clean_mud", title: "Clean Muddy Low-End", desc: "HPF non-bass tracks + clear 220 Hz" },
  { id: "tighten_timing", title: "Tighten Audio Timing", desc: "Auto-align loose tracks to Drums" },
  { id: "worship_polish", title: "Warm Worship Polish", desc: "Wide pads/guitars + warm piano + glue" },
  { id: "master_streaming", title: "Master (-14 LUFS)", desc: "Set Master Limiter & loudness target" }
];

function classifyRole(name) {
  const n = (name || "").toLowerCase();
  if (/vocal|vox|voice|lead v|choir|bgv|backing/.test(n)) return "vocal";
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
    masterLimiterOn: engine.masterLimiterOn,
    tracks: engine.tracks.map((t) => ({
      id: t.id,
      gainDb: t.gainDb,
      clipGainDb: t.clipGainDb,
      pan: t.pan,
      mute: t.mute,
      solo: t.solo,
      revSend: t.revSend,
      dlySend: t.dlySend,
      timingOffsetMs: t.timingOffsetMs,
      eq: eqToProsodyJson(t.eq)
    }))
  };
}

export function restoreMixState(engine, snap) {
  if (!snap) return;
  engine.setMasterGainDb(snap.masterGainDb);
  engine.setMasterLimiter(snap.masterLimiterOn);
  for (const st of snap.tracks) {
    const tr = engine.tracks.find((t) => t.id === st.id);
    if (!tr) continue;
    tr.gainDb = st.gainDb;
    tr.clipGainDb = st.clipGainDb;
    tr.pan = st.pan;
    tr.mute = st.mute;
    tr.solo = st.solo;
    tr.revSend = st.revSend;
    tr.dlySend = st.dlySend;
    tr.timingOffsetMs = st.timingOffsetMs;
    tr.eq = eqFromProsodyJson(st.eq);
  }
  engine.syncAllTrackDsp();
  if (engine.playing) engine.play(engine.getCurrentPlayheadSec());
}

export function diagnoseMix(engine) {
  const items = [];
  if (!engine.tracks.length) {
    return [{ level: "info", text: "Load a .lukedaw session or Worship Demo to run real audio mix diagnostics." }];
  }
  const analyzed = engine.tracks.map((t) => ({ track: t, role: classifyRole(t.name), ...engine.analyzeTrackRmsAndSpectrum(t) }));
  const vocal = analyzed.find((a) => a.role === "vocal");
  const bass = analyzed.find((a) => a.role === "bass");
  const drums = analyzed.find((a) => a.role === "drums");
  const avgDb = analyzed.reduce((s, a) => s + a.rmsDb, 0) / analyzed.length;

  if (vocal && vocal.rmsDb < avgDb - 2.5) {
    items.push({ level: "warn", text: `${vocal.track.name} sits ${Math.round(avgDb - vocal.rmsDb)} dB below the band average — try "Vocal Clarity & Lift".` });
  } else if (vocal) {
    items.push({ level: "good", text: `${vocal.track.name} loudness sits well in front of the band.` });
  }

  if (bass && drums && bass.rmsDb > drums.rmsDb + 3) {
    items.push({ level: "warn", text: `${bass.track.name} is overpowering ${drums.track.name} in the low end — try "Clean Muddy Low-End" or trim Bass -2 dB.` });
  }

  const noHpfCount = analyzed.filter((a) => a.role !== "bass" && a.role !== "drums" && !a.track.eq.bands[0].enabled).length;
  if (noHpfCount >= 2) {
    items.push({ level: "warn", text: `${noHpfCount} melodic tracks have no High-Pass Filter — low-end mud can build up around 100–250 Hz.` });
  } else {
    items.push({ level: "good", text: "High-pass filtering is keeping your low end clean and focused." });
  }

  const offTimed = engine.tracks.filter((t) => Math.abs(t.timingOffsetMs) >= 5);
  if (offTimed.length > 0) {
    items.push({ level: "good", text: `Timing alignment active on: ${offTimed.map((t) => `${t.name} (${t.timingOffsetMs > 0 ? "+" : ""}${t.timingOffsetMs}ms)`).join(", ")}.` });
  } else if (drums && engine.tracks.length > 2) {
    items.push({ level: "info", text: `Tip: Run "Tighten Audio Timing" to check transient lock against ${drums.track.name}.` });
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
    return `Balanced ${changes.length} stems by measured RMS loudness:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "vocal_clarity") {
    const vocals = engine.tracks.filter((t) => classifyRole(t.name) === "vocal");
    const targets = vocals.length ? vocals : [engine.tracks[engine.tracks.length - 1]];
    for (const v of targets) {
      applyPresetToTrack(v, "Vocal Clarity");
      v.gainDb = clamp(Math.round((v.gainDb + 2.5) * 10) / 10, -18, 4);
      v.revSend = Math.max(v.revSend, 0.24);
      v.dlySend = Math.max(v.dlySend, 0.14);
      changes.push(`${v.name}: HPF 95 Hz, -3.2 dB @ 260 Hz, +3 dB @ 3.5 kHz, +2.5 dB Air, fader ${v.gainDb >= 0 ? "+" : ""}${v.gainDb.toFixed(1)} dB`);
    }
    engine.syncAllTrackDsp();
    return `Vocal Clarity & Lift applied:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "clean_mud") {
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      if (role === "bass") {
        applyPresetToTrack(tr, "Tight Bass");
        tr.gainDb = clamp(tr.gainDb - 1.5, -24, 4);
        changes.push(`${tr.name}: Tight Bass EQ (-2.5 dB @ 210 Hz, -1.5 dB level)`);
      } else if (role === "drums") {
        tr.eq.enabled = true;
        tr.eq.bands[2] = { ...tr.eq.bands[2], enabled: true, frequencyHz: 340, gainDb: -2.4, q: 1.4 };
        changes.push(`${tr.name}: Carve boxy 340 Hz (-2.4 dB)`);
      } else {
        tr.eq.enabled = true;
        tr.eq.bands[0] = { ...tr.eq.bands[0], enabled: true, frequencyHz: role === "piano" ? 75 : 115, q: 0.71 };
        tr.eq.bands[2] = { ...tr.eq.bands[2], enabled: true, frequencyHz: 240, gainDb: -2.2, q: 1.3 };
        changes.push(`${tr.name}: HPF ${tr.eq.bands[0].frequencyHz} Hz + -2.2 dB @ 240 Hz`);
      }
    }
    engine.syncAllTrackDsp();
    return `Cleaned low-end mud across ${changes.length} tracks:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "tighten_timing") {
    const ref = engine.tracks.find((t) => classifyRole(t.name) === "drums") || engine.tracks[0];
    for (const tr of engine.tracks) {
      if (tr === ref) continue;
      const role = classifyRole(tr.name);
      if (role === "pad") continue; // Don't hard-quantize slow pads
      const res = engine.autoAlignTrackToReference(tr, ref);
      if (res.ok && Math.abs(res.deltaMs) >= 5) {
        changes.push(`${tr.name}: shifted ${res.offsetMs > 0 ? "+" : ""}${res.offsetMs} ms to lock with ${ref.name} (${res.confidence}% match)`);
      }
    }
    return changes.length
      ? `Tightened audio timing against ${ref.name}:\n• ${changes.join("\n• ")}`
      : `All rhythmic tracks are already tightly locked to ${ref.name}!`;
  }

  if (actionId === "worship_polish") {
    for (const tr of engine.tracks) {
      const role = classifyRole(tr.name);
      if (role === "piano") { applyPresetToTrack(tr, "Warm Piano"); tr.pan = -0.22; tr.revSend = 0.28; changes.push(`${tr.name}: Warm Piano EQ, pan L22, 28% Hall`); }
      else if (role === "pad") { applyPresetToTrack(tr, "Worship Pad Air"); tr.pan = 0.16; tr.revSend = 0.48; changes.push(`${tr.name}: Worship Air EQ, 48% Hall wash`); }
      else if (role === "guitar") { applyPresetToTrack(tr, "Electric Guitar Cut"); tr.pan = 0.42; tr.dlySend = 0.38; tr.revSend = 0.28; changes.push(`${tr.name}: Pan R42, dotted-8th delay + cut`); }
      else if (role === "vocal") { applyPresetToTrack(tr, "Vocal Clarity"); tr.pan = 0; tr.revSend = 0.26; tr.dlySend = 0.15; changes.push(`${tr.name}: Centered Vocal Clarity + Hall`); }
      else if (role === "drums") { applyPresetToTrack(tr, "Drum Punch"); changes.push(`${tr.name}: Drum Punch EQ`); }
      else if (role === "bass") { applyPresetToTrack(tr, "Tight Bass"); tr.pan = 0; changes.push(`${tr.name}: Centered Tight Bass`); }
    }
    engine.setMasterLimiter(true);
    engine.syncAllTrackDsp();
    return `Warm Worship Polish applied across your console:\n• ${changes.join("\n• ")}`;
  }

  if (actionId === "master_streaming") {
    engine.setMasterLimiter(true);
    engine.setMasterDim(false);
    engine.setMasterGainDb(1.5);
    return "Master Bus configured for streaming (-14 LUFS target): Brickwall Limiter ON (-1.2 dB ceiling), Master Trim +1.5 dB, Dim OFF.";
  }

  return "Done.";
}

function findTrackByPrompt(engine, prompt) {
  const p = prompt.toLowerCase();
  // Exact / multi-word name match first
  let best = null, bestScore = 0;
  for (const tr of engine.tracks) {
    const tn = tr.name.toLowerCase();
    let score = 0;
    if (p.includes(tn)) score += 10 + tn.length;
    for (const w of tn.split(/\s+/)) {
      if (w.length >= 3 && p.includes(w)) score += 4;
    }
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
  if (!p) return { reply: "Tell me what you'd like to hear — e.g. 'Make the vocal clearer' or 'Turn guitar down 2 dB'.", mutated: false };
  const low = p.toLowerCase();

  // Route high-level studio workflows directly to deterministic DSP actions
  if (/balance|auto.?mix|level everything/.test(low)) return { reply: runQuickAiAction(engine, "balance"), mutated: true };
  if (/mud|muddy|boxy|clean.*low|low.?end/.test(low)) return { reply: runQuickAiAction(engine, "clean_mud"), mutated: true };
  if (/worship|polish|lush/.test(low)) return { reply: runQuickAiAction(engine, "worship_polish"), mutated: true };
  if (/master|lufs|spotify|louder overall/.test(low)) return { reply: runQuickAiAction(engine, "master_streaming"), mutated: true };
  if (/tighten|align|timing|sync|in time|quantize/.test(low) && !/ms|millisecond/.test(low)) {
    return { reply: runQuickAiAction(engine, "tighten_timing"), mutated: true };
  }

  // Targeted track commands (volume, mute, solo, pan, reverb, delay, EQ character, ms nudge)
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

    if (/more reverb|add reverb|wet|bigger hall|wash/.test(low)) { target.revSend = clamp(target.revSend + 0.22, 0, 1); notes.push(`reverb send ${Math.round(target.revSend * 100)}%`); }
    else if (/less reverb|dry|drier/.test(low)) { target.revSend = clamp(target.revSend - 0.25, 0, 1); notes.push(`reverb send ${Math.round(target.revSend * 100)}%`); }
    if (/more delay|add delay|echo/.test(low)) { target.dlySend = clamp(target.dlySend + 0.22, 0, 1); notes.push(`delay send ${Math.round(target.dlySend * 100)}%`); }

    if (/clear|clarity|bright|presence|shine|air|top/.test(low)) {
      target.eq.enabled = true;
      target.eq.bands[0] = { ...target.eq.bands[0], enabled: true, frequencyHz: 95 };
      target.eq.bands[2] = { ...target.eq.bands[2], enabled: true, frequencyHz: 260, gainDb: -2.8, q: 1.4 };
      target.eq.bands[4] = { ...target.eq.bands[4], enabled: true, frequencyHz: 3600, gainDb: 2.8, q: 1.2 };
      target.eq.bands[5] = { ...target.eq.bands[5], enabled: true, frequencyHz: 10500, gainDb: 2.4 };
      notes.push("applied Clarity & Air EQ curve");
    } else if (/warm|warmer|soft|mellow|darker|less harsh/.test(low)) {
      target.eq.enabled = true;
      target.eq.bands[1] = { ...target.eq.bands[1], enabled: true, frequencyHz: 110, gainDb: 2.2 };
      target.eq.bands[4] = { ...target.eq.bands[4], enabled: true, frequencyHz: 3200, gainDb: -2.4, q: 1.3 };
      notes.push("applied Warmth EQ (+2.2 dB @ 110 Hz, -2.4 dB @ 3.2 kHz)");
    } else if (/punch|punchy|tight/.test(low)) {
      applyPresetToTrack(target, classifyRole(target.name) === "bass" ? "Tight Bass" : "Drum Punch");
      notes.push("applied Punch EQ");
    }

    if (msMatch) {
      let ms = parseInt(msMatch[1], 10);
      if (/earlier|back|ahead|left/.test(low)) ms = -Math.abs(ms);
      else if (/later|delay|behind|right/.test(low)) ms = Math.abs(ms);
      engine.setTrackTimingOffsetMs(target, target.timingOffsetMs + ms);
      notes.push(`timing offset ${target.timingOffsetMs > 0 ? "+" : ""}${target.timingOffsetMs} ms`);
    }

    if (notes.length > 0) {
      engine.syncAllTrackDsp();
      return { reply: `Updated ${target.name}: ${notes.join(", ")}.`, mutated: true };
    }
  }

  if (/vocal.*clear|clarity/.test(low)) return { reply: runQuickAiAction(engine, "vocal_clarity"), mutated: true };

  // Optional Gemini 2.5 Flash live consultation if Luke saved his API key
  if (geminiKey && geminiKey.trim().length > 10) {
    try {
      const summary = engine.tracks.map((t) => `${t.name} (${t.gainDb.toFixed(1)} dB, pan ${Math.round(t.pan * 100)}, rev ${Math.round(t.revSend * 100)}%, timing ${t.timingOffsetMs}ms)`).join("; ");
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey.trim())}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `You are Prosody Touch AI Mix Engineer. Current session "${engine.projectName}" (${engine.bpm} BPM): ${summary}. Give a concise, practical 3-bullet mixing recommendation for: "${p}"`
            }]
          }]
        })
      });
      if (res.ok) {
        const data = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) return { reply: text.trim(), mutated: false };
      }
    } catch {}
  }

  return {
    reply: `I heard "${p}". Try naming a track or mix goal — for example:\n• "Make Lead Vocal clearer and +2 dB"\n• "Make Grand Piano warmer"\n• "Clean muddy low-end"\n• "Nudge Electric Guitar 20ms earlier"\n• "Balance the whole mix"`,
    mutated: false
  };
}
