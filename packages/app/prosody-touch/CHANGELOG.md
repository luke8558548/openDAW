# Prosody Touch changelog

## v4.4 — 2026-12-27 (Muse, while Antigravity credits refresh)
- Idle meters no longer fake a reading: LCD and MASTER OUT start at
  `-inf LUFS` / `PEAK -inf dBTP` until playback measures something real.
- Removed the hardcoded Mac LAN address (`192.168.1.76`). The Mac Wi-Fi
  field starts empty with a placeholder; Pull/Push explain to enter the
  Mac IP Prosody Studio shows. A previously saved address still loads
  from localStorage. The 12-second status probe no longer fires (and
  fails as mixed content from the HTTPS origin) until an address is saved.
- Version labels agree: app header, `.lukedaw` export metadata and the
  service-worker cache all say v4.4 (were v3 / v4.3).
- Viewport no longer disables pinch zoom (`user-scalable=no` removed).
