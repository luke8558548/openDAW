import {Arrays, asInstanceOf, Bytes, int, isDefined, Option, Optional, StringComparator, UUID} from "@opendaw/lib-std"
import {Box} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {SamplerDeviceBox, WclapDeviceBox, WclapInstrumentBox, WclapMidiEffectBox} from "@opendaw/studio-boxes"
import {
    Hero808, HeroDrums, InstrumentFactories, InstrumentFactory, JazzDrums, PresetDecoder, SalamanderGrand, ScriptCompiler,
    Soundfont, SteinwayGrand
} from "@opendaw/studio-adapters"
import {EffectFactories, EffectFactory, PresetEntry, Project, SampleStorage, SoundfontStorage, WclapBoxes, WclapStates,
    WclapStorage} from "@opendaw/studio-core"
import {OpenSoundfontAPI} from "@/opendaw-api"
import type {StudioService} from "@/service/StudioService"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {CommunityScript} from "@/opendaw-api/CommunityIndex"
import {WclapDescriber} from "@/service/WclapDescriber"
import {deviceKeyOf} from "@/ui/browse/PresetService"
import {PresetApplication} from "@/ui/browse/PresetApplication"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {DeviceTags} from "@/ui/browse/DeviceTags"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {ScriptCompilers} from "@/ui/devices/ScriptCompilers"
import type {SamplerImporter} from "@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter"

// a device, preset, script or plugin applied at a slot: `apply` runs inside an unmarked modify, `settle` after it
export interface DeviceCandidate {
    readonly offersTimeline: boolean
    apply(project: Project, slot: DeviceSlot, keepTimeline: boolean): boolean
    settle(service: StudioService): Promise<void>
}

export type DeviceEntryKind = "device" | "user-preset" | "stock-preset" | "script" | "wclap" | "soundfont"

export type DeviceFact = { readonly label: string, readonly value: string }

export type DeviceBundle = "rack" | "chain"

export type DeviceDownload = { readonly size: number, readonly stored: () => Promise<boolean> }

export type DeviceEntry = {
    readonly key: string
    readonly kind: DeviceEntryKind
    readonly local: boolean
    readonly name: string
    readonly brief: string
    readonly caption: string
    readonly description: string
    readonly icon: IconSymbol
    readonly iconUrl: Option<string>
    readonly deviceKey: string
    readonly facts: ReadonlyArray<DeviceFact>
    readonly tags: ReadonlyArray<string>
    readonly preset: Option<PresetEntry>
    readonly bundle: Option<DeviceBundle>
    readonly download: Option<DeviceDownload>
    readonly prepare: () => Promise<DeviceCandidate>
}

export namespace DeviceCatalog {
    export const DownloadThreshold = 500 * 1024

    // an unknown size (0) counts as large
    export const isLarge = (entry: DeviceEntry): boolean =>
        entry.download.mapOr(({size}) => size === 0 || size >= DownloadThreshold, false)

    // above the auto load limit in MB a download waits for Load, 0 loads everything at once
    export const exceedsLimit = (entry: DeviceEntry, limitMegabytes: number): boolean =>
        limitMegabytes > 0 && entry.download.mapOr(({size}) => size === 0 || size > limitMegabytes * 1024 * 1024, false)

    export type Sources = {
        readonly presets: ReadonlyArray<PresetEntry>
        readonly scripts: ReadonlyArray<CommunityScript>
        readonly wclaps: ReadonlyArray<SpotlightCreate.Wclap>
        readonly soundfonts: ReadonlyArray<SoundfontSource>
    }

    export type SoundfontSource = { readonly soundfont: Soundfont, readonly local: boolean, readonly stored: boolean }

    // the openDAW library plus what was imported on this device
    export const loadSoundfonts = async (): Promise<ReadonlyArray<SoundfontSource>> => {
        const [cloud, stored] = await Promise.all([
            OpenSoundfontAPI.get().all().catch((reason: unknown) => {
                console.warn(reason)
                return []
            }),
            SoundfontStorage.get().list()
        ])
        return [
            ...cloud.map(soundfont => ({soundfont, local: false, stored: stored.some(({uuid}) => uuid === soundfont.uuid)})),
            ...Arrays.subtract(stored, cloud, ({uuid: a}, {uuid: b}) => a === b).map(soundfont => ({soundfont, local: true, stored: true}))
        ]
    }

    type Stock = {
        readonly key: string
        readonly name: string
        readonly icon: IconSymbol
        readonly iconUrl: Option<string>
        readonly brief: string
        readonly description: string
        readonly kindLabel: string
        readonly apply: (project: Project, slot: DeviceSlot) => Option<Box>
    }

    export const rankOf: Readonly<Record<DeviceEntryKind, int>> = {
        "device": 0, "user-preset": 1, "stock-preset": 2, "script": 3, "wclap": 4, "soundfont": 5
    }

    export const compare = (left: DeviceEntry, right: DeviceEntry): int => {
        const stock = Number(right.kind === "device") - Number(left.kind === "device")
        if (stock !== 0) {return stock}
        const order = StringComparator(left.name.toLowerCase(), right.name.toLowerCase())
        return order !== 0 ? order : rankOf[left.kind] - rankOf[right.kind]
    }

    const effectStock = (key: string, factory: EffectFactory, kindLabel: string): Stock => ({
        key, name: factory.defaultName, icon: factory.defaultIcon,
        iconUrl: factory.external ? Option.wrap("/images/tone3000.svg") : Option.None,
        brief: factory.briefDescription, description: factory.description, kindLabel,
        apply: (project, slot) => DeviceSlot.placeEffect(slot, (field, index) => project.api.insertEffect(field, factory, index))
    })

    const stocksFor = (slot: DeviceSlot): ReadonlyArray<Stock> => {
        switch (DeviceSlot.categoryOf(slot)) {
            case "audio-effect":
                return Object.entries(EffectFactories.AudioNamed).map(([key, factory]) => effectStock(key, factory, "Stock audio effect"))
            case "midi-effect":
                return Object.entries(EffectFactories.MidiNamed).map(([key, factory]) => effectStock(key, factory, "Stock MIDI effect"))
            case "instrument":
                return InstrumentFactories.Sorted
                    .filter(([_key, factory]) => DeviceSlot.acceptsInstrument(slot, factory))
                    .map(([key, factory]) => ({
                        key, name: factory.defaultName, icon: factory.defaultIcon, iconUrl: Option.None,
                        brief: factory.briefDescription, description: factory.description, kindLabel: "Stock instrument",
                        apply: (project, slot) => DeviceSlot.placeInstrument(project, slot, factory)
                    }))
        }
    }

    const plainCandidate = (apply: (project: Project, slot: DeviceSlot) => boolean): DeviceCandidate => ({
        offersTimeline: false,
        apply: (project, slot) => apply(project, slot),
        settle: () => Promise.resolve()
    })

    const deviceEntry = (stock: Stock): DeviceEntry => ({
        key: `device:${stock.key}`, kind: "device", local: false, name: stock.name, brief: stock.brief,
        caption: stock.kindLabel, description: stock.description, icon: stock.icon, iconUrl: stock.iconUrl,
        deviceKey: stock.key, facts: [], tags: DeviceTags.of(stock.key), preset: Option.None, bundle: Option.None,
        download: Option.None,
        prepare: () => Promise.resolve(plainCandidate((project, slot) => stock.apply(project, slot).nonEmpty()))
    })

    type PresetLook = {
        readonly caption: string
        readonly icon: IconSymbol
        readonly iconUrl: Option<string>
        readonly deviceKey: string
        readonly facts: ReadonlyArray<DeviceFact>
        readonly tags: ReadonlyArray<string>
        readonly bundle: Option<DeviceBundle>
        readonly apply: (project: Project, slot: DeviceSlot, bytes: ArrayBuffer, keepTimeline: boolean) => boolean
    }

    const presetEntryWith = (slot: DeviceSlot, entry: PresetEntry, look: PresetLook): DeviceEntry => {
        const user = entry.source === "user"
        return {
            key: `preset:${entry.source}:${entry.uuid}`, kind: user ? "user-preset" : "stock-preset", local: user,
            name: entry.name, brief: entry.description, caption: `${user ? "User" : "Stock"} ${look.caption}`,
            description: entry.description, icon: look.icon, iconUrl: look.iconUrl, deviceKey: look.deviceKey,
            facts: [...downloadFacts(entry), ...creditFacts(entry), ...look.facts, ...folderFacts(entry)], tags: [...(entry.tags ?? []), ...look.tags],
            preset: Option.wrap(entry), bundle: look.bundle, download: presetDownload(entry),
            prepare: async () => {
                const bytes = await PresetApplication.fetchBytes(entry.uuid, entry.source)
                return {
                    offersTimeline: DeviceSlot.hasTimeline(slot) && PresetDecoder.peekHasTimeline(bytes),
                    apply: (project, slot, keepTimeline) => look.apply(project, slot, bytes, keepTimeline),
                    settle: async service => service.project.loadScriptDevices()
                }
            }
        }
    }

    const creditFacts = ({author, license, credits}: PresetEntry): ReadonlyArray<DeviceFact> => [
        ...(isDefined(author) ? [{label: "Author", value: author}] : []),
        ...(isDefined(license) ? [{label: "License", value: license}] : []),
        ...(isDefined(credits) ? [{label: "Credits", value: credits}] : [])
    ]

    const folderFacts = ({folder}: PresetEntry): ReadonlyArray<DeviceFact> =>
        isDefined(folder) ? [{label: "Folder", value: folder}] : []

    const downloadFacts = ({download}: PresetEntry): ReadonlyArray<DeviceFact> =>
        isDefined(download) ? [{label: "Size", value: download.size > 0 ? Bytes.toString(download.size) : "-"}] : []

    // stored once every file it plays is in the local storage
    const presetDownload = ({download}: PresetEntry): Option<DeviceDownload> =>
        Option.wrap(download).map(({samples, soundfonts, size}) => ({
            size,
            stored: async () => {
                const sampleStored = await Promise.all(samples.map(uuid => SampleStorage.get().exists(UUID.parse(uuid))))
                if (sampleStored.includes(false)) {return false}
                if (soundfonts.length === 0) {return true}
                const stored = await SoundfontStorage.get().list()
                return soundfonts.every(uuid => stored.some(soundfont => soundfont.uuid === uuid))
            }
        }))

    const timelineFact = (entry: PresetEntry): DeviceFact =>
        ({label: "Timeline", value: entry.hasTimeline === true ? "Included" : "None"})

    const presetEntry = (slot: DeviceSlot, entry: PresetEntry, stock: Stock): DeviceEntry =>
        presetEntryWith(slot, entry, {
            caption: `Preset for ${stock.name} (ready to play)`, icon: stock.icon, iconUrl: stock.iconUrl, deviceKey: stock.key,
            facts: [{label: "Device", value: stock.name}], tags: Arrays.empty(), bundle: Option.None,
            apply: (project, slot, bytes, keepTimeline) =>
                DeviceSlot.placePreset(project, slot, bytes, deviceKeyOf(entry), keepTimeline)
        })

    const rackEntry = (slot: DeviceSlot, entry: PresetEntry, instrument: InstrumentFactory): DeviceEntry =>
        presetEntryWith(slot, entry, {
            caption: `Instrument rack (${instrument.defaultName} + effects)`, icon: instrument.defaultIcon, iconUrl: Option.None,
            deviceKey: deviceKeyOf(entry), facts: [{label: "Instrument", value: instrument.defaultName}, timelineFact(entry)],
            tags: ["rack"], bundle: Option.wrap("rack"), apply: DeviceSlot.placeRack
        })

    const chainEntry = (slot: DeviceSlot, entry: PresetEntry, label: string): DeviceEntry =>
        presetEntryWith(slot, entry, {
            caption: `${label} chain`, icon: IconSymbol.Chain, iconUrl: Option.None, deviceKey: "",
            facts: [], tags: ["chain"], bundle: Option.wrap("chain"),
            apply: (project, slot, bytes, keepTimeline) => DeviceSlot.placePreset(project, slot, bytes, "", keepTimeline)
        })

    const scriptEntry = (script: CommunityScript, target: SpotlightCreate.ScriptTarget, host: Stock): DeviceEntry => ({
        key: `script:${script.uuid}`, kind: "script", local: false, name: script.name, brief: script.description,
        caption: `Community script for ${host.name}`, description: script.description, icon: host.icon,
        iconUrl: host.iconUrl, deviceKey: host.key,
        facts: [{label: "Author", value: script.author.name}, {label: "License", value: script.license}],
        tags: script.tags, preset: Option.None, bundle: Option.None, download: Option.None,
        prepare: async () => {
            const source = await CommunityAPI.get().loadSource(script)
            const compiler = ScriptCompiler.create(ScriptCompilers[SpotlightCreate.scriptConfigs[target]])
            const userCode = compiler.stripHeader(source)
            const created: { box: Option<ScriptCompiler.ScriptDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = host.apply(project, slot).map(box => box as ScriptCompiler.ScriptDeviceBox)
                    created.box.ifSome(box => box.code.setValue(userCode))
                    return created.box.nonEmpty()
                },
                settle: service => created.box.match({
                    none: () => Promise.resolve(),
                    some: box => compiler.compile(service.audioContext, service.project.editing, box, userCode, true)
                })
            }
        }
    })

    // the list's one line: the description's first sentence, the vendor while the catalogue has none
    const firstSentence = (text: string): string => text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text

    const wclapEntry = (wclap: SpotlightCreate.Wclap, kind: WclapDescriber.Kind,
                        label: string = wclap.info.name): DeviceEntry => ({
        key: `wclap:${wclap.id}:${wclap.info.clapId}`, kind: "wclap", local: wclap.local, name: wclap.name,
        brief: wclap.description.length > 0 ? firstSentence(wclap.description) : wclap.info.vendor,
        caption: `WebCLAP ${kind === "instrument" ? "instrument" : kind === "note-effect" ? "note effect" : "audio effect"} by ${wclap.info.vendor}`,
        description: wclap.description, icon: IconSymbol.WebClap, iconUrl: Option.None, deviceKey: kind === "note-effect" ? "WclapMidi" : "Wclap",
        facts: [
            {label: "Vendor", value: wclap.info.vendor},
            {label: "License", value: wclap.license.length > 0 ? wclap.license : "-"},
            {label: "Size", value: wclap.size > 0 ? Bytes.toString(wclap.size) : "-"},
            {label: "Stored", value: wclap.local ? "On this device" : "openDAW cloud"}
        ],
        // openDAW's own features (the device panel, its width) are for the studio, not tags
        tags: wclap.info.features.filter(feature => !feature.startsWith("opendaw:")), preset: Option.None, bundle: Option.None,
        download: wclap.local ? Option.None : Option.wrap({size: wclap.size, stored: () => WclapStorage.exists(wclap.id)}),
        prepare: async () => {
            const url = await SpotlightCreate.storeWclap(wclap)
            const {clapId} = wclap.info
            return plainCandidate((project, slot) => {
                const box: Option<WclapBoxes.Any> = kind === "instrument"
                    ? DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Wclap)
                        .map(box => asInstanceOf(box, WclapInstrumentBox))
                    : kind === "note-effect"
                        ? DeviceSlot.placeEffect(slot, (field, index) =>
                            project.api.insertEffect(field, EffectFactories.MidiNamed.WclapMidi, index))
                            .map(box => asInstanceOf(box, WclapMidiEffectBox))
                        : DeviceSlot.placeEffect(slot, (field, index) =>
                            project.api.insertEffect(field, EffectFactories.AudioNamed.Wclap, index))
                            .map(box => asInstanceOf(box, WclapDeviceBox))
                box.ifSome(box => {
                    box.url.setValue(url)
                    box.clapId.setValue(clapId)
                    WclapStates.name(project, box, undefined, label)
                })
                return box.nonEmpty()
            })
        }
    })

    // Tablet DAW fork: curated preset shortlists for the hero synths. An entry loads
    // the synth itself (named for the shortlist) and says where to start browsing;
    // the exact patch is picked in the plugin's own preset browser, not faked here.
    type SynthShortlist = {
        readonly plugin: string
        readonly title: string
        readonly brief: string
        readonly startWith: string
        readonly tags: ReadonlyArray<string>
    }
    const SynthShortlists: ReadonlyArray<SynthShortlist> = [
        {plugin: "surge xt", title: "Worship Pads",
            brief: "Surge XT shortlist - big slow worship pads that sit under a band",
            startWith: "Surge XT preset browser, Pads category",
            tags: ["pads", "pad", "worship", "synth", "surge"]},
        {plugin: "surge xt", title: "Keys",
            brief: "Surge XT shortlist - electric-piano keys, plucks and soft leads for chords",
            startWith: "Surge XT preset browser, Keys category",
            tags: ["keys", "electric piano", "synth", "surge"]},
        {plugin: "surge xt", title: "Strings",
            brief: "Surge XT shortlist - lush string ensembles and string pads",
            startWith: "Surge XT preset browser, Strings category",
            tags: ["strings", "string", "pads", "synth", "surge"]},
        {plugin: "surge xt", title: "Bass",
            brief: "Surge XT shortlist - ladder-filter basses, from round sub to Moog-style growl",
            startWith: "Surge XT preset browser, Bass category",
            tags: ["bass", "synth", "surge"]},
        {plugin: "surge xt", title: "Leads",
            brief: "Surge XT shortlist - singing mono and poly leads that cut through",
            startWith: "Surge XT preset browser, Leads category",
            tags: ["leads", "lead", "synth", "surge"]},
        {plugin: "ob-xf", title: "Pads",
            brief: "OB-Xf shortlist - warm Oberheim pads, the classic worship wash",
            startWith: "OB-Xf preset browser, pad sounds",
            tags: ["pads", "pad", "worship", "synth", "oberheim"]},
        {plugin: "ob-xf", title: "Strings",
            brief: "OB-Xf shortlist - Oberheim string ensembles, smooth and wide",
            startWith: "OB-Xf preset browser, string sounds",
            tags: ["strings", "string", "synth", "oberheim"]},
        {plugin: "ob-xf", title: "Brass",
            brief: "OB-Xf shortlist - Oberheim brass swells and stabs",
            startWith: "OB-Xf preset browser, brass sounds",
            tags: ["brass", "synth", "oberheim"]},
        {plugin: "ob-xf", title: "Bass",
            brief: "OB-Xf shortlist - fat analog bass with that Oberheim filter",
            startWith: "OB-Xf preset browser, bass sounds",
            tags: ["bass", "synth", "oberheim"]}
    ]
    const shortlistEntry = (wclap: SpotlightCreate.Wclap, kind: WclapDescriber.Kind,
                            shortlist: SynthShortlist): DeviceEntry => {
        const name = `${wclap.name} · ${shortlist.title}`
        const base = wclapEntry(wclap, kind, name)
        return {
            ...base,
            key: `wclap-shortlist:${wclap.id}:${shortlist.title.toLowerCase()}`,
            name, brief: shortlist.brief,
            caption: `Preset shortlist - WebCLAP instrument by ${wclap.info.vendor}`,
            description: `${shortlist.brief}. Picking this loads ${wclap.name} on your track, ` +
                `named "${name}". Then open its preset browser and start with: ${shortlist.startWith}. ` +
                "The exact patch is chosen inside the plugin - this shortlist is the curated way in, " +
                "so you are not scrolling thousands of presets from a blank start.",
            facts: [{label: "Start with", value: shortlist.startWith}, ...base.facts],
            tags: [...shortlist.tags, ...base.tags]
        }
    }
    const shortlistsFor = (wclap: SpotlightCreate.Wclap): ReadonlyArray<SynthShortlist> =>
        SynthShortlists.filter(shortlist =>
            [wclap.name, wclap.info.name].some(name => name.toLowerCase() === shortlist.plugin))

    const soundfontEntry = ({soundfont, local, stored}: SoundfontSource, player: Stock): DeviceEntry => ({
        key: `soundfont:${soundfont.uuid}`, kind: "soundfont", local, name: soundfont.name,
        brief: local ? "Sampled instrument, on this device" : `Sampled instrument, ${Bytes.toString(soundfont.size)} download`, caption: `Sampled instrument (plays in ${player.name})`,
        description: "", icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Size", value: Bytes.toString(soundfont.size)},
            {label: "License", value: soundfont.license.length > 0 ? soundfont.license : "-"},
            {label: "Stored", value: local ? "On this device" : "openDAW cloud"}
        ],
        tags: ["soundfont"], preset: Option.None, bundle: Option.None,
        download: stored ? Option.None : Option.wrap({size: soundfont.size, stored: () => Promise.resolve(false)}),
        // the preset is chosen and its samples stored once, every pick of the entry then only applies them
        prepare: async () => {
            const created: { box: Option<SamplerDeviceBox> } = {box: Option.None}
            let prepared: Option<Promise<Option<SamplerImporter.Prepared>>> = Option.None
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Sampler)
                        .map(box => asInstanceOf(box, SamplerDeviceBox))
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
                    if (prepared.isEmpty()) {prepared = Option.wrap(SamplerImporter.prepareFromLibrary(service, soundfont))}
                    const result = await prepared.unwrap()
                    const {project} = service
                    created.box.ifSome(box => result.ifSome(stored => {
                        if (box.isAttached()) {project.editing.modify(() => SamplerImporter.applyPrepared(project, box, stored), false)}
                    }))
                }
            }
        }
    })

    // Tablet DAW fork: hero piano, streamed per note from this site (see SalamanderGrand)
    const salamanderEntry = (player: Stock): DeviceEntry => ({
        key: "salamander-grand", kind: "soundfont", local: false, name: SalamanderGrand.Name,
        brief: "Yamaha C5 grand piano - six soft-to-loud layers, plays while it loads",
        caption: `Sampled grand piano (plays in ${player.name})`,
        description: `${SalamanderGrand.Credit}. Six velocity layers across the whole keyboard, ` +
            "hammer-noise and string-resonance releases, long natural decay. A middle layer loads " +
            "first so you can play straight away; the rest follows in the background.",
        icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Author", value: "Alexander Holm"},
            {label: "License", value: "CC BY 3.0"},
            {label: "Size", value: Bytes.toString(36000000)},
            {label: "Stored", value: "Tablet DAW (streams per note)"}
        ],
        tags: ["piano", "grand piano", "keys", "soundfont"], preset: Option.None, bundle: Option.None,
        download: Option.wrap({size: 36000000, stored: () => Promise.resolve(false)}),
        prepare: async () => {
            const created: { box: Option<SamplerDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Sampler)
                        .map(box => asInstanceOf(box, SamplerDeviceBox))
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
                    await created.box.match({
                        none: () => Promise.resolve(),
                        some: box => SamplerImporter.loadSalamander(service, box)
                    })
                }
            }
        }
    })

    const heroDrumsEntry = (player: Stock): DeviceEntry => ({
        key: "big-rusty-drums", kind: "soundfont", local: false, name: HeroDrums.Name,
        brief: "Real recorded kit - velocity layers and round-robins, plays while it loads",
        caption: `Sampled drum kit (plays in ${player.name})`,
        description: `${HeroDrums.Credit}. Kick, snare, hats, toms, crash and ride on the GM pad notes, ` +
            "three velocity layers with round-robin hits so repeats sound human, hats choke each other. " +
            "Kick, snare and hats load first so you can groove straight away.",
        icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Author", value: "Karoryfer"},
            {label: "License", value: "CC0"},
            {label: "Size", value: Bytes.toString(2220000)},
            {label: "Stored", value: "Tablet DAW (streams per piece)"}
        ],
        tags: ["drums", "drum kit", "e-kit", "percussion", "soundfont"], preset: Option.None, bundle: Option.None,
        download: Option.wrap({size: 2220000, stored: () => Promise.resolve(false)}),
        prepare: async () => {
            const created: { box: Option<SamplerDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Sampler)
                        .map(box => asInstanceOf(box, SamplerDeviceBox))
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
                    await created.box.match({
                        none: () => Promise.resolve(),
                        some: box => SamplerImporter.loadHeroDrums(service, box)
                    })
                }
            }
        }
    })

    // Tablet DAW fork: second grand, streamed per note from this site (see SteinwayGrand)
    const steinwayEntry = (player: Stock): DeviceEntry => ({
        key: "steinway-b-grand", kind: "soundfont", local: false, name: SteinwayGrand.Name,
        brief: "Steinway B grand piano - three soft-to-loud layers, plays while it loads",
        caption: `Sampled grand piano (plays in ${player.name})`,
        description: `${SteinwayGrand.Credit}. Three velocity layers across the whole keyboard ` +
            "with key-release damper sounds and long natural decay, a brighter and closer " +
            "alternative to the Salamander. A middle layer loads first so you can play straight away.",
        icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Author", value: "Versilian Studios (VCSL)"},
            {label: "License", value: "CC0"},
            {label: "Size", value: Bytes.toString(25300000)},
            {label: "Stored", value: "Tablet DAW (streams per note)"}
        ],
        tags: ["piano", "grand piano", "keys", "soundfont"], preset: Option.None, bundle: Option.None,
        download: Option.wrap({size: 25300000, stored: () => Promise.resolve(false)}),
        prepare: async () => {
            const created: { box: Option<SamplerDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Sampler)
                        .map(box => asInstanceOf(box, SamplerDeviceBox))
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
                    await created.box.match({
                        none: () => Promise.resolve(),
                        some: box => SamplerImporter.loadSteinway(service, box)
                    })
                }
            }
        }
    })

    // Tablet DAW fork: jazz kit, streamed per piece from this site (see JazzDrums)
    const jazzDrumsEntry = (player: Stock): DeviceEntry => ({
        key: "virtuosity-jazz-drums", kind: "soundfont", local: false, name: JazzDrums.Name,
        brief: "Jazz kit with sticks - velocity layers and round-robins, plays while it loads",
        caption: `Sampled drum kit (plays in ${player.name})`,
        description: `${JazzDrums.Credit}. Kick, snare, rimshot, hats, toms, crash, sizzle, ` +
            "ride, flat ride, tambourine and cowbell on the GM pad notes, four velocity layers " +
            "with round-robin hits, hats choke each other. Kick, snare, hats and ride load first.",
        icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Author", value: "Versilian Studios / Karoryfer"},
            {label: "License", value: "CC0"},
            {label: "Size", value: Bytes.toString(5130000)},
            {label: "Stored", value: "Tablet DAW (streams per piece)"}
        ],
        tags: ["drums", "drum kit", "jazz", "e-kit", "percussion", "soundfont"], preset: Option.None, bundle: Option.None,
        download: Option.wrap({size: 5130000, stored: () => Promise.resolve(false)}),
        prepare: async () => {
            const created: { box: Option<SamplerDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Sampler)
                        .map(box => asInstanceOf(box, SamplerDeviceBox))
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
                    await created.box.match({
                        none: () => Promise.resolve(),
                        some: box => SamplerImporter.loadJazzDrums(service, box)
                    })
                }
            }
        }
    })


    // Tablet DAW fork: Hero 808 kit + tuned bass, synthesized in-project (see
    // Hero808). The tier renders the bass clean/saturated x short/long, so all four
    // flavours are selectable entries; Saturated Long is the default hero.
    const hero808Prepare = (kind: Hero808.Kind, flavour?: string, decay?: string): DeviceEntry["prepare"] =>
        async () => {
            const created: { box: Option<SamplerDeviceBox> } = {box: Option.None}
            return {
                offersTimeline: false,
                apply: (project, slot) => {
                    created.box = DeviceSlot.placeInstrument(project, slot, InstrumentFactories.Sampler)
                        .map(box => asInstanceOf(box, SamplerDeviceBox))
                    return created.box.nonEmpty()
                },
                settle: async service => {
                    const {SamplerImporter} = await import("@/ui/devices/instruments/SamplerDeviceEditor/SamplerImporter")
                    await created.box.match({
                        none: () => Promise.resolve(),
                        some: box => SamplerImporter.loadHero808(service, box, kind, flavour, decay)
                    })
                }
            }
        }
    const hero808KitEntry = (player: Stock): DeviceEntry => ({
        key: "hero-808-kit", kind: "soundfont", local: false, name: Hero808.KitName,
        brief: "808-style kit for the pads - tuned kick, snare, clap, hats, cowbell, plays while it loads",
        caption: `Synthesized drum kit (plays in ${player.name})`,
        description: `${Hero808.Credit}. Kick, snare, clap, hats, toms, crash, ride, cowbell, congas, ` +
            "maracas and claves on the GM pad notes, three velocity layers that change the " +
            "sound (not just the volume), round-robins on the noise voices, hats choke each " +
            "other. Core pads load first so you can groove straight away.",
        icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Author", value: "Tablet DAW (synthesized)"},
            {label: "License", value: "CC0"},
            {label: "Size", value: Bytes.toString(1042091)},
            {label: "Stored", value: "Tablet DAW (streams per piece)"}
        ],
        tags: ["drums", "drum kit", "808", "trap", "percussion", "soundfont"],
        preset: Option.None, bundle: Option.None,
        download: Option.wrap({size: 1042091, stored: () => Promise.resolve(false)}),
        prepare: hero808Prepare("kit")
    })
    type Hero808BassFlavour = {
        readonly flavour: string
        readonly decay: string
        readonly label: string
        readonly size: int
        readonly brief: string
    }
    const Hero808BassFlavours: ReadonlyArray<Hero808BassFlavour> = [
        {flavour: "saturated", decay: "long", label: "Saturated Long", size: 569223,
            brief: "Tuned 808 sub bass, the default - every semitone, long saturated tail, new note cuts the old"},
        {flavour: "clean", decay: "long", label: "Clean Long", size: 570000,
            brief: "Tuned 808 sub bass - pure clean sine, long tail, sits under a kick without grit"},
        {flavour: "saturated", decay: "short", label: "Saturated Short", size: 175000,
            brief: "Tuned 808 sub bass - saturated and tight, short tail for fast basslines"},
        {flavour: "clean", decay: "short", label: "Clean Short", size: 175000,
            brief: "Tuned 808 sub bass - clean and tight, short tail, punchy and round"}
    ]
    const hero808BassEntry = (player: Stock, {flavour, decay, label, size, brief}: Hero808BassFlavour): DeviceEntry => ({
        key: flavour === Hero808.BassFlavour && decay === Hero808.BassDecay
            ? "hero-808-bass" : `hero-808-bass-${flavour}-${decay}`,
        kind: "soundfont", local: false, name: `${Hero808.BassName} · ${label}`, brief,
        caption: `Synthesized bass, ${label.toLowerCase()} flavour (plays in ${player.name})`,
        description: `${Hero808.Credit}. A tuned 808 kick on every semitone from F1 to F3, ` +
            (flavour === "saturated"
                ? "saturated with extra harmonics so the note still reads on tablet speakers. "
                : "kept clean and pure, a round sine sub that layers under a kick. ") +
            (decay === "long"
                ? "The long tail rings for about three seconds. "
                : "The short tail is tight, under a second, for fast patterns. ") +
            "Play it like a bassline: each new note cuts the previous tail, letting go fades it out. " +
            "The other flavours (clean/saturated, short/long) are separate entries - search 808 to compare.",
        icon: player.icon, iconUrl: Option.None, deviceKey: player.key,
        facts: [
            {label: "Flavour", value: label},
            {label: "Range", value: "F1 to F3, every semitone"},
            {label: "Author", value: "Tablet DAW (synthesized)"},
            {label: "License", value: "CC0"},
            {label: "Size", value: Bytes.toString(size)},
            {label: "Stored", value: "Tablet DAW (streams per note)"}
        ],
        tags: ["bass", "808", "sub", "trap", flavour, decay, "soundfont"],
        preset: Option.None, bundle: Option.None,
        download: Option.wrap({size, stored: () => Promise.resolve(false)}),
        prepare: hero808Prepare("bass", flavour, decay)
    })

    export const entriesFor = (slot: DeviceSlot, {presets, scripts, wclaps, soundfonts}: Sources): ReadonlyArray<DeviceEntry> => {
        const category = DeviceSlot.categoryOf(slot)
        const stocks = stocksFor(slot)
        const stockByKey = new Map(stocks.map(stock => [stock.key, stock]))
        const scriptTarget: SpotlightCreate.ScriptTarget = category === "instrument" ? "apparat" : category === "audio-effect" ? "werkstatt" : "spielwerk"
        const scriptHost = stockByKey.get(SpotlightCreate.scriptConfigs[scriptTarget])
        const wclapKind: WclapDescriber.Kind = category === "instrument" ? "instrument" : category === "audio-effect" ? "audio-effect" : "note-effect"
        const wclapStock = wclapKind === "note-effect" ? "WclapMidi" : "Wclap"
        const samplerStock = category === "instrument" ? stockByKey.get("Sampler") : undefined
        return [
            ...stocks.map(deviceEntry),
            ...presets
                .filter(entry => entry.category === category)
                .flatMap(entry => {
                    const stock = stockByKey.get(deviceKeyOf(entry))
                    return isDefined(stock) ? [presetEntry(slot, entry, stock)] : []
                }),
            ...presets.flatMap(entry => {
                if (category === "instrument" && entry.category === "audio-unit") {
                    const factory: Optional<InstrumentFactory> = InstrumentFactories.Named[entry.instrument]
                    return isDefined(factory) && DeviceSlot.acceptsRack(slot, factory) ? [rackEntry(slot, entry, factory)] : []
                }
                if (category === "audio-effect" && entry.category === "audio-effect-chain") {return [chainEntry(slot, entry, "audio effect")]}
                if (category === "midi-effect" && entry.category === "midi-effect-chain") {return [chainEntry(slot, entry, "MIDI effect")]}
                return []
            }),
            ...(isDefined(scriptHost)
                ? scripts.filter(script => script.target === scriptTarget).map(script => scriptEntry(script, scriptTarget, scriptHost))
                : []),
            ...soundfonts.flatMap(source => {
                const player = stockByKey.get("Sampler")
                return isDefined(player) ? [soundfontEntry(source, player)] : []
            }),
            ...(isDefined(samplerStock)
                ? [salamanderEntry(samplerStock), heroDrumsEntry(samplerStock),
                    steinwayEntry(samplerStock), jazzDrumsEntry(samplerStock),
                    hero808KitEntry(samplerStock),
                    ...Hero808BassFlavours.map(flavour => hero808BassEntry(samplerStock, flavour))] : []),
            ...(stockByKey.has(wclapStock)
                ? wclaps.filter(({info}) => WclapDescriber.kindOf(info) === wclapKind)
                    .flatMap(wclap => [wclapEntry(wclap, wclapKind),
                        ...(wclapKind === "instrument"
                            ? shortlistsFor(wclap).map(shortlist => shortlistEntry(wclap, wclapKind, shortlist))
                            : [])])
                : [])
        ].toSorted(compare)
    }
}
