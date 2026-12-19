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
