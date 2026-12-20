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
