# Tablet DAW fork

This fork of openDAW (AGPL-3.0) is being shaped into a Logic/Cubasis-style DAW for large Android tablets, for a musician who plays, records, and edits their own parts.

## Direction
- Tablet-first touch layout: larger targets, bottom panels for keyboard, pads, mixer, piano roll
- Musical keyboard with sampled piano, chord pads, USB MIDI input
- Logic interchange: import stems + MIDI exported from Logic Pro (see the companion Logic Bridge in luke8558548/Tablet-daw), export MIDI back
- Installable PWA on Galaxy Tab Ultra, later wrapped as an Android APK
- Keep upstream mergeable: small, focused changes, documented here

## Status
- Fork created 2026-12-19. Design reference prototype lives in luke8558548/Tablet-daw.
- 2026-12-19: Cloudflare deploy secrets added; triggering build and deploy to tablet-daw.pages.dev.
- 2026-12-20: Luke tested on Tab Ultra - app opens, but adding a software instrument spun forever.
  Root cause: assets.opendaw.studio/api.opendaw.studio only send CORS headers for opendaw.studio
  origins, and the soundfont/sample index fetch retried indefinitely, so the instrument dialog
  never became ready. Fix: same-origin proxy (public/_worker.js, /cloud-assets + /cloud-api,
  isolation headers + SPA fallback in the worker), AssetRoot.ts routing, bounded index retry,
  dialog sources fall back to empty. Built-in synths (Vaporisateur, Neon, Tubular, Korpus,
  Guitar, openDrum...) need no download and always work.
- 2026-12-20 simplification + Logic-look pass 1 (coarse pointers only): 19px base font, 2.75rem
  minimum tap targets, 26px slider thumbs, taller track headers (4.5rem) and wider track-header
  column (inspector feel), instrument dialog starts without scripts/WebCLAP clutter (toggles
  remain), neutral dark-grey Logic-style chrome, taller gradient transport header.
- Luke to test: open tablet-daw.pages.dev, Add Instrument - list should appear (no endless
  spinner), pick Vaporisateur/Neon and play; try a soundfont/preset (cloud, via proxy);
  check tap sizes and grey look. Note: _headers/_redirects are ignored while _worker.js exists.
- 2026-12-20 pass 2 (Luke: instruments load but seem to load only one sample; still too small
  and scary to navigate on 14.6" Tab Ultra; wants simple Logic-like navigation):
  Verified live proxy downloads full multi-sample content (soundfont files 1.1-57MB intact,
  sampler-preset sample WAVs and preset files 200, api get.php fallback works). Likely culprits
  addressed: auto-load limit was 10MB so proper instruments (tens of MB) waited behind a Load
  button - raised to 64MB on touch; proxy now forwards Range/conditional headers and edge-caches
  cloud assets for a day; sample progress no longer divides by a missing Content-Length;
  soundfont downloads verify completeness. Much bigger coarse UI: 22px base, 3.25rem targets,
  34px slider thumbs, 5.75rem track headers, 23rem track column, 5rem transport header, larger
  instrument-picker rows. Simpler Logic-style header on touch: Tablet DAW label, transport
  centred, manuals/spotlight/base-frequency/CPU/screen-record hidden, screens reduced to
  Timeline (Default), Mixer, Piano. Desktop unchanged.
- Luke to test pass 2: reopen app, Add Instrument, pick Upright Piano (Soundfont) or a Sampler
  preset (e.g. Vibraphone) and play across the keyboard - all notes should sound, not one sample;
  check size/navigation; create a song: add track, record MIDI, edit in piano roll.
- Pass 2b from browser test of live site: clean start on touch (dashboard hides community/
  sponsors/links/tiles, Tablet DAW hero), labelled Tracks/Mixer/Play screen buttons, big
  Keyboard button in header opening a bottom-anchored two-octave keyboard with large keys
  (chord pads included upstream). Browser test confirmed Upright Piano KW soundfont loads
  fully via proxy (~1 min, no % progress shown) and plays multi-sample.
- Known gaps still: no % progress on big instrument loads; instrument picker still dense with
  cryptic names/tags and clicking a name creates the track before Ok; track headers still lack
  visible M/S/R/volume/pan; piano-roll editor keys/rows still small; devices panel and mixer
  still dense; boot is a black screen with tiny spinner; duplicate Add-instrument entry points
  and Browser/Mixer/Editor/Devices panel systems remain. Next pass should tackle picker
  plain-language shortlist (Piano first), track-header essentials, and piano-roll scale.
- 2026-12-20 pass 3 (Luke: piano loads/sounds good, bigger good, but Keyboard button
  errored; still clunky, bigger without feeling good): Keyboard error root cause was
  PianoRoll labelling 25 touch keys from only 18 computer-key shortcuts - keys 19+
  crashed. Fixed: note-name labels on touch, missing shortcuts guarded. Keyboard now
  auto-arms the focused/selected instrument track (label shows "Playing: ...", follows
  track selection), with clear Octave -/+ and Sustain (CC64) buttons; channel/velocity/
  scale clutter hidden on touch. Logic feel over raw scale: base font 22->20px, targets
  stay large, LCD-style inset transport display (bar/beat/tempo), raised transport
  buttons, track-header M/S/R + volume/pan enlarged to tappable size, focused track
  accent bar. Instrument picker on touch browses piano/keys first, then guitar/bass,
  drums, strings.
- Luke to test pass 3: tap Keyboard - should open docked at bottom, no error, and play
  the selected piano immediately; try Octave +/- and Sustain; check LCD/transport and
  track M/S/R buttons; Add Instrument should list pianos first. Report what still feels
  clunky vs Logic.
- Pass 3b tablet essentials: labelled Library button in header (opens instrument
  picker, piano first), big red Record button in transport, docked keyboard with
  chord pads (upstream) + sustain/octave. Piano-roll canvas scale and inspector
  panel remain deeper work, pending tablet-DAW research items.
- Pass 3c from tablet-DAW UX research (Cubasis/Logic iPad/GarageBand patterns,
  clean-room): labelled big Undo/Redo in control bar, keyboard multi-touch chords
  with velocity by touch position on key, engineer footer hidden on touch, big
  labelled Add instrument/audio buttons, drop-hint clutter hidden.
- Roadmap (research doc: Tablet-daw/docs/tablet-daw-ux-research.md): one bottom
  panel swapping Editor/Mixer/Keyboard/Pads/Instrument with labelled view bar +
  drag resize + tracks escape; picker tap=audition/Add=create/download %;
  piano-roll touch (taller rows, tap add, drag, long-press delete, quantize,
  +MIDI region); track headers colour/volume-slider-meter/pan; rounded coloured
  regions + yellow cycle + double-tap ruler; chord/drum pads auto-switch;
  pinch zoom; inspector left panel; mixer drawer polish; smart-controls macros;
  recording loop (auto-arm done for keyboard, count-in/metronome labels, takes);
  branded loading + plain status; UI scale presets; Logic import front door.
- 2026-12-20 pass 4 (Luke: keyboard good, sustain did not sustain, multi-touch unclear,
  LCD/Library/panels need polish; take sounds and playing to next level):
  Sustain root cause: CaptureMidi forwarded only note on/off and dropped CC64, so the
  pedal never reached the instrument. CaptureMidi now holds note-offs while CC64 is down
  (hardware pedals too), releases on pedal up, restriking a sustained pitch sends note-off
  first (no stacking/replay), captured note durations extend to pedal up. Test added.
  Keyboard: sustain toggles on pointer-down with "Sustain On" label, sustained keys glow
  amber until pedal up, pedal released when panel closes. Multi-touch: implicit pointer
  capture released, hit-testing via elementFromPoint (chords + glissando slide across keys,
  new note starts before old stops for smooth slide), touch-action none on panel/piano.
  Touch velocity curve: position on key (pow curve, soft at top) plus contact size boost.
  LCD: greener segmented feel, larger digits/labels, glow. Library on touch: plain
  categories (Piano & Keys first, Sampled Instruments, More Instruments), big rows,
  toggles hidden, Upright Piano ranked first, then acoustic piano, electric piano/keys,
  guitar, bass, drums, strings, synth. Overflow: dialog/header capped to viewport,
  keyboard panel max-height with scroll, close/control buttons pointer-events fixed
  (header was pointer-events none, so close was unreachable on touch).
  Sounds: master Maximizer already default on output in new projects; audio context
  already latencyHint 0; soundfont release comes from the instrument file. Default
  per-track reverb insert not added this pass (audition/device-chain risk) - roadmap:
  tasteful reverb send default on new instrument tracks, stereo width, release polish.
- Luke to test pass 4: tap Sustain (label changes to Sustain On), play chord, lift fingers
  - notes should ring on, keys amber; tap Sustain again - notes release. Play multi-finger
  chords and slide across keys. Soft tap near top of key vs firm low tap = quiet vs loud.
  Check Library categories/rows, LCD, and that panels close and nothing runs off-screen.
- 2026-12-20 pass 5 (autonomous, Luke: test/refine without him, surface when worth
  testing): labelled bottom view bar on touch (Tracks / Editor / Mixer / Keyboard /
  Library, active state, safe-area padding) - the Logic iPad/Cubasis one-panel
  navigation pattern, always thumb-reachable; Editor opens the content editor panel
  over Tracks. Download progress bars now show a percentage (soundfont/sample loads
  no longer look stuck). Branded loading screen (Tablet DAW, "Loading your studio")
  instead of a black screen with a tiny spinner; page title is Tablet DAW.
- Luke to test pass 5: bottom bar switches Tracks/Editor/Mixer, Keyboard toggles,
  Library opens picker; load a big piano and watch the % climb; cold start shows
  branded loading. Still roadmap: true one-bottom-panel swap (Editor/Mixer/Keyboard/
  Pads in one drawer), picker tap=audition/Add=create, piano-roll tap/long-press
  editing + quantize buttons, track colour/volume-slider-meter, default reverb send,
  pinch zoom, inspector, Logic import front door.
- Pass 5b (from desktop browser test): Piano Tutorial keyboard was display-only -
  keys now playable (pointer/touch, auto-arms first instrument track) with C note
  labels; Library entries distinguish duplicates in plain language (Sampled
  instrument + download size vs Preset ready to play vs Instrument rack), Load
  renamed Download, Ok renamed Add; transport Play button labels Play/Pause;
  Devices panel is flexible so closing Editor/Devices lets Timeline reclaim space.

- 2026-12-20 pass 6 (autonomous while Luke out): touch piano-roll editing - tap empty
  space adds a note (auditions, selects), tap a note selects/auditions, drag moves
  (existing), long-press deletes; labelled Quantize / Select all / Delete toolbar on
  touch with plain-language hint. Library hint on touch: tap to hear it, Add keeps it,
  Cancel removes it (audition already rolled back on Cancel). Cycle strip already
  yellow upstream. Still roadmap: picker track-created-on-tap semantics are audition
  by design; default reverb send, inspector, Logic import front door, pinch zoom,
  true one-bottom-panel drawer.
- Luke to test pass 6: open Editor on a piano region, tap empty grid to add notes,
  drag them, long-press to delete, Quantize button; Library hint clarity.

- 2026-12-20 pass 7 (autonomous, Luke out): default tasteful Room Reverb
  (wet -20 dB) on every new note/instrument track created through the Library,
  so piano/synths sit in a space like Logic defaults; pinch-to-zoom on the
  timeline ruler (two fingers, anchored at midpoint); Import from Logic front
  door on the start screen (replaces Neural Demux, whose engine is trimmed):
  pick Logic-exported stems, each becomes its own track at bar 1 in a new
  project, with plain instructions and a tempo reminder. MIDI-file import,
  inspector, true bottom drawer still roadmap.
- Luke to test pass 7: add a piano (hear the room), pinch the ruler to zoom,
  Import from Logic with a few exported stems.

- 2026-12-20 pass 8 (autonomous, Luke out): Import from Logic now accepts
  MIDI files (.mid/.midi) alongside audio stems in one pick; each MIDI file
  becomes its own editable note track (placeholder synth, swap in Library),
  multi-channel files split per channel via existing MidiImport (now accepts
  a provided file). Labelled Count-in button in touch header (tap toggles
  1/2 bars; was hidden in metronome long-press menu). Pads button added to
  bottom view bar (opens keyboard panel with chord pads). Still roadmap:
  inspector, true bottom drawer, regions polish, drum pads surface.
- Luke to test pass 8: Import from Logic with stems + a MIDI file together;
  Count-in button; Pads in bottom bar.

- 2026-12-20 pass 9 (autonomous, Luke out): Import from Logic MIDI tracks now
  land on a real piano (smallest Upright Piano soundfont, downloads via proxy)
  instead of a placeholder synth, falling back to the synth offline. Regions
  are Logic-style: rounded corners, saturated track colour, soft border,
  thicker border when selected. Labelled Click (metronome) button in the touch
  header beside Count-in. Dedicated drum pads (Kick/Snare/Clap/Hats/Tom/Crash/
  Ride, velocity by touch depth, multi-touch) under the chord pads in the
  Keyboard/Pads panel; play a drum instrument track with them. Still roadmap:
  inspector left panel, true one-bottom-panel drawer, picker tap=audition
  semantics.
- Luke to test pass 9: import a Logic MIDI file (piano plays), region look,
  Click button, drum pads on a drum track.

- 2026-12-20 pass 10 (autonomous, Luke out; includes unpushed pass 9):
  Save and Bounce buttons in the touch header (Save project; Bounce exports
  the mixdown with format/section dialog, Logic-style). Inspector in the
  bottom view bar opens the channel/instrument panel (renamed Inspector)
  over Tracks - Logic inspector/smart-controls home. Mixer channel strips
  wider on touch (118px) with larger names and mute/solo. Still roadmap:
  true one-bottom-panel drawer, picker tap=audition semantics, inspector
  region controls (quantize/transpose/velocity summary).
- Luke to test pass 10: Save, Bounce a song, Inspector button, Mixer strip
  size; plus pass 9 items (Logic MIDI piano, regions, Click, drum pads).

- 2026-12-20 pass 11 (autonomous final for today, Luke out): polish/stability.
  Touch overflow guards (no horizontal page scroll, dialogs capped/scrollable,
  bottom view bar scrolls sideways if needed, header buttons shrink instead of
  pushing off-screen). Library hint clearer: tap to hear it on your track,
  Add keeps it, Cancel removes it. Smart-controls macros assessed and left as
  roadmap (needs device-chain design, too risky blind). Duplicate capital-T
  workflow `Tablet-build.yml` still doubles every build; deleting it needs
  Luke or a browser session in GitHub (Muse cannot edit workflow files).
- CONSOLIDATED TEST LIST for Luke (passes 4-11, ~10 min on Tab Ultra):
  1. Cold start: branded loading, clean start screen, Import from Logic visible.
  2. New Project, Library: tap Upright Piano (hear it, % download), Add keeps
     it; reopen Library, Cancel removes the audition.
  3. Keyboard: Sustain On, chord, lift fingers (notes ring, amber keys),
     Sustain off releases; multi-finger chords, slide/glissando, soft top-of-key
     vs firm low tap; chord pads and drum pads (on a drum track).
  4. Bottom bar: Tracks / Editor / Mixer / Keyboard / Pads / Inspector /
     Library all switch; nothing runs off-screen; panels close properly.
  5. Editor: tap empty grid adds a note, drag moves, long-press deletes,
     Quantize button.
  6. Transport: LCD, Play/Pause label, red Record, Click and Count-in buttons,
     pinch ruler to zoom.
  7. Import from Logic: pick exported stems + a .mid file together; stems land
     as tracks, MIDI lands on a piano you can edit.
  8. Save, then Bounce the mixdown; Mixer strips wide enough to tap.
  Report anything small, clunky, silent, or off-screen - that is the next pass.

## Pass 12: polyphonic piano, editor resize, view-bar toggles (2026-12-20 night)
Luke: piano only monophonic, notes don't hold; Editor needs work, resizable; view-bar buttons only open, highlight stuck.
- Root cause candidates fixed: 500ms long-press context menu fired while holding keys (now exempt on play surfaces); Android pointercancel of first finger mid-chord cut its note (now rings until all fingers lift); imported sampler instruments set to 64 voices, legato/glide off.
- Bottom view bar: Editor/Inspector/Mixer/Keyboard/Pads toggle open AND close; Tracks closes panels; highlight reflects actual panel/screen/keyboard state.
- Panel resize handle is a visible 28px grip on touch (drag editor height); editor min height lowered.
Test: hold a piano chord 3+ seconds (rings, no menu), sustain on/off, tap Editor twice (opens/closes, highlight follows), drag the grey grip above Editor to resize.

## Pass 13: File menu, clean Library, hero instruments, typing keys
- Header decluttered on touch: File menu (New/Open/Recent/Save/Save As/Bounce/Import from Logic/Click/Count-in/Import/Export...), transport centre, only Undo + Library + Keyboard essential buttons remain; screen selector/peak meter/MIDI buttons hidden (bottom bar covers screens).
- Library on touch: no piano-roll preview, no filter toggles/auto-load field; each instrument has a ▶ Sample button playing a short demo phrase (drum pattern for drums); hero shortlist ranked/labelled first: Hero Piano (Upright), Hero Synth (Vaporisateur/Neon), Hero Drums (openDrum).
- Editor: Typing Keys toggle (A W S E D F T G Y H U J K...) plays the edited track while editing.

## Pass 14: compact Editor tools, bigger File menu, hero level-up
Luke: Editor Delete/Select-all buttons way too big/in the way; File options bigger with fewer items; another level up instruments + look/feel.
- Editor note tools: collapsed by default behind a small "Tools" button (tap to open, ✕ to close), buttons much smaller (1.9rem), short hint.
- File menu on touch: trimmed to Dashboard/New/Open/Recent/Save/Bounce/Import from Logic/Click/Count-in/Preferences; menu rows 48px, 17px type, wider.
- Hero instruments: Sample button now plays a musical chord voicing + melody (groove with velocities for drums); hero entries labelled with curated briefs in Library.
Test: Editor tools hidden until Tools tapped; File menu big rows, short list; Sample on Hero Piano/Synth/Drums.

- Forest accent (Luke): deep forest green over dark grey shell - green-tinted panels/header, forest selected/active states (view bar, Library, menus, focused track), LCD deep green tint. Tasteful, not garish.

- Pass 15: held-note spam fix. Finger jitter at key boundaries plus accumulating pointermove listeners could retrigger a held note fast. Now 24px movement hysteresis before glissando changes key, duplicate pitches ignored, one move/up subscription, context menu blocked on keyboard.

## Pass 16 (overnight 2026-12-21): Editor musical tools
- Editor Tools gains Humanise (gentle timing ±28 ticks with chords moving together, velocity ±8%), Key −/+ (transpose a semitone, for changing song key), Softer/Louder (velocity ±10%). All act on selected notes, or every note in the region if none are selected, and each tap is one undo step. Tools row wraps instead of running off-screen.
- Pass 15 note-spam fix verified in code on main (hysteresis, duplicate-pitch guard, single subscription); tablet feel still needs Luke's hold-a-chord test.
Test: open a piano region, Tools, Humanise (notes loosen slightly, Undo restores), Key + (everything up a semitone), Softer/Louder.

## Pass 17 (overnight 2026-12-21): chord pads follow a key you can set by touch
- Keyboard/Pads panel on touch now shows a plain key bar above the chord pads:
  Key − / Key + step the song key by semitone, Major/Minor buttons set the scale,
  and the label always shows the current key (e.g. "Key: G Major"). The seven pads
  rename and re-voice instantly to that key, so a progression is one tap per chord.
- Chord pads themselves are now proper touch targets on the tablet (tall pads,
  big chord names, forest-green active state) instead of tiny desktop cells.
- One undo step per key change; desktop layout unchanged.
Test: open Pads, tap Key + a few times and Major/Minor - pad names change (e.g.
G, Am, Bm, C...), tap pads to hear the progression; Undo restores the old key.

## Pass 18 (2026-12-21): one-tap recording + hero shortlist
- Record on touch now auto-arms the selected/focused track before starting
  (fallback: already-armed, then first instrument, then first track), so tapping
  Record never rolls silently with nothing armed. With no track it does not start
  and the state label says "Add a track to record". Desktop recording unchanged.
- Plain record state beside the transport on touch: "Ready: <track> · 1 bar
  count-in · Click on/off", "Counting in… get ready", "● Recording <track> — tap
  Stop to finish"; the Record button is labelled and becomes Stop while recording.
  Visible Click On/Off and Count-in 1/2 toggle buttons in the transport (were
  only in the File menu); they stay in sync with the File-menu settings.
- Library hero shortlist tightened to a few great ones, labelled with plain
  briefs: Hero Piano (Upright Piano soundfont, "warm upright — start here"),
  Hero Synth (Vaporisateur/Neon devices, no download), Hero Drums (drum-kit
  entries only, no longer every openDrum single). New "★ Start here" category
  at the top of the Library list filters to just the heroes, ranked
  piano/synth/drums first in All Instruments too.
Test: select a piano track, check "Ready: …" beside transport, tap Click and
Count-in to set them, tap Record (count-in, then play — notes land on that
track), tap Stop. Repeat without arming anything first and after selecting a
different track. Library: tap ★ Start here — only heroes, Sample each, Add one.

- Pass 18 build retry: Rust toolchain install failed in CI (infra), retriggering.

## Pass 19 (2026-12-21): Inspector smart controls
- Inspector on touch gains a forest-green Smart Controls panel on the left of
  the device chain: plain Tone (Warm-Bright), Space (Dry-Roomy), Echo,
  Punch, Volume and Pan sliders, with the selected track name and its
  volume/pan in the header and a Reset button. Desktop unchanged.
- Tone drives the first Revamp EQ (high shelf/bell up, lows down), Space the
  first Reverb (wet + decay; the default Room Reverb on new instrument
  tracks), Echo the first Delay (wet + feedback), Punch the first
  Compressor (threshold/ratio/makeup). A missing device is created neutral
  and plainly labelled (Tone EQ / Echo / Punch) only when its slider first
  moves - opening the Inspector changes nothing. Space/Echo/Punch at Off
  disable their device; Reset returns Tone/Space/Echo/Punch/Pan to neutral
  without creating devices or touching Volume.
- Sliders follow track selection and stay in sync when the underlying
  device knobs or channel strip change. Limits: macros drive the first
  matching device only, Tone reads back from the high-shelf gain, and
  composite-cell hosts show no smart panel.
Test: select a piano track, open Inspector - header shows its name/volume/
pan; drag Space (room grows), Tone right (brighter) then left (warmer),
Echo and Punch up, Volume/Pan; switch tracks (sliders follow); Reset.
Check the new Tone EQ/Echo/Punch devices appear in the chain only after
their slider moves, and Undo after adding one.

## Pass 20 (2026-12-21): song templates + autosave safety
- Touch start screen gains "Start a song" forest-green template cards:
  Piano Ballad (72 BPM, C major), Worship (74 BPM, G major) and Beat
  (92 BPM, A minor, drums focused). Each creates a named project with
  Piano (smallest Upright Piano soundfont, synth fallback offline) +
  Room Reverb, Synth (Vaporisateur + reverb) and Drums (Playfield kit
  of openDrum pads on the drum-pad notes, no download), key set for the
  chord pads, and a 4-bar cycle on. One undo step; desktop unchanged.
  Touch start screen also drops New Live Room / Open Bundle clutter.
- Autosave on touch only: every 30 seconds, when the app is hidden or
  closed, and before closing/switching projects, a dirty song is saved
  to the existing project storage (a brand-new song is stored under its
  current name, no dialog mid-play). One write at a time so it never
  fights File > Save / Save As; failures keep changes intact and show
  in the header instead of repeating toasts. Plain header indicator:
  "Saving…" then "Saved HH:MM" (or "Save failed — use File > Save").
Test: on the start screen tap Worship - Piano/Synth/Drums appear, cycle
is on, header soon shows "Saved" with the time; play/record a few notes,
wait ~30s (or switch apps and back), check the time updates; close to
the Dashboard (no lose-changes prompt) and reopen it from Recent with
your notes intact. Try Piano Ballad and Beat (drum pads play the kit).

## Pass 21 (2026-12-21): Export to Logic + offline
- File menu gains "Export to Logic" (right under Import from Logic):
  "Stems for Logic (.zip of WAVs)" is one tap - every track rendered with
  its effects/sends for the whole song, one WAV per track in a zip, all
  starting at bar 1 (no desktop stem dialog). "MIDI for Logic (.mid, track
  per instrument)" writes one multi-track MIDI file: each instrument's
  notes (loops expanded, muted regions skipped, positions from bar 1) on
  its own named track, song tempo on the first track, so Logic splits it
  into separate tracks on import. Plain messages explain where to drop
  the files in Logic; empty songs say so instead of exporting nothing.
- MIDI encoder fixes underneath: multi-track files now declare format 1
  (was format 0, which Logic may merge), track-name/tempo meta events are
  actually written (they were silently dropped) and end-of-track is added.
  Covered by a round-trip test in NoteMidiExport.test.ts.
- Offline: a service worker (public/sw.js, cache tablet-daw-v21) caches
  the app shell. HTML is network-first so a new deploy is picked up
  straight away and only falls back to cache offline; hashed /assets/
  files are cache-first; other same-origin files are stale-while-
  revalidate. Cloud content (/cloud-*) and wclap plugin pages are never
  cached, and cached responses keep their COOP/COEP headers so the audio
  engine still gets cross-origin isolation offline. The Pages worker now
  sends Cache-Control: no-cache for /, /index.html and /sw.js. Note:
  instruments/samples/soundfonts still download from the cloud on first
  use, so a track using a never-loaded soundfont needs one online load.
- Bottom view bar: safe-area bottom padding, press feedback, and
  aria-pressed follows the active tab.
Test: open a song with notes on 2+ tracks, File > Export to Logic >
MIDI (save the .mid, check the message counts your tracks), then Stems
(zip downloads after rendering). Reload once online, then turn Wi-Fi off
and reload - the studio should still open and play a saved song. Back
online, reload again to confirm you are on the latest version.


## Pass 22 (2026-12-21, Luke feedback)
- Piano linger: lifting a finger no longer damps the note dead; it decays
  naturally for ~1.4s (glissando notes ~0.9s), retriggering the same pitch
  releases the old ring first. Sampler imports get release/decay floors
  (1.5s/2.5s) so imported pianos ring like a piano.
- Top bar cleaned: Library/Keyboard header buttons removed (bottom view
  bar owns them), record-state sentence hidden, dividers gone, smaller
  buttons/header. LCD/bar counter shrunk (17px digits). Autosave
  indicator tiny and faint.
- Browser/panels: panel headers are big touch targets with a visible ✕
  (tap header to close), Browser panel narrower. No more getting stuck.
Test: play piano notes one after another - each should linger/decay;
chords ring; top bar fits with room to spare; open Browser, tap its
header/✕ to close it.

- Hero Synth now includes Surge XT + OB-Xf WebCLAPs from the cloud
  catalogue (research: docs/hero-instruments.md in Tablet-daw repo);
  other plugins hidden on touch. Salamander Grand tiered pack and
  Virtuosity/Karoryfer drums are the next hero content steps.

## Pass 23 (2026-12-21): Salamander Grand hero piano
- Library "Start here" now leads with Salamander Grand Piano: Yamaha C5
  sampled by Alexander Holm (Salamander Grand Piano V3, CC BY 3.0, credited
  in the Library card, the loading dialog, dist/salamander/CREDITS.txt and
  here). Instant tier: 30 roots a minor third apart (A0-C8), 3 velocity
  layers (4/9/14 of 16) with crossfades between layers, hammer-noise and
  string-resonance samples on key release, full sustain and a 1.8s damper
  release so notes ring and linger. 136 Opus files, 18.3 MiB total.
- No audio is committed to the repo: CI (scripts/salamander-tier.mjs)
  downloads the pinned CC BY FLACs from sfzinstruments/SalamanderGrandPiano,
  transcodes to Opus (128k notes, decay capped 10-18s by pitch with a fade)
  and deploys them same-origin under /salamander/. The medium layer
  (5.9 MiB, middle-out) loads first and the whole keyboard plays at every
  velocity; soft/loud layers and releases stream in after, with an honest
  % progress dialog. Samples are stored on the tablet, so re-picking the
  piano and offline playing work after the first load.
- Known limits: 3 of 16 velocity layers (full tier is the next step),
  no pedal-noise or sympathetic-resonance-while-held behaviour, decay
  capped instead of the full 25s+ tails, templates still start on the
  Upright Piano until Luke approves the Salamander feel. Duplicate
  capital-T workflow (Tablet-build.yml) still present alongside
  tablet-build.yml.
Test: Library > Start here > Salamander Grand Piano (top). Watch the %
climb; once it says playable, play soft near the top of keys vs firm low
taps (tone should change, not just volume), chords with Sustain on, lift
fingers and listen for the ring + faint hammer/resonance on release,
play low A and high notes for decay length. Compare with Upright Piano.

Pass 24: piano sample rings naturally (immediate note-off, long release). Hero queue next: Surge/OB-Xf curated presets, Virtuosity/Karoryfer drums.

## Pass 26 (2026-12-21): Big Rusty Drums hero kit + synth curation
- Library "Start here" gains Big Rusty Drums by Karoryfer (CC0): close-mic
  kick, sidestick, snare, closed/pedal/open hats, three toms, crash, ride
  and ride bell on GM pad notes (36-53). Three velocity layers with
  round-robin hits (4 each for snare/closed hat), hats choke each other.
  84 Opus files, 2.1 MiB; kick/snare/hats stream first, kit grooves while
  toms/cymbals land. CI tier script scripts/drums-tier.mjs parses the
  pinned SFZ close-mic mappings, no audio in repo; samples stored on
  tablet for offline. Local audition: velocity peaks rise soft to loud
  on every piece, durations natural (hats 1s, crash/ride 6s).
- Hero order in Start here: Salamander Grand, Big Rusty Drums, Surge XT,
  OB-Xf, then built-in synths/upright. Surge/OB-Xf briefs point at
  starter categories (worship pads/keys, Oberheim pads) instead of Init.
Test: Library > Start here > Big Rusty Drums, pads at soft vs firm taps
(repeats should vary), open hat then closed hat (open should choke),
then Surge XT Sample and a Pads preset.

## Pass 27 (2026-12-21): synth preset shortcuts + Start here default
- Library on touch opens on ★ Start here (hero shortlist) instead of All.
- Plain preset category chips above the tags: Pads, Keys, Bass, Leads,
  Strings, Drums - one tap searches presets/instruments for that sound,
  Logic Library style. Clear search to return.
Test: open Library (Start here first), tap Pads, audition a pad preset.
- Passes 28-32 (2026-12-21, Luke approved): templates start on Salamander Grand +
  Big Rusty Drums when their manifests are reachable, falling back to Upright/
  openDrum offline; Salamander tier expanded to six velocity layers (2/5/8/11/
  14/16, middle layer first); bottom bar gains Takes (loop-take comping on/off,
  each cycle pass kept) and Tuner (inserts/opens the tuner on the selected
  track); view-bar polish for the extra buttons. Luke to test: Worship template
  hero piano/drums, soft-to-loud piano tone steps, Takes in a cycle, Tuner.
- Pass 33-34 (2026-12-21, Luke busy, keep going): one-bottom-panel drawer - Editor/
  Inspector/Keyboard/Pads/Mixer/Tracks are mutually exclusive in the bottom view
  bar, opening one closes the others (Logic iPad pattern). Chord pads gain Strum
  toggle: notes roll low-to-high 55ms apart, release cancels pending notes.
  Still roadmap: inspector region controls, auto track colours/icons, second
  grand (VCSL Steinway) + jazz kit (Virtuosity) tiers, in-plugin Surge/OB-Xf
  preset shortlists (needs tablet WCLAP GUI check).
- Passes 35-36 (2026-12-21, Luke busy): Inspector gains a Region section under
  Smart Controls - tap a region and it shows region/note count and average
  velocity, with Quantize (16ths), Key -/+, Softer/Louder and Humanise acting
  on every note in the selected region(s), one undo step each, buttons disabled
  with no region selected. Track headers gain an automatic colour stripe +
  glyph by instrument family (piano green, drums orange, bass purple, guitar
  amber, vocal pink, synth blue, others hashed) - Logic-style at-a-glance.
  VCSL Steinway B (sgossner/vcsl, CC0, whole-tone close samples vl2/3/4) and
  Virtuosity jazz kit (sfzinstruments/virtuosity_drums, CC0) tiers are next:
  they need tier scripts + workflow steps (parent browser) and local audition
  of the source SFZ layouts before shipping.
Test: select a piano region, open Inspector, Quantize/Key+/Softer; check track
colour stripes match instruments.
- Passes 40-42 (2026-12-21, Luke approved): Hero 808 synthesized tier
  (scripts/hero808-tier.mjs, clean-room DSP, CC0, no recordings): GM pad kit
  (20 pads, 3 velocity layers, noise round-robins, hat choke) + chromatic
  tuned 808 bass (notes 29-53, saturated long default, mono retrigger cut),
  both in Start here; manifest needs the workflow tier step before it is live
  (until then picking one reports plainly). Studio Channel Strip gains Body
  macro (Tone owns highs, Body lows) and Vocal/Piano/Drums/Bass/Worship Pad/
  808 Sub one-tap presets setting EQ/comp/saturation/echo/reverb. Piano-roll
  Tools gain Strum/Chop/Glue/Flam/Split notes at playhead/Mute notes with
  bigger buttons. Bottom bar gains a Tools palette: Select all regions,
  Split at playhead, Glue regions, Mute/Duplicate/Delete region, Add marker,
  Record guard (keeps takes). Scale overlay already existed upstream
  (Scale tab + follow-key), so no duplicate was built.
Test: Library Start here Hero 808 Kit/Bass (after workflow step), Inspector
presets on piano/pad, Editor Tools on a chord, bottom Tools split/glue/marker.
- Pass 43 (2026-12-21, Luke): Logic track colours - one distinct palette hue
  per track by track order on the header stripe/tint, full named palette in
  region/clip colour menus, Tools "Colour tracks" recolours every region to
  match its header. Markers refined: section names (Intro/Verse/Pre-Chorus/
  Chorus/Bridge/Outro) with section colours, marker strip auto-shows, Prev/
  Next marker jump (memory-location style). Software-instrument dialog and
  menus get forest/dark-grey Logic look with clear labelled rows on touch.
  Pro Tools consensus researched into logic-missing-features.md; top feasible
  shipped: Tools Region gain -/+ (clip gain: audio dB, notes velocity) and
  Fade in/out toggle on audio regions.
Test: headers each a different colour, Tools Colour tracks, Add marker x3 +
Prev/Next, select audio region Region gain+/Fade, open Library + a menu.
- Pass 44 (2026-12-21 overnight, Luke authorised): Ghost notes in piano roll
  (other tracks dimmed/track-coloured behind active region, edit-active-only,
  Ghosts On/Off in Editor Tools, scale overlay already upstream). Capture
  surfaced plainly: Tools "Capture what I just played" commits upstream
  retrospective MIDI capture as a region (no Record press needed). Comp:
  Tools "Next take (comp)" cycles the unmuted Take among overlapping takes,
  others muted not deleted. Automation shapes: value lane gains Shape bar
  (Swell/Triangle/Saw/Square/Ramp up/down) writing one bar at the playhead.
Test: edit piano with bass/pads present (ghosts visible, toggle), play keys
without recording then Tools Capture, record cycle takes then Next take,
open automation lane and tap Swell.
- Pass 45 (2026-12-21 overnight, Luke authorised): Tools gains touch marquee,
  track grouping and a fuller take/playlist picker, all in TabletViewBar.
  Marquee select arms a one-shot overlay: drag a box over the timeline and
  regions inside select live (rows from the track elements, time from the
  timeline range); a tap cancels and restores the old selection. Note marquee
  already exists in the piano roll, so this covers regions. Group tracks /
  Ungroup use the real group-bus engine; Group mute/solo/vol -/+ act on every
  member track of the selected track's group (headers show the state, volume
  moves relative so balance is kept, one undo step each). Take picker:
  Prev/Next take (comp) in take-number order on the anchor take's own track
  with "take X of N" feedback, Mark best take (star moves, never duplicates),
  Hear all takes layered, Delete other takes (keeps the heard/starred take,
  undo restores). Playlist: Prev/Next region steps through the selected
  region's track (or selected tracks), selecting each and moving the playhead
  there, with "region X of N" feedback and end-of-list notes.
Test: Tools Marquee select, drag a box across two tracks (both regions
select, tap cancels); select piano+bass headers, Group tracks, then Group
mute/vol +; record cycle takes, Prev/Next take, Mark best, Hear all, Delete
other takes; tap a region then Next region repeatedly to the end.
- Pass 46 (2026-12-22, Luke feedback): piano feel good, velocity was
  non-existent - keyboard velocity now much wider (top of key ~pp, bottom
  ~ff, flat finger/pressure adds, live Velocity readout; drum pads same
  curve). Panel adapts per patch: drums = pads only, piano = keys only,
  other instruments = keys + chord pads. Studio Channel Strip moved to top
  of Inspector (title + presets first) plus Strip button in bottom bar.
  Tools is now a Logic-style dropdown list beside the transport with
  symbols (Select/Marquee/Split/Glue/Mute/Duplicate/Delete, More tools for
  the rest), not a bottom row. Tuner slides up/down as a floating strip
  over tracks, not in Inspector. Device panel sections labelled MIDI /
  Software Instrument / Audio Effects.
Test: piano top vs bottom of key velocity readout + tone, drums track pads
only, piano track keys only, Strip button, Tools list, Tuner up/down.
- Pass 47: Library simpler/cleaner, no Hero in names/titles (808 Kit/Bass,
  Piano/Synth/Bass/Drums), short briefs, Click/Count-in smaller, LCD bigger.
- Pass 48: Keyboard window keys only, Pads window pads only (separate),
  pad pointer-capture/double-trigger guards, Pitch (spring) + Mod wheels.
- Pass 49 (2026-12-22, Luke feedback): Strip button removed (Inspector is
  the strip, Mixer exists); Tools button moved to top centre over the
  ruler/playhead area, list drops below it, not in bottom bar. Studio
  Channel Strip fixed: SmartControls fell back to nothing when no editing
  track was set (silent no-op) - now falls back to selected/first track,
  sets it editing, and notifies what was applied where. Mixer strips get
  Logic-style EQ visual at top of each strip, tap opens graphic EQ.
  Inspector gains Plugins row (Open <instrument/effect> graphic per
  plugin) and a drag grip to resize it (persisted). Ruler taller (3.8rem)
  for dragging playhead, playhead gets Logic arrow head, grid/ruler lines
  sage instead of near-black, track-header side visually distinct from
  grid side. Library card cleaner (panel, facts hidden, big actions).
Test: Inspector preset tap (notice + sliders move), Mixer EQ tap,
Tools at top, drag ruler by arrow, drag Inspector grip, Open plugin.

- Pass 50 (2026-12-22, Luke feedback): EQ mixer visual clean line only
  (no dots), bigger, tap opens graphic EQ (bigger graph); velocity wider
  (depth^3.2) + Velocity 100 toggle; Tools tiny borderless above ruler;
  mixer strips wider (150px), grid rows fixed for EQ row (duplicate/compact
  volume knob gone), audio effects + sends bigger; keyboard big full-width
  keys with Pitch/Mod wheels left (+/- steppers, drag scroll), Oct -/+
  smaller; Pads = 4x4 MPC solid drum pads only (16 pads, no chords);
  Inspector top drag resize robust, MIDI section removed on touch,
  Instrument collapsed behind Open instrument plugin, Add plugin naming;
  Studio Channel Strip applies inside one edit transaction with plain
  failure notice; Library labels de-duplicated/cleaner.
Test: velocity top/bottom + Velocity 100, Pads 4x4, Keyboard full width,
wheels +/-, Mixer EQ line tap, Tools tiny, Inspector drag + strip preset,
Open instrument plugin, Library labels once.

- Pass 51 (2026-12-22): Loop button beside Click toggles cycle; editor
  Tools gained lane buttons (velocity real, others were info notices).
- Pass 52 (2026-12-22, Luke deferred list): real editor lanes. Labelled
  Velocity / Sustain / Modulation / Volume selector above the lane, big
  touch targets, lane taller. Velocity: per-note bars, now drag a bar
  directly to edit that note (no pre-select tap). Volume: drag-drawn
  automation region on the track volume. Modulation: drag-drawn
  automation of a labelled Modulation effect depth (Tidal tremolo/
  autopan, created silent on first draw) - the engine has no CC events
  in note regions, so this is not CC1 to the instrument. Sustain:
  pedal on/off spans stored as automation on a labelled Sustain pedal
  macro; drawing a span holds notes ending inside it until pedal-up by
  extending note lengths (baked, like recording with pedal; Undo
  restores; clearing a span does not shorten notes). One undo step per
  drag. Cycle: Loop button label now follows external toggles; cycle
  strip end handles are wide touch grips checked before the body, so
  edge drags resize bigger/smaller (min 16th), body drag moves, double-
  tap toggles - Logic-style.
Test: Editor lane buttons switch; drag a velocity bar; draw Volume dip
(playback dips); draw Modulation hump (tremolo grows); draw Sustain span
over short notes (they ring to pedal-up, Undo restores); drag cycle
yellow end grips wider/narrower, drag middle to move, Loop On/Off.

- Pass 53 (2026-12-22, Luke feedback): white/grey grid lines visible;
  stronger per-track colours; editor Zoom -/+ and Lane resize, lane
  taller; mixer EQ bigger and tap opens Inspector; channel strip as
  compact dropdown menu; Inspector resize is thin top edge only;
  drum pads 12 bigger; tuner full width; Library double titles removed,
  tap selects only and Add loads (Sample auditions); plugin row
  scrolls sideways on touch.

## Pass 54-57
Floating VST windows (drag, preset browser+search, Tone/Space/Pedal/Velocity), Sends/Buses tool, arrangement Swap section, smart tempo/key prompt on Logic import (set or keep), Logic import/export regression-tested. Logic iPad research in Tablet-daw docs.

- Pass 59 (2026-12-22): Fretboard play surface (bottom bar Fretboard: tap
  frets, song-key dots, root rings, Strum open strings, Oct shifts neck);
  sound browser feel search (Warm/Bright/Worship/Soft/Punchy/Dark/Airy/
  Church/Cinematic/Lo-fi chips + synonym search, ranked by feel);
  Tools Chop to pads x8/x12 (slices selected audio region, pads play each
  slice, Slices toggle in play panel returns pads to drums) and Beat
  breaker stutter (first 16th repeats across the bar, audio + notes,
  shaped, one Undo); ? help overlays (bottom bar, play panel, Tools) with
  plain tips; aesthetic polish: shared radius/shadow/spacing language,
  calmer typography, panel/press transitions respecting reduced motion.
Test: Fretboard tap frets + Strum; Library tap Worship/Warm chips and type
"soft piano"; select audio region Tools Chop to pads x8 then tap pads,
Slices off; select region Beat breaker then Undo; tap ? top/bottom.

## Pass 60 standout upgrades (2026-12-22)
- Capture "Keep that" always visible in bottom bar, lights up ● when
  something playable was captured; tap keeps it as a region.
- Tools: Resample - bounce what I hear (selected regions, else cycle
  range to new audio track); Duplicate & vary (copy after original,
  deterministic timing/velocity variation, ending lifted an octave).
- Inspector: Morph slider Intimate<->Big (tone/body/space/echo/punch/
  warmth/air blend); momentary performance FX hold buttons (Echo Throw,
  Reverb Wash, Punch Hit, Bright Lift) restore exact prior value on release.
- Starting-point cards: Piano Ballad, Worship, Beat, 808 Beat,
  Capture Jam, Worship Pad - one tap song-shaped beginnings.
Tests: TabletBehaviour 22/22 (capture, vary deterministic/bounded,
morph clamp/blend, perf restore, resample priority, cards); tsc clean
in touched files. Touch feel is Luke's verdict.

## Pass 61 review-make-better (2026-12-22)
Deep-test fixes, each compared to Logic for iPad:
- View-bar highlights now derive from real state (Tuner/Takes/Keep that
  included) and self-heal every second; Tuner label/highlight can no
  longer go stale.
- Tools list closes when a tool is chosen (Logic menu behaviour) and on
  outside tap; More tools and repeatable steppers (gain/vol/prev/next)
  stay open. More tools previously closed the whole list.
- Inspector grip was a zero-width strip: now a full-height labelled
  "↕ Inspector" rail, drag to resize, double-tap tall/default.
- Morph, macro sliders and EQ drags are ONE undo step each (was one per
  slider tick per macro); strip presets and Reset are one step too;
  momentary FX no longer leave undo steps. EQ fine buttons now edit
  inside a transaction.
- Chop to pads is now real sampler slices (Logic Quick Sampler style):
  a new Slices track with one zone per pad. Original region untouched,
  transport never hijacked, other tracks never sound. Pad routing now
  uses track labels (it matched the MIDI device name before, so drum
  preference never worked).
- NEW Make playable sampler: selected audio region -> Sampler track
  pitched across the keyboard, middle C = original pitch.
- Beat breaker: first bar only (rest preserved, stated in the notice),
  stutter copies no longer inherit region fades, notes crossing the bar
  end keep their tail.
Tests: TabletBehaviour 29/29; lib-box editing 88/88; sampler zones/
import 97/97; tsc clean in touched files (62 pre-existing errors from
unbuilt wasm/scripting dist types elsewhere). DawProject round-trip
tests fail in this VM only on missing xmllint; exporter tests pass and
Logic import/export code is untouched.
Luke test tonight: Tuner on/off highlight; Tools pick a tool (list
closes) vs Region gain + repeatedly (stays); drag Inspector rail +
double-tap it; Morph drag then one Undo; select audio region Chop to
pads x8, play pads while song plays (transport/other tracks untouched),
Slices off = drums; Make playable sampler, play keys around middle C;
Beat breaker on a 2-bar region (bar 2 intact), Undo.

## Pass 62 Tier 2 standout upgrades (2026-12-22)
- Step sequencer (Tools): 8 drum rows x 16 steps, Tap/Velocity/Chance/
  Ratchet p-locks, Swing, pattern saved on tablet; Write steps creates a
  one-bar ordinary MIDI region on the drum track at the playhead bar
  (Logic export-safe), one Undo.
- Undo history (Tools): named steps recorded from Tools taps, tap a step
  to jump back/forward through real undo/redo; Back to start undoes all
  listed. Header Undo for unlisted edits is not tracked in the list.
- Preview browser favourites: Library star button per instrument,
  favourites + recent rank on top (saved on tablet), Sample previews in
  context, tap selects, Add loads and records recent.
- Custom big buttons: pinned strip above the view bar (default Playing
  Along), Writing/Playing Along/Recording layouts or pin up to 6.
- Follow-action-lite: Tools > Follow sections loops marked sections
  N times then advances/repeats/stops (Follow setting cycles it),
  countdown notice, hands-free playing along.
- Track presets: Save track preset stores selected track name + level/pan
  on the tablet; Track presets applies to selected track, one Undo.
  Instrument itself is not cloned - load it from Library in a new song.
- One-sample pad: Tools, selected audio -> sampler with frozen middle
  grain looped (loopMode on), playable polyphonically across keyboard,
  middle C original pitch; original region untouched, one Undo.
Tests: TabletBehaviour 37/37 (step notes/p-locks/swing, history jump,
favourites ranking, big-button pin cap, follow decisions, preset clamp,
one-sample grain); tsc clean in touched files. Touch feel is Luke's verdict.
Luke test tonight: Tools > Step sequencer tap a groove + ratchet a hat,
Write steps, play; star a Library sound, reopen Library (on top);
Big buttons layout swap; Follow with Verse/Chorus markers x2;
Save/recall a track preset; One-sample pad from a piano chord, play keys;
Undo history jump back two steps.

## Pass 63 review-make-better (2026-12-22)
- Track presets are now real whole-sound rack presets (instrument +
  effects + level/pan via PresetService.saveAsRackPreset), recalled as a
  new track from Tools > Track presets or Library, any song. Local
  level/pan presets remain as fallback for tracks without an instrument.
- Follow uses the engine's native marker repeats (sample-accurate)
  instead of a UI loop watcher; stop-at-end still watches position.
  Follow off resets sections to play once.
- Library favourites/recent keyed by stable entry key, not name.

## Pass 64 Tier 2 audit (2026-12-22)
- Undo history is session-only now: persisted named steps could undo
  edits in a different song. Pointer clamped; failed step writes no
  longer record a history step.
- Follow stop watcher now watches the last section end (native marker
  repeats advance sections, so the old loop-wrap check never fired);
  changing Follow setting while running reapplies it immediately.
- Big-button strip buttons share width equally with rounded corners;
  step grid scrolls sideways instead of overflowing on narrower views.

## Pass 65 preview / lazy chop / section chords / sketch / audio capture (2026-12-22)
- Library Sample preview now plays in the song key at the song tempo, aligned
  to the next beat while the transport plays (drums stay GM, 808 bass in key).
- Tools > Lazy chop: play an audio region, tap Chop point in time, Make slices
  puts tap-ordered slices on the pads; original untouched, one Undo.
- Chords surface (bottom bar): chord pads follow section markers, label shows
  current -> next section and suggested progression, suggested pads highlighted.
- Sketch surface (bottom bar): one finger, always in key; across changes note,
  up is louder. Ordinary MIDI notes, so Capture/Record/Logic export work.
- Tools > Audio capture (opt-in): mic only starts after Start listening, max
  8 bars, Keep imports to a new audio track at nearest bar, Discard stops mic
  and keeps nothing. No always-listening buffer.
Tests: TabletBehaviour 42/42; tsc clean in touched files. Touch/mic feel is
Luke's verdict.

## Pass 66 pass-65 audit (2026-12-22)
- Audio capture privacy: mic/recorder now stop on ANY close (Done,
  outside tap, opening another card, Discard); double-Start guarded;
  capture auto-stopped at 8 bars stays keepable instead of discarding.
- Lazy chop: Make slices with no chop points explains instead of
  silently making a playable sampler.
- Sketch: second finger can no longer steal/stop the first finger's note.
- Library Sample: new preview cancels the previous phrase's timers so
  previews never overlap.

## Pass 67 pass-65/66 deep audit (2026-12-22 night)
- Pass 66 verified live first: Actions success a46d72c, live bundle has the
  pass-66 lazy-chop explanation, COOP same-origin / COEP require-corp intact.
- Audio capture privacy race fixed: closing the card while the mic
  permission prompt is pending can no longer turn the mic on afterwards;
  Discard during Keep-import cancels the import; recorder errors stop the
  mic with a plain message.
- Library Sample preview: cancelling a preview now releases notes already
  sounding (timer-cancel alone stranded them), and closing Library stops it.
- Sketch: switching surface while a note is held releases it (was stuck).
- Chords: pointer-cancel releases the chord; section label/highlight only
  re-render when the section or key actually changes (was every position
  tick during playback).
- Lazy chop: card stays open with your points kept if slices cannot be made,
  instead of closing and losing the taps.
Tests: TabletBehaviour 43/43; tsc clean in touched files (62 pre-existing
errors elsewhere from unbuilt dist types). Touch/mic feel is Luke's verdict.
Status: pass 67 is LOCAL ONLY as of 2026-12-22 night - background push was
policy-denied (not Luke). Push from main session with github push-files,
paths /tmp/pass67-paths.txt, then verify Actions + live marker
"Your points are kept" / "Recording hit a problem".

## Pass 68 look + first 10 seconds (2026-12-22 night)
- Cold open: starting-point cards come FIRST (New Project / Import from
  Logic below as secondary), heading "Start playing", tagline "Pick a
  starting point - play in seconds".
- Cards: distinct accent hue each, featured Piano Ballad/Worship larger,
  clear "▶ Play the keys/pads" pill, press/focus states, reduced-motion.
- One tap lands playable: template opens Keyboard (piano) or Pads (drums)
  immediately, samples stream in behind; 4-bar cycle on, Capture
  listening, autosave. Notice says play now / Keep that.
Tests: TabletBehaviour 44/44; tsc clean in touched files.

## Pass 69 Forest Studio + Warm Analog, subtler (2026-12-22 night)
- Luke direction: mix Forest Studio + Warm Analog, both toned down,
  tape idea loved - subtle tape machine touches.
- Greens desaturated (accent/menu/cards), warm cream + amber added:
  cream play pills, amber header pinstripe (tape edge), warm amber LCD
  digits with softer glow, cream meta text.
- Start screen: two faint tape-reel rings either side of the title.

## Pass 70 deep audit fixes (2026-12-22 night)
- Sketch/Fretboard notes no longer killed by autoArm re-render: play
  surface only re-renders on actual mode change; fret pitch refcount;
  pitch-wheel stepper spring timer cleared by dragging.
- Library Sample now arms the auditioned instrument on tablet too
  (was previewing through previously armed track / silence), and
  restores prior arming on close.
- Undo history: clears on song/profile switch, overlay openers no
  longer record fake steps.
- Audio capture: double-Keep single-flight, recorder construction
  failure stops mic.
- Template play surface highlight syncs with stored mode.
Tests: TabletBehaviour 44/44; tsc clean in touched files.

## Pass 71 audit queue (2026-12-22 night)
- Plugin window sliders start from the macro's real value (no jump) and
  dispatch change on release: one sealed undo step per drag, macro
  active-state clears. Macro/Morph/EQ drags seal undo at gesture start too.
- Performance FX restore is exact: device fields snapshotted and restored
  on the same track even if selection moved; undo sealed at both ends so
  a hold never merges into the next edit; teardown restores; a device
  created by the hold is switched back off.
- Tone/Air no longer fight: Air owns its own "Air EQ" box, Tone/Body and
  the graphic EQ share the main EQ. Strip presets applying both now keep both.
- Sampler creation single-flight: double-tap while audio loads makes one
  track, not two.
- Follow restores each marker's ORIGINAL plays on off/stop (was blanket 1,
  and one stop path restored nothing) - user section repeats survive.
- Plugin preset chips actually apply: macro snapshot per preset, one undo
  step, plain notice (was dispatching an event nobody listened to).
Tests: TabletBehaviour 46/46; tsc clean in touched files (62 pre-existing
errors elsewhere from unbuilt dist types). Touch feel is Luke's verdict.

Pass 72: clearer start cards, Capture once only (bottom bar), Steps/Morph in bottom bar, Piano wood control, stronger visible tape reels/analog look.

Pass 73: editor/inspector simpler, mixer icons + calmer outputs, bigger keyboard/pads, ? to File>Help, Takes removed bottom, tuner full, chord All/Major/Minor filter, Sketch explained, instrument picture + Mic Close/Room/Overhead, clearer look.

Pass 74: clean-room VST windows - piano keys visual, drum kit visual, bass synth knobs visual, plain hints.

Pass 75: VST research patterns, A/B compare in plugin window.

## Pass 76 — major surface redesign (2026-12-22 late)
Luke: adding stuff is not redesign; too hard to use/get to. Bottom bar collapsed
from 14 competing buttons + big strip to 7 primary destinations: Song, Play,
Edit, Mix, Sound, Library, Keep that. Play modes (Keyboard/Pads/Fretboard/
Chords/Sketch/Steps) live in one contextual row under Play; Inspector/Morph/
Tuner under Sound. Big-button strip is opt-in only (hidden until pinned).
Primary buttons bigger (4.3rem). Integration test: exactly 7 primaries, every
secondary in exactly one row, Play/Sound highlights derive from real state.
Tests 50/50, tsc clean in touched files. Touch feel = Luke verdict.

Pass 77: Song renamed Tracks; pitch/mod wheels audible via channel macros (pitch=tone/air sweep, mod=echo/space; true engine pitch-bend still missing), +/- snap fully up/down; sound-desk skin (knob-style slider thumbs, engraved buttons, panel gradients).

Pass 78: true pitch bend - CaptureMidi tracks wheel, note-on carries cent
(+/-200) through processor to Rust sequencer Event::NoteStart; held notes
bend live via sampler/Neon tune override (not saved, centre restores).
Reference skin closer: near-black neutral panels, saturated green active,
purple play sub-bar; icons on 7 destinations (Tracks/Play/Edit/Mix/Sound/
Library/Keep that). Tests TabletBehaviour 51/51, CaptureMidi 8/8.

Pass 79 (2026-12-23 overnight, feature freeze - Tracks + Play audit vs dark-pro
reference): Tracks and Play no longer highlight together; Steps/Morph/Tuner
light their Play/Sound primaries; Play/Sound taps recover after the surface was
closed from its own row (was a dead tap that only hid the row) and report
aria-expanded; a stale saved play mode falls back to Keyboard instead of a
dead Play button; primary order is now Tracks/Play/Edit/Mix/Sound/Library/
Keep that as designed (Keep that was mid-bar); Tracks also slides the Tuner
away. Clean glyph icons replace emoji (Mix/Keyboard/Pads/Fretboard/Chords/
Sketch/Inspector/Morph); purple is Play-only (primary + mode row), Sound row
is neutral dark with green active, Keep that lights amber; header/buttons/
panels/view-bar chrome neutralised from green to near-black (coloured regions
and green active states kept). Tests: TabletBehaviour 51/51 + TrackColours
2/2; tsc clean in touched files (62 pre-existing elsewhere); view-bar sass
compiles. Luke test: Play (purple, Tracks unlights), close Keyboard from its
row, tap Play again (reopens); Sound likewise; Keep that at far right.

Pass 81 (2026-12-23, feature freeze - Mix + Sound audit vs dark-pro
reference): Mix - orphan send menu no longer crashes (Remove Send with no
target), new send index never duplicates after a removal, strip symbol row
keeps grid alignment on fine pointers and follows renames, EQ visual says
tap to add / EQ off / tap to edit and redraws on enable toggle, peak label
actually resets, mastering panel rapid-toggle race and missing-output
overlap fixed, mixer swipes sideways on touch, device cells show a plain
name when unlabelled with a real LED tap target and readable label, Add
device is keyboard/aria reachable, output selector is touch-sized,
Inspector insert-device slots are 44px and labelled.
Sound - plugin window Close button works (drag capture no longer steals
the tap), open-instrument event opens instead of toggling shut, window
closes on track/profile change and on panel teardown instead of going
stale/orphaned, drag keeps the header on screen, preset/mic choices show
active, Space/Pedal sliders stay in sync, stored Velocity 0 stays 0;
SmartControls reads no longer adopt a track (only real edits do, never the
output as fallback), Open <effect> plugin no longer opens the instrument
window, plugin buttons follow renames, EQ graph stops timer redraws when
unchanged, Wide/Narrow on a shelf explains instead of silently enabling
EQ, Reset also resets Morph/wood, pitch/mod wheels snapshot and restore
Tone/Air/Echo/Space instead of wiping strip settings, Volume macro covers
-96..+6 so it never jumps. Tests: MixSoundBehaviour 9/9 + TabletBehaviour
56/56; tsc clean in touched files (62 pre-existing elsewhere); mixer sass
compiles. Luke test: Mix swipe sideways, tap LED on a device cell, EQ
off/add labels, remove a send whose bus was deleted; Sound open plugin
window, Close it, reopen, switch track (window closes), Open EQ plugin
(no instrument window), pitch bend then release (Tone/Air back as set).

Pass 81 (2026-12-23, feature freeze, Edit/Library + Mix/Sound audit):
Edit long-press delete no longer fires mid-drag/pinch; note create clamped;
Typing Keys releases on blur/teardown; silent no-ops explain. Library Add
with nothing selected stays open, double-Add guarded, Sample waits for load
and stops on Add/close, opens clean on Start here. Mix/Sound audit fixes +
MixSoundBehaviour tests. Tests: targeted 90/90, full suite 665 passed
(3 files fail loading unbuilt studio-scripting, pre-existing).

Pass 82 (2026-12-23, Luke approved ranked usability/look list): one-thumb
transport pill (Record/Play primary green/Stop recedes, Capture Keep that
always bottom-right and widest with Play), track headers icon+colour+name+
M/S/arm only on touch (volume/pan/meter live in Mix; fixed colour-stripe CSS
that was nested under the wrong selector and never applied), regions
saturated (44% fill, solid label strip, 13px name on touch), play surface
purple filling bottom half (50dvh keys, purple pads), desk knobs 3rem with
shadow, one primary action per destination, glyph icons everywhere (emoji
instrument icons replaced in headers/mixer/plugin window), empty states teach
("tap Play, then play the keys. Keep that saves it."). Tests:
TabletBehaviour 57/57 + MixSound 9/9 + TrackColours 2/2; tsc clean in
touched files (pre-existing unbuilt-module errors elsewhere); sass blocks
compile. Touch feel/look closeness = Luke verdict.

Pass 83 designer look (2026-12-23): Forest Studio + Warm Analog toned down
everywhere, not just start screen - desaturated forest chrome, warm cream
text, soft amber tape thread (2px) on header/view-bar/dialogs/play surface,
walnut edges, warm LCD, start cards toned with amber top thread, tape reels
turn slowly (24s, reduced-motion off). Purple play surface and saturated
regions from Luke's reference kept. DesignTokens tested (saturation capped).

Pass 84 major usability (2026-12-23, Luke: loving look/icons/mixer, not yet usable):
grid channels stretch Compact/Normal/Tall/Extra tall + Taller/Shorter persisted,
visible drag grip, white grid/ruler lines, instrument name big on track side,
Gain/Pan labels under track+mixer knobs; Inspector top grip pull up/down
reveals/scrolls more (side mover gone); Studio Channel Strip smaller, presets
sideways swipe row; mixer EQ opens floating EQ plugin window not Inspector;
mixer strips shorter/bottom reachable; VST windows redesigned clean-room
(piano lid/keys, drum kit diagram, bass knobs, preset row, big controls);
Play shows purple options only, never auto-opens last surface; Tuner small
centred card big note/cents; Library typing keyboard only on search tap.
Pitch/mod root cause: held-note tune override silently missed bound params in
Rust, CC1 dropped in CaptureMidi. Engine override now routes to bound params
(NaN clears), CaptureMidi applies live bend +/-200c + per-instrument mod
(filter/vibrato/LFO), no double-bend, centre/disarm/close clears.

Pass 85 (2026-12-23, usability/import audit, feature freeze): Mac .lukedaw
import no longer doubles a track that has both stem and MIDI - stem plays,
MIDI companion track is muted and named "<Track> (MIDI)" for editing (unmute
to hear tablet piano instead); duplicate track names disambiguated; stem
extension preserved; extra stems/MIDI picked alongside a zip are imported
too; piano catalogue lookup skipped when no MIDI; manifest tempo/volume/pan
sanitised against NaN/out-of-range. Bottom-bar dead taps with no song open
(Tracks/Edit/Mix/Library/play surfaces) now explain instead of silence.
Tests: TabletBehaviour 58/58 + PlayTunerLibraryVst 12/12; tsc clean in
touched files. Luke test: import Sample_Session_v2 zip, Piano stem audible,
"Piano (MIDI)" muted/editable, no doubling.
Pass 86: lukedaw markers + track startBar honoured (vocal at bar 5, Intro/Chorus),
zip lookup normalised (case/backslash/__MACOSX), volume null defaults unity,
tempo-0 message fixed, imported count is actual. Note: pass 84 live verified,
lukedaw import was NOT in live bundle - connector pushes may not trigger
Actions; workflow must be run and bundle marker "lukedaw" verified.

Pass 87 (2026-12-23, Luke out, feature freeze audit): .lukedaw markers accept
Gemini's `name` as well as `label` (sample v2 markers were silently dropped),
marker/track hex colours now apply as region/marker hue, extra packages in one
pick warn instead of silently ignoring, matched import entries consumed once.
Morph highlight is real (was lit whenever Sound open), Tracks unlights under
Tuner, plugin window Pedal duplicate-of-Space removed (Tone/Space/Velocity),
Slices button starts in its real stored state, filtered chord pads no longer
play while dimmed, mixer header tap no longer deselects the editing track,
Record guard is a real on/off toggle, NoteEditor Strum/Chop/Glue/Flam/Split/
Mute explain preconditions and Mute becomes Unmute. Tests 98/98 targeted,
tsc clean in touched files. Touch feel = Luke verdict.
Pass 88 import headline fix: stem sample.name kept its extension ("Piano.wav")
so startBar/gain/pan/mute/solo/colour matching never succeeded - track named
stripped, compared stripped. Cancelling new-project no longer imports into
the current song; project gets manifest name; invalid first zip falls through
to the next; missing stem/MIDI files are named in a warning; plan dedupe
reserves "(MIDI)" companion names against collisions.

Pass 89 (2026-12-23, Luke out, feature freeze): .lukedaw import identity map -
gain/pan/mute/solo/colour applied to the exact units created (label-matching
loop deleted), MIDI companion reordered directly under its stem in manifest
order (existing indices reused, output untouched), MIDI companion regions
shifted to manifest startBar like stems. Header colour stays palette-by-order
(no unit hue field; manifest colour is on regions). Tests TabletBehaviour
58/58 (lukedawOrder adjacency), tsc clean in touched files.
Pass 90 Tools simplification: collapsed Tools showed 19 items (nth-child 20),
now 7 (Select all/Marquee/Split/Glue/Mute/Duplicate/Delete) + More tools with
Create/Song/Tracks/Sections/Takes headings; duplicates removed (Step
sequencer=Play>Steps, Help=File, Sends/Buses=Mix). Sass compiles, targeted
tests 83/83. Live 87-88 verified before this bundle (Unmute notes + Missing
from package in bundle, COOP/COEP/CORP intact); 89-90 need workflow run +
marker "Piano (MIDI)" adjacency is code-only, check bundle for "tools-heading".

Pass 91 (2026-12-25, Prosody Ecosystem Unification & Tablet Pro Polish):
Full Prosody Touch branding, Botanical Forest Slate (#101513) + Oiled Walnut
(#5D4631) + Champagne Amber (#CFAC77) + Warm Cream (#EBE5D5) parity with
Prosody Studio, Prosody Stage, and Prosody Remote across index.html preloader,
manifest.webmanifest, custom Prosody Touch icon (favicon.svg + 512px logo.png),
Dashboard, Header, main.sass, and TabletViewBar.sass. Added Metronome/Click
toggle right beside the transport LCD on touch devices (matching Logic Pro for
iPad & Prosody Studio) and auto-populated Intro/Verse/Chorus/Bridge arrangement
markers on every starting template. Added true two-way Mac <-> Tablet .lukedaw
round-trip via LogicExport.exportLukedaw + TabletBehaviour.buildLukedawManifest
("Send to Prosody Studio (.lukedaw)" in Prosody menu) and MIDI-only .lukedaw
re-import support (no false missing-stem warning, unmuted on open).
