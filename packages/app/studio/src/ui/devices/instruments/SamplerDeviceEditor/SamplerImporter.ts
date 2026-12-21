import {asInstanceOf, DefaultObservableValue, int, isDefined, Option, Optional, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"
import {Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {AudioFileBox, SamplerDeviceBox} from "@opendaw/studio-boxes"
import {
    Hero808, HeroDrums, InstrumentFactories, JazzDrums, SalamanderGrand, Sample, SamplerDeviceBoxAdapter, SamplerImport,
    SamplerSfz, SamplerSoundfont, SamplerZones, Soundfont, SoundfontBank, SteinwayGrand
} from "@opendaw/studio-adapters"
import {ExternalLib, Project, ResourceStructures, SampleStorage, SoundfontLoading, StructureFile} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {SamplerText} from "./SamplerText"

// Imports a soundfont preset or an SFZ file into a Sampler. Loaded on demand, the studio does not carry it at boot.
export namespace SamplerImporter {
    const Folder = "Multi Samples"
    const Accept: OpenFilePickerOptions = {
        multiple: true,
        types: [{description: "Soundfont, or SFZ with its samples", accept: {"application/octet-stream": [".sf2", ".sf3", ".dls", ".sfz", ".wav"]}}]
    }
    type Source = { readonly name: string, readonly read: () => Promise<ArrayBuffer> }

    const hasExtension = (file: File, extension: string): boolean => file.name.toLowerCase().endsWith(extension)
    const stem = (name: string): string => name.replace(/\.[A-Za-z0-9]+$/, "")
    const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1).toLowerCase()

    export const browse = async (service: StudioService, adapter: SamplerDeviceBoxAdapter): Promise<void> => {
        // the project the Sampler lives in: it may be closed or replaced while the import runs
        const {project} = service
        const {status, value: files} = await Promises.tryCatch(Files.open(Accept))
        if (status === "rejected") {return}
        const soundfont = files.find(file => [".sf2", ".sf3", ".dls"].some(extension => hasExtension(file, extension)))
        const sfz = files.find(file => hasExtension(file, ".sfz"))
        if (isDefined(soundfont)) {
            await importSoundfont(service, project, adapter, soundfont)
        } else if (isDefined(sfz)) {
            await importSfz(service, project, adapter, sfz, files)
        } else {
            await RuntimeNotifier.info({
                headline: "Nothing to Import",
                message: "Choose a soundfont (.sf2, .sf3, .dls), or an SFZ file together with the samples it names."
            })
        }
    }

    const importSoundfont = async (service: StudioService, project: Project, adapter: SamplerDeviceBoxAdapter,
                                   file: File): Promise<void> => {
        const library = await ExternalLib.Soundfont()
        if (library.status === "rejected") {
            await RuntimeNotifier.info({headline: "Import Failed", message: "The soundfont reader could not be loaded."})
            return
        }
        const parsed = await Promises.tryCatch(file.arrayBuffer().then(buffer => library.value(buffer)))
        if (parsed.status === "rejected") {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${file.name}' is not a soundfont that can be read.`})
            return
        }
        await importBank(service, project, Option.wrap(adapter), parsed.value, stem(file.name))
    }

    // Creates the Sampler a soundfont goes into when there is no target, inside a modification.
    export type Placement = (project: Project) => SamplerDeviceBox
    const appendSampler: Placement = project =>
        asInstanceOf(project.api.createInstrument(InstrumentFactories.Sampler).instrumentBox, SamplerDeviceBox)

    // A soundfont of the library into the Sampler `target`, or into a new Sampler when there is none.
    export const fromLibrary = async (service: StudioService, soundfont: Soundfont,
                                      target: Option<SamplerDeviceBoxAdapter>, place: Placement = appendSampler): Promise<void> => {
        if (!service.hasProfile) {
            await service.newProject()
            if (!service.hasProfile) {return}
        }
        const {project} = service
        const bank = await loadFromLibrary(project, soundfont)
        if (bank.status === "rejected") {
            await RuntimeNotifier.info({headline: "Soundfont Not Loaded", message: `'${soundfont.name}' could not be loaded.`})
            return
        }
        await importBank(service, project, target, bank.value, soundfont.name, place)
    }

    const loadFromLibrary = async (project: Project, soundfont: Soundfont) => {
        const loader = project.soundfontManager.getOrCreate(UUID.parse(soundfont.uuid))
        const progress = new DefaultObservableValue(0.0)
        const dialog: Terminable = loader.state.type === "loaded" ? Terminable.Empty
            : Dialogs.progress({headline: "Loading Soundfont", message: soundfont.name, progress})
        const bank = await Promises.tryCatch(SoundfontLoading.bank(loader, value => progress.setValue(value)))
        dialog.terminate()
        return bank
    }

    const choosePreset = async (bank: SoundfontBank.Bank, name: string, replaces: boolean): Promise<Option<int>> => {
        if (bank.presets.length === 1) {return Option.wrap(0)}
        return Dialogs.select({
            headline: "Import Soundfont",
            message: `Choose the preset of '${name}' to import.${replaces ? " It replaces the sample zones of this Sampler." : ""}`,
            choices: SamplerSoundfont.presetNames(bank).map((text, value) => ({text, value})),
            okText: "Import"
        })
    }

    const importBank = async (service: StudioService, project: Project, target: Option<SamplerDeviceBoxAdapter>,
                              bank: SoundfontBank.Bank, name: string, place: Placement = appendSampler): Promise<void> => {
        if (bank.presets.length === 0) {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${name}' has no presets.`})
            return
        }
        const prepared = await prepareBank(service, project, bank, name, target.nonEmpty())
        if (prepared.isEmpty()) {return}
        const adapter = target.unwrapOrElse(() => project.boxAdapters.adapterFor(
            project.editing.modify(() => place(project)).unwrap("sampler"), SamplerDeviceBoxAdapter))
        if (!adapter.box.isAttached()) {return}
        project.editing.modify(() => applyPrepared(project, adapter.box, prepared.unwrap()))
    }

    const prepareBank = async (service: StudioService, project: Project, bank: SoundfontBank.Bank, name: string,
                               replaces: boolean): Promise<Option<Prepared>> => {
        const choice = await choosePreset(bank, name, replaces)
        if (choice.isEmpty()) {return Option.None}
        const {instrument, samples} = SamplerSoundfont.convert(bank, choice.unwrap())
        return Option.wrap(await storeSamples(service, project, instrument, name, samples.map(sample => ({
            name: `${sample.name}.wav`,
            read: async () => SamplerImport.encodeWav(sample)
        }))))
    }

    // A soundfont of the library loaded, its preset chosen and its samples stored, for a Sampler made elsewhere.
    export const prepareFromLibrary = async (service: StudioService, soundfont: Soundfont): Promise<Option<Prepared>> => {
        const {project} = service
        const bank = await loadFromLibrary(project, soundfont)
        if (bank.status === "rejected") {
            await RuntimeNotifier.info({headline: "Soundfont Not Loaded", message: `'${soundfont.name}' could not be loaded.`})
            return Option.None
        }
        if (bank.value.presets.length === 0) {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${soundfont.name}' has no presets.`})
            return Option.None
        }
        return prepareBank(service, project, bank.value, soundfont.name, false)
    }

    const importSfz = async (service: StudioService, project: Project, adapter: SamplerDeviceBoxAdapter, file: File,
                             files: ReadonlyArray<File>): Promise<void> => {
        const {instrument, samplePaths} = SamplerSfz.parse(await file.text(), stem(file.name))
        const sources: ReadonlyArray<Optional<Source>> = samplePaths.map(path => {
            const sample = files.find(candidate => candidate.name.toLowerCase() === baseName(path))
            return isDefined(sample) ? {name: sample.name, read: () => sample.arrayBuffer()} : undefined
        })
        const missing = sources.filter(source => !isDefined(source)).length
        if (missing === sources.length) {
            await RuntimeNotifier.info({
                headline: "Samples Missing",
                message: `'${file.name}' names ${sources.length} samples, none of them was chosen. Select the SFZ file together with its samples.`
            })
            return
        }
        await store(service, project, adapter, instrument, stem(file.name), sources)
        if (missing > 0) {
            await RuntimeNotifier.info({
                headline: "Samples Missing",
                message: `${missing} of ${SamplerText.count(sources.length, "sample", "samples")} that '${file.name}' names ${missing === 1 ? "was" : "were"} not chosen. ${missing === 1 ? "Its" : "Their"} sample zones were left out.`
            })
        }
    }

    // The samples of an instrument, stored in the library under Multi Samples, ready to become zones.
    export type Prepared = {
        readonly instrument: SamplerImport.Instrument
        readonly stored: ReadonlyArray<Optional<Sample>>
    }

    // Stores each sample once (a sample that is already there is found by its content), files them under
    // Multi Samples and turns the instrument into the Sampler's zones.
    const store = async (service: StudioService, project: Project, adapter: SamplerDeviceBoxAdapter,
                         instrument: SamplerImport.Instrument, folder: string,
                         sources: ReadonlyArray<Optional<Source>>): Promise<void> => {
        const prepared = await storeSamples(service, project, instrument, folder, sources)
        if (!adapter.box.isAttached()) {return}
        project.editing.modify(() => applyPrepared(project, adapter.box, prepared))
    }

    const storeSamples = async (service: StudioService, project: Project, instrument: SamplerImport.Instrument,
                                folder: string, sources: ReadonlyArray<Optional<Source>>): Promise<Prepared> => {
        let failed = 0
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: "Importing Samples", message: "", progress})
        const stored: Array<Optional<Sample>> = []
        for (const [index, source] of sources.entries()) {
            progress.setValue(index / sources.length)
            if (!isDefined(source)) {
                stored.push(undefined)
                continue
            }
            dialog.message = source.name
            const imported = await Promises.tryCatch(source.read()
                // a tempo of 0 is "none": no detection, these are notes and hits, not loops
                .then(arrayBuffer => service.sampleService.importFile({name: source.name, arrayBuffer, bpm: 0})))
            if (imported.status === "rejected") {failed++}
            stored.push(imported.status === "resolved" ? imported.value : undefined)
        }
        dialog.terminate()
        const uuids = stored.filter(isDefined).map(sample => sample.uuid)
        uuids.forEach(uuid => project.trackUserCreatedSample(UUID.parse(uuid)))
        const structureFile = SampleStorage.get().structure
        const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
        await structureFile.save(ResourceStructures.place(structure, [Folder, folder], uuids))
        if (failed > 0) {
            await RuntimeNotifier.info({
                headline: "Samples Not Imported",
                message: `${failed} of ${SamplerText.count(sources.length, "sample", "samples")} could not be stored. ${failed === 1 ? "Its" : "Their"} sample zones were left out.`
            })
        }
        return {instrument, stored}
    }

    // Tablet DAW fork: the Salamander Grand tier streams in stages. The medium velocity
    // layer lands first and the whole keyboard plays; soft/loud layers, hammer-noise
    // releases and string resonance follow without blocking the first note.
    export const loadSalamander = async (service: StudioService, device: SamplerDeviceBox): Promise<void> => {
        const {project} = service
        const fetched = await Promises.tryCatch(fetch(SalamanderGrand.ManifestUrl)
            .then(response => response.ok ? response.json() : Promise.reject(new Error(`${response.status}`))))
        if (fetched.status === "rejected") {
            await RuntimeNotifier.info({
                headline: "Salamander Grand Not Loaded",
                message: "The piano samples could not be reached. Check the connection and pick it again."
            })
            return
        }
        const manifest = fetched.value as SalamanderGrand.Manifest
        const ordered = SalamanderGrand.loadOrder(manifest)
        const stored: Array<Optional<Sample>> = ordered.map(() => undefined)
        const loaded = new Set<string>()
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: "Loading Salamander Grand", message: SalamanderGrand.Credit, progress})
        const done = {bytes: 0, failed: 0, applied: false}
        const apply = (): void => {
            if (!device.isAttached()) {return}
            const instrument = SalamanderGrand.instrument(manifest, loaded)
            project.editing.modify(() => {
                applyPrepared(project, device, {instrument, stored})
                SamplerZones.crossfade(SamplerZones.zonesOf(device))
            }, false)
            done.applied = true
        }
        const loadOne = async (file: SalamanderGrand.TierFile, index: int): Promise<void> => {
            const result = await Promises.tryCatch(fetch(SalamanderGrand.FileUrl(file.file))
                .then(response => response.ok ? response.arrayBuffer()
                    : Promise.reject(new Error(`${response.status}`)))
                .then(arrayBuffer => service.sampleService.importFile(
                    {name: `Salamander ${file.file}`, arrayBuffer, bpm: 0})))
            if (result.status === "resolved") {
                stored[index] = result.value
                loaded.add(file.file)
                project.trackUserCreatedSample(UUID.parse(result.value.uuid))
            } else {
                done.failed++
                console.warn(`Salamander sample failed: ${file.file}`, result.error)
            }
            done.bytes += file.bytes
            progress.setValue(done.bytes / manifest.totalBytes)
            dialog.message = done.applied
                ? `Playable now - adding soft/loud layers and releases (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
                : `${SalamanderGrand.Credit} (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
        }
        const loadStage = async (files: ReadonlyArray<readonly [SalamanderGrand.TierFile, int]>): Promise<void> => {
            const queue = [...files]
            await Promise.all(Array.from({length: 4}, async () => {
                while (queue.length > 0 && device.isAttached()) {
                    const next = queue.shift()
                    if (isDefined(next)) {await loadOne(next[0], next[1])}
                }
            }))
        }
        const indexed = ordered.map((file, index) => [file, index] as const)
        await loadStage(indexed.filter(([file]) => file.kind === "note" && file.layer === SalamanderGrand.FirstLayer))
        if (loaded.size > 0) {apply()}
        await loadStage(indexed.filter(([file]) => !(file.kind === "note" && file.layer === SalamanderGrand.FirstLayer)))
        dialog.terminate()
        if (loaded.size > 0) {apply()}
        const uuids = stored.filter(isDefined).map(sample => sample.uuid)
        const structureFile = SampleStorage.get().structure
        const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
        await structureFile.save(ResourceStructures.place(structure, [Folder, SalamanderGrand.Name], uuids))
        if (done.failed > 0) {
            await RuntimeNotifier.info({
                headline: "Salamander Grand Partly Loaded",
                message: `${done.failed} of ${ordered.length} samples could not be loaded, so some notes or ` +
                    "layers are missing. Pick the piano again when the connection is back to fill the gaps."
            })
        }
    }

    // Tablet DAW fork: Hero Drums tier streams kick/snare/hats first, then the rest of the kit.
    export const loadHeroDrums = async (service: StudioService, device: SamplerDeviceBox): Promise<void> => {
        const {project} = service
        const fetched = await Promises.tryCatch(fetch(HeroDrums.ManifestUrl)
            .then(response => response.ok ? response.json() : Promise.reject(new Error(`${response.status}`))))
        if (fetched.status === "rejected") {
            await RuntimeNotifier.info({headline: "Hero Drums Not Loaded",
                message: "The drum samples could not be reached. Check the connection and pick it again."})
            return
        }
        const manifest = fetched.value as HeroDrums.Manifest
        const ordered = HeroDrums.loadOrder(manifest)
        const stored: Array<Optional<Sample>> = ordered.map(() => undefined)
        const loaded = new Set<string>()
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: "Loading Big Rusty Drums", message: HeroDrums.Credit, progress})
        const done = {bytes: 0, failed: 0, applied: false}
        const apply = (): void => {
            if (!device.isAttached()) {return}
            project.editing.modify(() => applyPrepared(project, device,
                {instrument: HeroDrums.instrument(manifest, loaded), stored}), false)
            done.applied = true
        }
        const loadOne = async (file: HeroDrums.TierFile, index: int): Promise<void> => {
            const result = await Promises.tryCatch(fetch(HeroDrums.FileUrl(file.file))
                .then(response => response.ok ? response.arrayBuffer()
                    : Promise.reject(new Error(`${response.status}`)))
                .then(arrayBuffer => service.sampleService.importFile(
                    {name: `Drums ${file.file}`, arrayBuffer, bpm: 0})))
            if (result.status === "resolved") {
                stored[index] = result.value
                loaded.add(file.file)
                project.trackUserCreatedSample(UUID.parse(result.value.uuid))
            } else {done.failed++; console.warn(`Drum sample failed: ${file.file}`, result.error)}
            done.bytes += file.bytes
            progress.setValue(done.bytes / manifest.totalBytes)
            dialog.message = done.applied
                ? `Playable now - adding toms and cymbals (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
                : `${HeroDrums.Credit} (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
        }
        const loadStage = async (files: ReadonlyArray<readonly [HeroDrums.TierFile, int]>): Promise<void> => {
            const queue = [...files]
            await Promise.all(Array.from({length: 4}, async () => {
                while (queue.length > 0 && device.isAttached()) {
                    const next = queue.shift()
                    if (isDefined(next)) {await loadOne(next[0], next[1])}
                }
            }))
        }
        const indexed = ordered.map((file, index) => [file, index] as const)
        const core = (file: HeroDrums.TierFile): boolean =>
            ["kick", "snare", "closed-hat", "open-hat"].includes(file.piece)
        await loadStage(indexed.filter(([file]) => core(file)))
        if (loaded.size > 0) {apply()}
        await loadStage(indexed.filter(([file]) => !core(file)))
        dialog.terminate()
        if (loaded.size > 0) {apply()}
        const uuids = stored.filter(isDefined).map(sample => sample.uuid)
        const structureFile = SampleStorage.get().structure
        const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
        await structureFile.save(ResourceStructures.place(structure, [Folder, HeroDrums.Name], uuids))
        if (done.failed > 0) {
            await RuntimeNotifier.info({headline: "Hero Drums Partly Loaded",
                message: `${done.failed} of ${ordered.length} samples could not be loaded. Pick the kit again when the connection is back.`})
        }
    }

    // Tablet DAW fork: the Steinway B tier streams in stages like the Salamander.
    // The medium velocity layer lands first and the whole keyboard plays; loud/soft
    // layers and key releases follow without blocking the first note.
    export const loadSteinway = async (service: StudioService, device: SamplerDeviceBox): Promise<void> => {
        const {project} = service
        const fetched = await Promises.tryCatch(fetch(SteinwayGrand.ManifestUrl)
            .then(response => response.ok ? response.json() : Promise.reject(new Error(`${response.status}`))))
        if (fetched.status === "rejected") {
            await RuntimeNotifier.info({
                headline: "Steinway B Not Loaded",
                message: "The piano samples could not be reached. Check the connection and pick it again."
            })
            return
        }
        const manifest = fetched.value as SteinwayGrand.Manifest
        const ordered = SteinwayGrand.loadOrder(manifest)
        const stored: Array<Optional<Sample>> = ordered.map(() => undefined)
        const loaded = new Set<string>()
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: "Loading Steinway B", message: SteinwayGrand.Credit, progress})
        const done = {bytes: 0, failed: 0, applied: false}
        const apply = (): void => {
            if (!device.isAttached()) {return}
            const instrument = SteinwayGrand.instrument(manifest, loaded)
            project.editing.modify(() => {
                applyPrepared(project, device, {instrument, stored})
                SamplerZones.crossfade(SamplerZones.zonesOf(device))
            }, false)
            done.applied = true
        }
        const loadOne = async (file: SteinwayGrand.TierFile, index: int): Promise<void> => {
            const result = await Promises.tryCatch(fetch(SteinwayGrand.FileUrl(file.file))
                .then(response => response.ok ? response.arrayBuffer()
                    : Promise.reject(new Error(`${response.status}`)))
                .then(arrayBuffer => service.sampleService.importFile(
                    {name: `Steinway ${file.file}`, arrayBuffer, bpm: 0})))
            if (result.status === "resolved") {
                stored[index] = result.value
                loaded.add(file.file)
                project.trackUserCreatedSample(UUID.parse(result.value.uuid))
            } else {
                done.failed++
                console.warn(`Steinway sample failed: ${file.file}`, result.error)
            }
            done.bytes += file.bytes
            progress.setValue(done.bytes / manifest.totalBytes)
            dialog.message = done.applied
                ? `Playable now - adding soft/loud layers and releases (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
                : `${SteinwayGrand.Credit} (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
        }
        const loadStage = async (files: ReadonlyArray<readonly [SteinwayGrand.TierFile, int]>): Promise<void> => {
            const queue = [...files]
            await Promise.all(Array.from({length: 4}, async () => {
                while (queue.length > 0 && device.isAttached()) {
                    const next = queue.shift()
                    if (isDefined(next)) {await loadOne(next[0], next[1])}
                }
            }))
        }
        const indexed = ordered.map((file, index) => [file, index] as const)
        await loadStage(indexed.filter(([file]) => file.kind === "note" && file.layer === SteinwayGrand.FirstLayer))
        if (loaded.size > 0) {apply()}
        await loadStage(indexed.filter(([file]) => !(file.kind === "note" && file.layer === SteinwayGrand.FirstLayer)))
        dialog.terminate()
        if (loaded.size > 0) {apply()}
        const uuids = stored.filter(isDefined).map(sample => sample.uuid)
        const structureFile = SampleStorage.get().structure
        const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
        await structureFile.save(ResourceStructures.place(structure, [Folder, SteinwayGrand.Name], uuids))
        if (done.failed > 0) {
            await RuntimeNotifier.info({
                headline: "Steinway B Partly Loaded",
                message: `${done.failed} of ${ordered.length} samples could not be loaded, so some notes or ` +
                    "layers are missing. Pick the piano again when the connection is back to fill the gaps."
            })
        }
    }

    // Tablet DAW fork: Virtuosity jazz kit tier streams kick/snare/hats/ride first, then the rest.
    export const loadJazzDrums = async (service: StudioService, device: SamplerDeviceBox): Promise<void> => {
        const {project} = service
        const fetched = await Promises.tryCatch(fetch(JazzDrums.ManifestUrl)
            .then(response => response.ok ? response.json() : Promise.reject(new Error(`${response.status}`))))
        if (fetched.status === "rejected") {
            await RuntimeNotifier.info({headline: "Jazz Drums Not Loaded",
                message: "The drum samples could not be reached. Check the connection and pick it again."})
            return
        }
        const manifest = fetched.value as JazzDrums.Manifest
        const ordered = JazzDrums.loadOrder(manifest)
        const stored: Array<Optional<Sample>> = ordered.map(() => undefined)
        const loaded = new Set<string>()
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: "Loading Virtuosity Jazz Drums", message: JazzDrums.Credit, progress})
        const done = {bytes: 0, failed: 0, applied: false}
        const apply = (): void => {
            if (!device.isAttached()) {return}
            project.editing.modify(() => applyPrepared(project, device,
                {instrument: JazzDrums.instrument(manifest, loaded), stored}), false)
            done.applied = true
        }
        const loadOne = async (file: JazzDrums.TierFile, index: int): Promise<void> => {
            const result = await Promises.tryCatch(fetch(JazzDrums.FileUrl(file.file))
                .then(response => response.ok ? response.arrayBuffer()
                    : Promise.reject(new Error(`${response.status}`)))
                .then(arrayBuffer => service.sampleService.importFile(
                    {name: `Jazz Drums ${file.file}`, arrayBuffer, bpm: 0})))
            if (result.status === "resolved") {
                stored[index] = result.value
                loaded.add(file.file)
                project.trackUserCreatedSample(UUID.parse(result.value.uuid))
            } else {done.failed++; console.warn(`Jazz drum sample failed: ${file.file}`, result.error)}
            done.bytes += file.bytes
            progress.setValue(done.bytes / manifest.totalBytes)
            dialog.message = done.applied
                ? `Playable now - adding toms, crashes and percussion (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
                : `${JazzDrums.Credit} (${Math.round(done.bytes / manifest.totalBytes * 100)}%)`
        }
        const loadStage = async (files: ReadonlyArray<readonly [JazzDrums.TierFile, int]>): Promise<void> => {
            const queue = [...files]
            await Promise.all(Array.from({length: 4}, async () => {
                while (queue.length > 0 && device.isAttached()) {
                    const next = queue.shift()
                    if (isDefined(next)) {await loadOne(next[0], next[1])}
                }
            }))
        }
        const indexed = ordered.map((file, index) => [file, index] as const)
        const core = (file: JazzDrums.TierFile): boolean =>
            ["kick", "snare", "closed-hat", "open-hat", "ride"].includes(file.piece)
        await loadStage(indexed.filter(([file]) => core(file)))
        if (loaded.size > 0) {apply()}
        await loadStage(indexed.filter(([file]) => !core(file)))
        dialog.terminate()
        if (loaded.size > 0) {apply()}
        const uuids = stored.filter(isDefined).map(sample => sample.uuid)
        const structureFile = SampleStorage.get().structure
        const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
        await structureFile.save(ResourceStructures.place(structure, [Folder, JazzDrums.Name], uuids))
        if (done.failed > 0) {
            await RuntimeNotifier.info({headline: "Jazz Drums Partly Loaded",
                message: `${done.failed} of ${ordered.length} samples could not be loaded. Pick the kit again when the connection is back.`})
        }
    }


    // Tablet DAW fork: Hero 808 tier (synthesized in-project) streams core pads first;
    // the bass loads its 25 tuned notes in the chosen flavour (clean/saturated,
    // short/long - all four are in the tier). Until the workflow tier step lands the
    // manifest is absent and this reports plainly instead of spinning.
    export const loadHero808 = async (service: StudioService, device: SamplerDeviceBox,
                                      kind: Hero808.Kind,
                                      flavour: string = Hero808.BassFlavour,
                                      decay: string = Hero808.BassDecay): Promise<void> => {
        const {project} = service
        const label = `${flavour.charAt(0).toUpperCase()}${flavour.slice(1)} ` +
            `${decay.charAt(0).toUpperCase()}${decay.slice(1)}`
        const name = kind === "kit" ? Hero808.KitName : `${Hero808.BassName} · ${label}`
        const fetched = await Promises.tryCatch(fetch(Hero808.ManifestUrl)
            .then(response => response.ok ? response.json() : Promise.reject(new Error(`${response.status}`))))
        if (fetched.status === "rejected") {
            await RuntimeNotifier.info({headline: `${name} Not Loaded`,
                message: "The 808 samples could not be reached yet. Check the connection and pick it again."})
            return
        }
        const fetchedManifest = fetched.value as Hero808.Manifest
        // Hero808 selects the saturated/long bass, so the chosen flavour's files are
        // presented under those names; their file names (and fetches) stay untouched
        const manifest: Hero808.Manifest = kind === "kit" ? fetchedManifest : {
            ...fetchedManifest,
            files: fetchedManifest.files
                .filter(file => file.kind === "bass" && file.flavour === flavour && file.decay === decay)
                .map(file => ({...file, flavour: Hero808.BassFlavour, decay: Hero808.BassDecay}))
        }
        const ordered = Hero808.loadOrder(manifest, kind)
        if (ordered.length === 0) {
            await RuntimeNotifier.info({headline: `${name} Not Loaded`,
                message: "That 808 flavour is not in the sample pack yet. Pick another flavour and try again."})
            return
        }
        const total = Hero808.totalBytes(manifest, kind)
        const stored: Array<Optional<Sample>> = ordered.map(() => undefined)
        const loaded = new Set<string>()
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: `Loading ${name}`, message: Hero808.Credit, progress})
        const done = {bytes: 0, failed: 0, applied: false}
        const apply = (): void => {
            if (!device.isAttached()) {return}
            project.editing.modify(() => applyPrepared(project, device,
                {instrument: {...Hero808.instrument(manifest, loaded, kind), name}, stored}), false)
            done.applied = true
        }
        const loadOne = async (file: Hero808.TierFile, index: int): Promise<void> => {
            const result = await Promises.tryCatch(fetch(Hero808.FileUrl(file.file))
                .then(response => response.ok ? response.arrayBuffer()
                    : Promise.reject(new Error(`${response.status}`)))
                .then(arrayBuffer => service.sampleService.importFile(
                    {name: `808 ${file.file}`, arrayBuffer, bpm: 0})))
            if (result.status === "resolved") {
                stored[index] = result.value
                loaded.add(file.file)
                project.trackUserCreatedSample(UUID.parse(result.value.uuid))
            } else {done.failed++; console.warn(`808 sample failed: ${file.file}`, result.error)}
            done.bytes += file.bytes
            progress.setValue(done.bytes / total)
            dialog.message = done.applied
                ? `Playable now - adding the rest (${Math.round(done.bytes / total * 100)}%)`
                : `${Hero808.Credit} (${Math.round(done.bytes / total * 100)}%)`
        }
        const loadStage = async (files: ReadonlyArray<readonly [Hero808.TierFile, int]>): Promise<void> => {
            const queue = [...files]
            await Promise.all(Array.from({length: 4}, async () => {
                while (queue.length > 0 && device.isAttached()) {
                    const next = queue.shift()
                    if (isDefined(next)) {await loadOne(next[0], next[1])}
                }
            }))
        }
        const indexed = ordered.map((file, index) => [file, index] as const)
        const coreCount = kind === "kit" ? 7 : ordered.length
        await loadStage(indexed.slice(0, coreCount))
        if (loaded.size > 0) {apply()}
        await loadStage(indexed.slice(coreCount))
        dialog.terminate()
        if (loaded.size > 0) {apply()}
        const uuids = stored.filter(isDefined).map(sample => sample.uuid)
        const structureFile = SampleStorage.get().structure
        const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
        await structureFile.save(ResourceStructures.place(structure, [Folder, name], uuids))
        if (done.failed > 0) {
            await RuntimeNotifier.info({headline: `${name} Partly Loaded`,
                message: `${done.failed} of ${ordered.length} samples could not be loaded. Pick it again when the connection is back.`})
        }
    }

    // Inside a modification: the stored instrument becomes the zones of `device`.
    export const applyPrepared = (project: Project, device: SamplerDeviceBox, {instrument, stored}: Prepared): void => {
        const {boxGraph} = project
        SamplerImport.apply(boxGraph, device, instrument, stored.map(sample => {
            if (!isDefined(sample)) {return undefined}
            const uuid = UUID.parse(sample.uuid)
            return boxGraph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(boxGraph, uuid, box => {
                box.fileName.setValue(sample.name)
                box.endInSeconds.setValue(sample.duration)
            }))
        }))
    }
}
