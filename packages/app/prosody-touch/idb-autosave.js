// Prosody Touch v4.4 — Offline IndexedDB Session Auto-Save & Instant Resume
// Persists full mix state, 7-Band EQ, Aux Buses, Markers, A/B/C Snapshots & Audio Buffers locally
// so closing Chrome/PWA on Galaxy Tab S12 Ultra mid-mix never loses work!

const DB_NAME = "prosody_touch_autosave_v1";
const STORE_NAME = "sessions";
const LAST_KEY = "last_session";

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB open failed"));
  });
}

export async function saveSessionToIdb(engine, mixState, mixSnapshots) {
  if (!engine || !engine.tracks || !engine.tracks.length) return false;
  try {
    const db = await openDb();
    const serializedTracks = engine.tracks.map((tr) => {
      const buf = tr.buffer;
      const channels = [];
      if (buf) {
        for (let c = 0; c < Math.min(2, buf.numberOfChannels); c++) {
          channels.push(new Float32Array(buf.getChannelData(c)));
        }
      }
      return {
        id: tr.id,
        name: tr.name,
        color: tr.color,
        startBar: tr.startBar || 1,
        stackName: tr.stackName || "",
        groupId: tr.groupId || 0,
        sampleRate: buf ? buf.sampleRate : 48000,
        channels
      };
    });

    const record = {
      version: 1,
      savedAt: Date.now(),
      projectName: engine.projectName || "Prosody Session",
      bpm: engine.bpm || 120,
      markers: Array.isArray(engine.markers) ? engine.markers.map((m) => ({ ...m })) : [],
      mixState,
      mixSnapshots: mixSnapshots ? { A: mixSnapshots.A || null, B: mixSnapshots.B || null, C: mixSnapshots.C || null } : null,
      tracks: serializedTracks
    };

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record, LAST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function loadSessionSummaryFromIdb() {
  try {
    const db = await openDb();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(LAST_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!rec || !Array.isArray(rec.tracks) || !rec.tracks.length) return null;
    return {
      projectName: rec.projectName || "Saved Session",
      trackCount: rec.tracks.length,
      bpm: rec.bpm || 120,
      savedAt: rec.savedAt || Date.now()
    };
  } catch {
    return null;
  }
}

export async function loadFullSessionFromIdb() {
  try {
    const db = await openDb();
    const rec = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(LAST_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rec && Array.isArray(rec.tracks) && rec.tracks.length ? rec : null;
  } catch {
    return null;
  }
}

export async function clearSavedSessionFromIdb() {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(LAST_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {}
}
