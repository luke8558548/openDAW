import {Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {MarkerBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {OpenSoundfontAPI} from "@/opendaw-api"
import {AudioUnitBoxAdapter, InstrumentFactories} from "@opendaw/studio-adapters"
import {AudioContentFactory, ExternalLib} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {TimelineDragAndDrop} from "@/ui/timeline/tracks/audio-unit/TimelineDragAndDrop"
import {MidiImport} from "@/ui/timeline/MidiImport"
import {TabletBehaviour} from "@/ui/TabletBehaviour"
import {Harmony, PPQN} from "@opendaw/lib-dsp"
import {TrackColours} from "@/ui/timeline/TrackColours"

export namespace LogicImport {
    const AudioExtensions = [".wav", ".aif", ".aiff", ".mp3", ".m4a", ".flac", ".ogg"]
    const MidiExtensions = [".mid", ".midi"]
    export const run = async (service: StudioService): Promise<void> => {
        RuntimeNotifier.notify({
            message: "In Logic: File > Export > All Tracks as Audio Files for stems, and File > Export > Selection as MIDI File for MIDI. Pick them here; each becomes its own track.",
            icon: "Info"
        })
        const input = document.createElement("input")
        input.type = "file"
        input.multiple = true
        input.accept = [...AudioExtensions, ...MidiExtensions, ".zip", ".lukedaw"].join(",")
        const files = await new Promise<ReadonlyArray<File>>(resolve => {
            input.onchange = () => resolve(input.files === null ? [] : Array.from(input.files))
            input.oncancel = () => resolve([])
            input.click()
        })
        if (files.length === 0) {return}
        const zipFiles = files.filter(file => /\.(zip|lukedaw)$/i.test(file.name))
        let lukedaw: TabletBehaviour.LukedawManifest | undefined
        let picked = files
        if (zipFiles.length > 0) {
            let extracted: Awaited<ReturnType<typeof extractLukedaw>>
            let usedZip: File | undefined
            for (const zipFile of zipFiles) {
                extracted = await extractLukedaw(zipFile)
                if (extracted !== undefined) {usedZip = zipFile; break}
            }
            if (extracted === undefined || usedZip === undefined) {
                RuntimeNotifier.notify({message: "That zip is not a .lukedaw package (no tablet/manifest.json).", icon: "Warning"})
                return
            }
            if (zipFiles.length > 1) {
                RuntimeNotifier.notify({message: `Importing ${usedZip.name} only - pick the other package separately so songs do not mix.`, icon: "Warning"})
            }
            if (extracted.missing.length > 0) {
                RuntimeNotifier.notify({message: `Missing from package: ${extracted.missing.join(", ")}. Those tracks may be silent.`, icon: "Warning"})
            }
            lukedaw = extracted.manifest
            picked = [...extracted.files, ...files.filter(file => !zipFiles.includes(file))]
        }
        const audioFiles = picked.filter(file => TabletBehaviour.logicFileKind(file.name) === "audio")
        const midiFiles = picked.filter(file => TabletBehaviour.logicFileKind(file.name) === "midi")
        if (audioFiles.length === 0 && midiFiles.length === 0) {
            RuntimeNotifier.notify({message: "No audio stems or MIDI files could be imported from those files.", icon: "Warning"})
            return
        }
        if (!await service.newProject(lukedaw?.project)) {return}
        if (!service.hasProfile) {return}
        const {project} = service
        const plan = lukedaw === undefined ? [] : TabletBehaviour.lukedawImportPlan(lukedaw.tracks)
        type Created = {entry: TabletBehaviour.LukedawImportEntry | undefined, midi: boolean,
            adapter: AudioUnitBoxAdapter}
        const created: Array<Created> = []
        let imported = 0
        let detectedBpms: ReadonlyArray<number> = []
        if (audioFiles.length > 0) {
            const resolved = await TimelineDragAndDrop.resolveSamples(service, {type: "file", files: audioFiles, entries: []})
            project.editing.modify(() => resolved.forEach(({sample, audioFileBoxFactory}) => {
                const baseName = sample.name.replace(/\.[^.]+$/, "")
                const {trackBox, audioUnitBox} = project.api.createInstrument(InstrumentFactories.Tape, {name: baseName})
                const entry = plan.find(item => item.stemName === sample.name)
                created.push({entry, midi: false,
                    adapter: project.boxAdapters.adapterFor(audioUnitBox, AudioUnitBoxAdapter)})
                AudioContentFactory.createNotStretchedRegion({
                    boxGraph: project.boxGraph,
                    targetTrack: trackBox,
                    audioFileBox: audioFileBoxFactory(),
                    sample,
                    position: entry === undefined ? 0 : (entry.track.startBar - 1) * PPQN.Bar
                })
            }))
            detectedBpms = resolved.map(({sample}) => sample.bpm)
            imported += resolved.length
        }
        // Smart tempo/key: filename hints + detected stem BPM, prompt to set or keep
        if (audioFiles.length > 0 && lukedaw === undefined) {
            const detected = detectedBpms
            const bpm = TabletBehaviour.smartBpm(files.map(file => file.name), detected)
            const key = files.map(file => TabletBehaviour.keyFromName(file.name)).find(k => k !== undefined)
            if (bpm > 0 || key !== undefined) {
                const set = await new Promise<boolean>(resolve => {
                    const overlay = document.createElement("div")
                    overlay.style.cssText = "position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.55);" +
                        "display:flex;align-items:center;justify-content:center"
                    const card = document.createElement("div")
                    card.style.cssText = "background:#14231a;color:#e8f2e9;border:2px solid #2e6b45;border-radius:18px;" +
                        "padding:28px;max-width:560px;font-size:20px;text-align:center"
                    const text = document.createElement("p")
                    text.textContent = `Smart tempo detected${bpm > 0 ? ` ${bpm} BPM` : ""}` +
                        `${key !== undefined ? ` in ${key.label}` : ""} from your Logic stems. Set the project to match?`
                    const yes = document.createElement("button")
                    yes.textContent = "Set tempo" + (key !== undefined ? " and key" : "")
                    yes.style.cssText = "font-size:20px;padding:14px 22px;margin:12px;border-radius:12px"
                    const no = document.createElement("button")
                    no.textContent = "Keep current"
                    no.style.cssText = yes.style.cssText
                    yes.onclick = () => {overlay.remove(); resolve(true)}
                    no.onclick = () => {overlay.remove(); resolve(false)}
                    card.append(text, yes, no)
                    overlay.append(card)
                    document.body.append(overlay)
                })
                if (set) {
                    project.editing.modify(() => {
                        if (bpm > 0) {project.api.setBpm(bpm)}
                        if (key !== undefined) {
                            const {root, scale} = project.timelineBoxAdapter.keyTrack.object
                            root.setValue(key.root)
                            scale.setValue(key.minor ? Harmony.NaturalMinorBits : Harmony.MajorBits)
                        }
                    })
                    RuntimeNotifier.notify({message: `Project set to ${bpm > 0 ? `${bpm} BPM` : "current tempo"}` +
                        `${key !== undefined ? `, ${key.label}` : ""}. Undo restores.`, icon: "Info"})
                }
            }
        }
        // Tablet DAW fork: MIDI tracks land on a real piano by default, not a placeholder synth
        const piano = midiFiles.length === 0 ? undefined : await OpenSoundfontAPI.get().all()
            .then(all => all.filter(({name}) => /piano/i.test(name))
                .sort((a, b) => Number(/upright/i.test(b.name)) - Number(/upright/i.test(a.name)) || a.size - b.size)[0])
            .catch(() => undefined)
        for (const midiFile of midiFiles) {
            const name = midiFile.name.replace(/\.(mid|midi)$/i, "")
            const product = project.editing.modify(() => piano === undefined
                ? project.api.createInstrument(InstrumentFactories.Vaporisateur, {name})
                : project.api.createInstrument(InstrumentFactories.Soundfont, {
                    name,
                    attachment: project.boxGraph.findBox<SoundfontFileBox>(UUID.parse(piano.uuid))
                        .unwrapOrElse(() => SoundfontFileBox.create(project.boxGraph, UUID.parse(piano.uuid),
                            box => box.fileName.setValue(piano.name)))
                })).unwrap("createInstrument")
            const adapter = project.boxAdapters.adapterFor(product.audioUnitBox, AudioUnitBoxAdapter)
            const entry = plan.find(item => item.midiName === midiFile.name)
            created.push({entry, midi: entry !== undefined, adapter})
            await MidiImport.toTracks(project, adapter, Option.None, midiFile)
            if (entry !== undefined && entry.track.startBar > 1) {
                const offset = (entry.track.startBar - 1) * PPQN.Bar
                project.editing.modify(() => [...adapter.tracks.values()].forEach(track =>
                    track.regions.collection.asArray().forEach(region =>
                        region.box.position.setValue(region.position + offset))))
            }
            imported++
        }
        if (lukedaw !== undefined) {
            const manifest = lukedaw
            project.editing.modify(() => {
                if (manifest.tempo > 0) {project.api.setBpm(manifest.tempo)}
                manifest.markers.forEach(marker => MarkerBox.create(project.boxGraph, UUID.generate(), box => {
                    box.track.refer(project.timelineBox.markerTrack.markers)
                    box.position.setValue((marker.bar - 1) * PPQN.Bar)
                    box.label.setValue(marker.label)
                    box.hue.setValue(TabletBehaviour.hueFromColour(marker.colour) ?? TrackColours.hueForMarker(marker.label))
                }))
                created.forEach(({entry, midi, adapter}) => {
                    if (entry === undefined) {return}
                    adapter.box.volume.setValue(TabletBehaviour.gainDbFromLinear(entry.track.volume))
                    adapter.box.panning.setValue(entry.track.pan)
                    adapter.box.mute.setValue(midi ? entry.midiMuted : entry.track.mute)
                    adapter.box.solo.setValue(midi ? false : entry.track.solo)
                    const hue = TabletBehaviour.hueFromColour(entry.track.colour)
                    if (hue !== undefined) {
                        ;[...adapter.tracks.values()].forEach(track =>
                            track.regions.collection.asArray().forEach(region => region.box.hue.setValue(hue)))
                    }
                })
                const indices = created.map(({adapter}) => adapter.indexField.getValue())
                    .toSorted((a, b) => a - b)
                TabletBehaviour.lukedawOrder(plan, created.map(item => ({...item, value: item.adapter})))
                    .forEach((adapter, index) => adapter.indexField.setValue(indices[index]))
            })
        }
        RuntimeNotifier.notify({
            message: lukedaw !== undefined
                ? `Opened ${lukedaw.project} from Mac: ${imported} track${imported === 1 ? "" : "s"} separately${lukedaw.tempo > 0 ? `, tempo ${lukedaw.tempo} BPM` : ""}. Stems play; MIDI companions are muted for editing (unmute to hear the tablet piano instead).`
                : imported === 0
                ? "Nothing could be imported from those files."
                : `Imported ${imported} track${imported === 1 ? "" : "s"} from Logic. MIDI tracks play on the piano; swap any track in the Library.`,
            icon: "Info"
        })
    }
}

const extractLukedaw = async (zipFile: File) => {
    const {status, value: JSZip} = await ExternalLib.JSZip()
    if (status === "rejected") {return undefined}
    const zip = await JSZip.loadAsync(await zipFile.arrayBuffer()).catch(() => undefined)
    if (zip === undefined) {return undefined}
    const norm = (path: string): string => path.replace(/\\/g, "/").replace(/^\.?\//, "").toLowerCase()
    const byNorm = new Map(Object.keys(zip.files).map(path => [norm(path), path]))
    const manifestPath = Object.keys(zip.files)
        .filter(path => !path.includes("__MACOSX")
            && (norm(path) === "tablet/manifest.json" || norm(path).endsWith("/tablet/manifest.json")))
        .sort((a, b) => a.length - b.length)[0]
    if (manifestPath === undefined) {return undefined}
    const root = manifestPath.slice(0, manifestPath.length - "tablet/manifest.json".length)
    const lookup = (relative: string) => {
        const direct = zip.files[root + relative]
        return direct ?? zip.files[byNorm.get(norm(root + relative)) ?? ""]
    }
    const manifest = TabletBehaviour.parseLukedawManifest(await zip.files[manifestPath].async("string"))
    if (manifest === undefined) {return undefined}
    const files: Array<File> = []
    const missing: Array<string> = []
    for (const entry of TabletBehaviour.lukedawImportPlan(manifest.tracks)) {
        if (entry.track.stem.length > 0) {
            const stem = lookup(entry.track.stem)
            if (stem !== undefined) {
                files.push(new File([await stem.async("arraybuffer")], entry.stemName, {type: "audio/wav"}))
            } else {missing.push(entry.stemName)}
        }
        if (entry.track.midi !== null && entry.midiName !== null) {
            const midi = lookup(entry.track.midi)
            if (midi !== undefined) {
                files.push(new File([await midi.async("arraybuffer")], entry.midiName, {type: "audio/midi"}))
            } else {missing.push(entry.midiName)}
        }
    }
    return files.length === 0 ? undefined : {manifest, files, missing}
}
