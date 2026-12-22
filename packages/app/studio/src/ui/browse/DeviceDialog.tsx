import css from "./DeviceDialog.sass?inline"
import {
    Bytes,
    Color,
    DefaultObservableValue,
    int,
    isDefined,
    MutableObservableOption,
    Nullable,
    Option,
    RuntimeNotifier,
    Terminable,
    Terminator
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {ContextMenu, MenuItem, PresetEntry, StudioPreferences} from "@opendaw/studio-core"
import {Devices, NoteStreamReceiver} from "@opendaw/studio-adapters"
import {MidiDevices} from "@opendaw/studio-core"
import type {StudioService} from "@/service/StudioService"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {Dialog} from "@/ui/components/Dialog"
import {Checkbox} from "@/ui/components/Checkbox"
import {NumberInput} from "@/ui/components/NumberInput"
import {Icon} from "@/ui/components/Icon"
import {Button} from "@/ui/components/Button"
import {SearchInput} from "@/ui/components/SearchInput"
import {installScrollbars} from "@/ui/components/Scrollbars"
import {Surface} from "@/ui/surface/Surface"
import {ThreeDots} from "@/ui/spinner/ThreeDots"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {DeviceBundle, DeviceCatalog, DeviceEntry, DeviceEntryKind} from "@/ui/browse/DeviceCatalog"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {DeviceAudition} from "@/ui/browse/DeviceAudition"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {DeviceTags} from "@/ui/browse/DeviceTags"
import {PresetCategoryKey} from "@/ui/browse/PresetService"
import {DevicePiano} from "@/ui/browse/DevicePiano"
import {MidiAccessButton} from "@/ui/header/MidiAccessButton"
import {Runtime} from "@opendaw/lib-runtime"
import {TabletBehaviour} from "@/ui/TabletBehaviour"

const className = Html.adoptStyleSheet(css, "DeviceDialog")

const Gap = 16
const MinHeight = 240
const VisibleEntries = 3
const EntryHeight = 19 // a row's height until one is rendered (16px icon, its padding and gap)
const ListPadding = 24
const PickDelayMs = 250

const searchOf: Record<PresetCategoryKey, DefaultObservableValue<string>> = {
    "instrument": new DefaultObservableValue(""),
    "audio-effect": new DefaultObservableValue(""),
    "midi-effect": new DefaultObservableValue("")
}

// the name of the chosen tag, empty for All
const tagOf: Record<PresetCategoryKey, DefaultObservableValue<string>> = {
    "instrument": new DefaultObservableValue(
        typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches ? "__heroes" : ""),
    "audio-effect": new DefaultObservableValue(""),
    "midi-effect": new DefaultObservableValue("")
}

// Tablet DAW fork: touch devices start simple, scripts/WebCLAP are one toggle away
const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
const filter = {
    showStock: new DefaultObservableValue(true),
    showUser: new DefaultObservableValue(true),
    showPresets: new DefaultObservableValue(true),
    showScripts: new DefaultObservableValue(!coarsePointer),
    showWclaps: new DefaultObservableValue(true),
    showSoundfonts: new DefaultObservableValue(true)
}

const colorOf: Record<PresetCategoryKey, Color> = {
    "instrument": Colors.green, "audio-effect": Colors.blue, "midi-effect": Colors.orange
}

const headlineOf = (slot: DeviceSlot): string => {
    switch (slot.type) {
        case "insert":
            return slot.accepts === "midi" ? "Add MIDI Effect" : "Add Audio Effect"
        case "new-entry":
            return "Add Audio Effect"
        case "replace-effect":
            return slot.accepts === "midi" ? "Replace MIDI Effect" : "Replace Audio Effect"
        case "replace-instrument":
            return "Replace Instrument"
        case "new-instrument":
        case "new-layer":
            return "Add Instrument"
        case "new-pad":
            return "Add Pad Instrument"
    }
}

const hintOf = (slot: DeviceSlot): string => {
    const noun = DeviceSlot.categoryOf(slot) === "instrument" ? "an instrument" : "an effect"
    return DeviceSlot.isReplace(slot)
        ? `Select ${noun} to replace and preview it`
        : `Select ${noun} to create and preview it`
}

type PresetCommand = { readonly label: string, readonly run: () => Promise<void> }

const bundleOf: Record<DeviceBundle, { icon: IconSymbol, text: string }> = {
    rack: {icon: IconSymbol.Stack, text: "Rack: a complete track with instrument and effects"},
    chain: {icon: IconSymbol.Chain, text: "Chain: several effects in a row"}
}

const badgeOf: Record<DeviceEntryKind, Nullable<IconSymbol>> = {
    "device": IconSymbol.OpenDAW, "user-preset": IconSymbol.UserFolder, "stock-preset": IconSymbol.CloudFolder,
    "script": IconSymbol.Code, "wclap": IconSymbol.WebClap, "soundfont": IconSymbol.SoundFont
}

const isVisible = (entry: DeviceEntry): boolean => {
    switch (entry.kind) {
        case "device":
            return true
        case "user-preset":
            return filter.showPresets.getValue() && filter.showUser.getValue()
        case "stock-preset":
            return filter.showPresets.getValue() && filter.showStock.getValue()
        case "script":
            return filter.showScripts.getValue() && filter.showStock.getValue()
        case "wclap":
            // Tablet DAW fork: only hero synths/bass (Surge XT, OB-Xf, MNO) and their
            // curated preset shortlists on touch, no plugin clutter
            if (coarsePointer && heroOf(entry) === "" && !entry.key.startsWith("wclap-shortlist:")) {return false}
            return filter.showWclaps.getValue() && (entry.local ? filter.showUser.getValue() : filter.showStock.getValue())
        case "soundfont":
            return filter.showSoundfonts.getValue() && (entry.local ? filter.showUser.getValue() : filter.showStock.getValue())
    }
}

const entryText = (entry: DeviceEntry): string =>
    [entry.name, entry.brief, heroOf(entry), ...entry.tags, ...entry.facts.map(({value}) => value)].join(" ")
// Pass 59: feel search - "warm", "worship", "punchy" find sounds by vibe
const matches = (entry: DeviceEntry, query: string): boolean =>
    TabletBehaviour.feelMatches(entryText(entry), query)

const relevanceOf = (entry: DeviceEntry, query: string): int => {
    const name = entry.name.toLowerCase()
    const lowered = query.toLowerCase()
    if (name.startsWith(lowered)) {return 0}
    return lowered.split(/\s+/).every(word => name.includes(word)) ? 1 : 2
}

// Tablet DAW fork: hero shortlist on touch - a few great piano/synth/drums, labelled plainly
const heroOf = (entry: DeviceEntry): string => {
    const name = entry.name.toLowerCase()
    if (entry.kind === "soundfont" && (name.includes("salamander") || name.includes("steinway") || name.includes("upright piano"))) {return "Piano"}
    if (entry.kind === "device" && /^(vaporisateur|neon)$/.test(name)) {return "Synth"}
    if (entry.kind === "wclap" && name === "mno") {return "Bass"}
    if (entry.kind === "wclap" && /^(surge xt|ob-xf)$/.test(name)) {return "Synth"}
    // only the default 808 flavour is a hero; clean/short flavours live under the 808 chip and Bass tag
    if (name.includes("808 bass")) {return name.includes("saturated long") ? "Bass" : ""}
    if (name.includes("808") || name.includes("big rusty") || name.includes("jazz drums") || name.includes("virtuosity") || /drum kit|e-kit/.test(name)) {return "Drums"}
    return ""
}
const heroBriefOf = (entry: DeviceEntry): string => {
    switch (heroOf(entry)) {
        case "Piano":
            const pianoName = entry.name.toLowerCase()
            return pianoName.includes("salamander")
                ? "Yamaha C5 grand · long natural ring"
                : pianoName.includes("steinway") ? "Steinway grand · concert ring"
                : "Warm upright piano"
        case "Synth": {
            const name = entry.name.toLowerCase()
            if (name === "surge xt") {return "Worship pads & keys · downloads once"}
            if (name === "ob-xf") {return "Warm Oberheim pads & strings · downloads once"}
            if (name === "vaporisateur") {return "Instant synth · no download"}
            return "Instant synth · bright keys"
        }
        case "Bass":
            return entry.name.toLowerCase().includes("808")
                ? "Tuned 808 sub bass"
                : "Moog-style mono bass · glide"
        case "Drums":
            return entry.name.toLowerCase().includes("808")
                ? "808 kit for the pads"
                : entry.name.toLowerCase().includes("big rusty")
                ? "Real recorded kit"
                : "Drum kit for the pads"
        default:
            return entry.brief.length > 0 ? entry.brief : "curated for Tablet DAW"
    }
}
const HeroesTag = "__heroes"
const touchRank = (entry: DeviceEntry): int => {
    const hero = heroOf(entry)
    const name = entry.name.toLowerCase()
    if (name.includes("salamander")) {return 0}
    if (name.includes("big rusty") || name.includes("jazz drums") || name.includes("virtuosity")) {return 1}
    if (name === "mno") {return 2}
    if (name.includes("808 bass") && name.includes("saturated long")) {return 2}
    if (name === "surge xt") {return 3}
    if (name === "ob-xf") {return 4}
    if (entry.key.startsWith("wclap-shortlist:")) {return 5}
    if (hero === "Piano") {return 4}
    if (hero === "Synth") {return 5}
    if (hero === "Drums") {return 6}
    const text = [entry.name, ...entry.tags].join(" ").toLowerCase()
    if (text.includes("piano") && !/electric|toy/.test(text)) {return 3}
    if (/electric piano|keys|organ|clav|harpsichord/.test(text)) {return 4}
    if (/drum|percussion/.test(text)) {return 5}
    if (/synth/.test(text)) {return 6}
    if (/guitar/.test(text)) {return 7}
    if (/bass/.test(text)) {return 8}
    if (/string|violin|cello|harp/.test(text)) {return 9}
    return 10
}
const byTouchRank = (left: DeviceEntry, right: DeviceEntry): int =>
    touchRank(left) - touchRank(right) || DeviceCatalog.compare(left, right)

const byRelevance = (query: string) => (left: DeviceEntry, right: DeviceEntry): int =>
    TabletBehaviour.feelScore(entryText(right), query) - TabletBehaviour.feelScore(entryText(left), query)
    || Number(right.kind === "device") - Number(left.kind === "device")
    || relevanceOf(left, query) - relevanceOf(right, query)
    || DeviceCatalog.rankOf[left.kind] - DeviceCatalog.rankOf[right.kind]
    || DeviceCatalog.compare(left, right)

// below the app header down to the device panel, so the auditioned device stays in sight, at least three entries
// high (then over the panel, within the window), placed again whenever the window, header or panel resizes
const followLayout = (dialog: HTMLDialogElement, list: HTMLElement): Terminable => {
    const chrome = {height: MinHeight - ListPadding - VisibleEntries * EntryHeight}
    const place = (): void => {
        const panel = document.querySelector<HTMLElement>("[data-device-panel]")
        const header = document.querySelector<HTMLElement>("[data-app-header]")
        const entry = list.querySelector<HTMLElement>(".entry")
        const entryHeight = isDefined(entry) ? entry.getBoundingClientRect().height + 1 : EntryHeight
        const minimum = ListPadding + VisibleEntries * entryHeight
        const listHeight = list.getBoundingClientRect().height
        if (dialog.open && listHeight >= minimum) {chrome.height = dialog.getBoundingClientRect().height - listHeight}
        const top = (isDefined(header) ? header.getBoundingClientRect().bottom : 0) + Gap
        const panelTop = isDefined(panel) && panel.getBoundingClientRect().height > 0
            ? panel.getBoundingClientRect().top : window.innerHeight
        const height = Math.max(0, Math.min(window.innerHeight - Gap - top, Math.max(panelTop - Gap - top, chrome.height + minimum)))
        dialog.style.height = `${height}px`
        dialog.style.maxHeight = `${height}px`
        dialog.style.top = `${top}px`
        dialog.style.transform = "translate(-50%, 0)"
    }
    const observer = new ResizeObserver(place)
    for (const element of [document.querySelector<HTMLElement>("[data-device-panel]"), document.querySelector<HTMLElement>("[data-app-header]"), list]) {
        if (isDefined(element)) {observer.observe(element)}
    }
    const resize = Events.subscribe(window, "resize", place)
    place()
    return {
        terminate: () => {
            observer.disconnect()
            resize.terminate()
        }
    }
}

export namespace DeviceDialog {
    export const open = (service: StudioService, slot: DeviceSlot): void => {
        if (!service.hasProfile) {return}
        const lifecycle = new Terminator()
        const audition = lifecycle.own(new DeviceAudition(service, slot))
        const category = DeviceSlot.categoryOf(slot)
        const color = colorOf[category]
        const searchText = searchOf[category]
        const tagName = tagOf[category]
        if (coarsePointer) {
            searchText.setValue("")
            tagName.setValue(category === "instrument" ? HeroesTag : "")
        }
        const sources = new DefaultObservableValue<DeviceCatalog.Sources>({presets: [], scripts: [], wclaps: [], soundfonts: []})
        const selected = new MutableObservableOption<DeviceEntry>()
        const elements = new Map<string, HTMLElement>()
        const visible: Array<DeviceEntry> = []
        const approved = {value: false}
        const cancelledKeys = new Set<string>()
        const currentKey = DeviceSlot.currentDeviceKey(slot)
        const autoLoadLimit = lifecycle.own(StudioPreferences.createMutableObservableValue("device-browser", "auto-load-limit"))
        // Tablet DAW fork: proper multi-sample instruments are tens of MB, load them fully on tap
        if (coarsePointer && autoLoadLimit.getValue() > 0 && autoLoadLimit.getValue() < 64) {
            autoLoadLimit.setValue(64)
        }
        const storedKeys = new Set<string>()
        const requestedKeys = new Set<string>()
        const loadingKeys = new Set<string>()
        const briefs = new Map<string, HTMLElement>()
        const readNames = (key: string): Array<string> => {
            try {
                const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
                return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : []
            } catch {return []}
        }
        const favourites = {value: readNames("tablet-favourites")}
        const recent = {value: readNames("tablet-recent-sounds")}
        const stars = new Map<string, HTMLButtonElement>()
        const refreshStars = (): void => stars.forEach((button, name) => {
            const starred = favourites.value.includes(name)
            button.textContent = starred ? "★" : "☆"
            button.title = starred ? "Favourite - tap to unstar" : "Tap to favourite"
            button.classList.toggle("starred", starred)
        })
        const rows: HTMLElement = <div className="rows"/>
        const list: HTMLElement = (
            <div className="list" onConnect={element => lifecycle.own(installScrollbars(element))}>{rows}</div>
        )
        const tagList: HTMLElement = (
            <div className="tag-list" onConnect={element => lifecycle.own(installScrollbars(element))}/>
        )
        const renderTags = (): void => {
            const entries = DeviceCatalog.entriesFor(slot, sources.getValue())
            const shown = entries.filter(isVisible)
            const totalOf = (name: string): int => entries.filter(entry => DeviceTags.accepts(name, entry.tags)).length
            const names = [
                ...DeviceTags.List.filter(({name}) => DeviceTags.isListedIn(category, name))
                    .map(({name}) => ({name, total: totalOf(name)}))
                    .filter(({total}) => total > 0)
                    .toSorted((left, right) => right.total - left.total)
                    .map(({name}) => name),
                ...(totalOf(DeviceTags.Untagged) > 0 ? [DeviceTags.Untagged] : [])
            ]
            const preferred = ["Keys", "Strings", "Bass", "Drums", "Synth", "Sampler", "Mallets", "Wind"]
            const ordered = coarsePointer
                ? [...names].sort((left, right) =>
                    (preferred.indexOf(left) < 0 ? 99 : preferred.indexOf(left))
                    - (preferred.indexOf(right) < 0 ? 99 : preferred.indexOf(right)))
                : names
            const tags = ordered.map(name => ({name, count: shown.filter(entry => DeviceTags.accepts(name, entry.tags)).length}))
                .filter(({count}) => count > 0)
            const labelOf = (name: string): string => !coarsePointer ? name
                : name === HeroesTag ? "★ Start here"
                : name === "Keys" ? "Piano & Keys"
                : name === "Sampler" ? "Sampled Instruments"
                : name === "Physical Modeling" ? "Acoustic Models"
                : name === "Untagged" ? "More Instruments" : name
            const heroCount = coarsePointer && category === "instrument"
                ? shown.filter(entry => heroOf(entry).length > 0).length : 0
            const heroTag = heroCount > 0 ? [{name: HeroesTag, count: heroCount}] : []
            tagList.replaceChildren(...[...heroTag, {name: "", count: shown.length}, ...tags].map(({name, count}) => (
                <button className={name === tagName.getValue() ? "selected" : ""} onclick={() => {blurSearch(); tagName.setValue(name)}}>
                    <span>{name.length > 0 ? labelOf(name) : category === "instrument" ? "All Instruments" : "All Effects"}</span>
                    <span className="count">{count}</span>
                </button>
            )))
        }
        const card: HTMLElement = (
            <div className="card" onConnect={element => lifecycle.own(installScrollbars(element))}/>
        )
        const search: HTMLElement = <SearchInput lifecycle={lifecycle} model={searchText}
            placeholder={coarsePointer ? "Tap to search by feel: warm, bright, worship…" : "Search by feel: warm, bright, worship…"}/>
        const searchInput = search.querySelector("input")
        if (coarsePointer && searchInput !== null) {
            searchInput.setAttribute("tabindex", "-1")
            searchInput.setAttribute("inputmode", "search")
            searchInput.setAttribute("enterkeyhint", "search")
            searchInput.setAttribute("aria-label", "Search sounds. Tap to type.")
            search.addEventListener("pointerdown", () => searchInput.removeAttribute("tabindex"))
            search.addEventListener("click", () => searchInput.focus())
        }
        const blurSearch = (): void => {if (coarsePointer) {searchInput?.blur()}}
        const count: HTMLElement = <span className="count"/>
        const toggle = (model: DefaultObservableValue<boolean>, tooltip: string, symbol: IconSymbol) => (
            <Checkbox lifecycle={lifecycle} model={model}
                      appearance={{tooltip, activeColor: Colors.blue, framed: true, landscape: true}}>
                <Icon symbol={symbol}/>
            </Checkbox>
        )
        const renderCard = (): void => {
            const entry = selected.unwrapOrNull()
            if (!isDefined(entry)) {
                card.replaceChildren(<p className="placeholder">{hintOf(slot)}</p>)
                return
            }
            const loading = audition.loading.getValue() && selected.contains(entry)
            const parts: ReadonlyArray<Nullable<Node>> = [
                <h2>{entry.name}</h2>,
                <span className="caption">{loading ? "Loading..." : entry.caption}</span>,
                entry.description.length > 0 ? <p className="description">{entry.description}</p> : null,
                entry.facts.length > 0 ? (
                    <div className="facts">
                        {entry.facts.map(({label, value}) => [<span>{label}</span>, <span>{value}</span>])}
                    </div>
                ) : null,
                entry.tags.length > 0 ? (
                    <div className="tags">
                        {entry.tags.map(tag => <button className="tag" onclick={() => searchText.setValue(tag)}>{tag}</button>)}
                    </div>
                ) : null,
                entry.preset.mapOr(preset => preset.source === "user" ? presetActions(preset) : null, null)
            ]
            card.replaceChildren(...parts.filter(isDefined))
        }
        const cardLifecycle = lifecycle.own(new Terminator())
        const presetCommands = (preset: PresetEntry): ReadonlyArray<PresetCommand> => {
            const presets = service.presets
            return [
                {label: "Edit…", run: () => presets.editPreset(preset)},
                {label: "Duplicate", run: () => presets.duplicatePreset(preset)},
                {label: "Delete", run: () => presets.deletePreset(preset)},
                {label: "Save to Disk…", run: () => presets.savePresetToDisk(preset)},
                {label: "Save for Community…", run: () => presets.savePresetForCommunity(preset)}
            ]
        }
        const presetActions = (preset: PresetEntry): HTMLElement => {
            cardLifecycle.terminate()
            return (
                <div className="actions">
                    {presetCommands(preset).map(({label, run}) => (
                        <Button lifecycle={cardLifecycle} onClick={() => run().catch(console.warn)}
                                appearance={{color: Colors.shadow, framed: true}}>{label}</Button>
                    ))}
                </div>
            )
        }
        const previewTimers: Array<number> = []
        const previewSounding: Array<number> = []
        const previewToken = {value: 0}
        const cancelPreview = (): void => {
            previewToken.value += 1
            previewTimers.forEach(timer => window.clearTimeout(timer))
            previewTimers.length = 0
            TabletBehaviour.previewStopPitches(previewSounding)
                .forEach(pitch => MidiDevices.softwareMIDIInput.sendNoteOff(pitch))
            previewSounding.length = 0
        }
        lifecycle.own({terminate: cancelPreview})
        const samplePhrase = async (entry: DeviceEntry): Promise<void> => {
            cancelPreview()
            const token = previewToken.value
            await pick(entry)
            if (token !== previewToken.value || !dialog.open) {return}
            const text = [entry.name, ...entry.tags].join(" ").toLowerCase()
            const kind = entry.name.toLowerCase().includes("808 bass") ? "bass808"
                : /drum|percussion|opendrum/.test(text) ? "drums" : "keys"
            const {project} = service
            const key = project.timelineBoxAdapter.keyTrack.keyAt(project.engine.position.getValue())
            const minor = (key.bits & (1 << 3)) !== 0 && (key.bits & (1 << 4)) === 0
            const bpm = project.timelineBox.bpm.getValue()
            const align = TabletBehaviour.nextBeatDelayMs(project.engine.position.getValue(), bpm,
                project.engine.isPlaying.getValue())
            const phrase = TabletBehaviour.previewPhrase(kind, key.root, minor, bpm)
            const {softwareMIDIInput} = MidiDevices
            phrase.forEach(note => {
                previewTimers.push(window.setTimeout(() => {
                    previewSounding.push(note.pitch)
                    softwareMIDIInput.sendNoteOn(note.pitch, note.velocity)
                }, note.delayMs + 350 + align))
                previewTimers.push(window.setTimeout(() => {
                    const at = previewSounding.indexOf(note.pitch)
                    if (at >= 0) {previewSounding.splice(at, 1)}
                    softwareMIDIInput.sendNoteOff(note.pitch)
                }, note.delayMs + 350 + align + note.holdMs))
            })
        }
        const elementOf = (entry: DeviceEntry): HTMLElement => {
            const existing = elements.get(entry.key)
            if (isDefined(existing)) {return existing}
            const badge = badgeOf[entry.kind]
            const bundle: HTMLElement = (
                <span className="bundle">{entry.bundle.mapOr(bundle => <Icon symbol={bundleOf[bundle].icon}/>, null)}</span>
            )
            entry.bundle.ifSome(kind => lifecycle.own(TextTooltip.default(bundle, () => bundleOf[kind].text)))
            const brief: HTMLElement = <span className="brief"/>
            briefs.set(entry.key, brief)
            const element: HTMLElement = (
                <div className="entry" onclick={() => {blurSearch(); choose(entry)}} ondblclick={() => approve().catch(console.warn)}>
                    {entry.iconUrl.match({
                        none: () => <div className="icon"><Icon symbol={entry.icon}/></div>,
                        some: url => <div className="icon external"><img src={url} alt=""/></div>
                    })}
                    <span className="name">{entry.name.replace(/^Hero /, "")}</span>
                    {brief}
                    {coarsePointer && category === "instrument" && (
                        <button className="favourite-button" aria-label="Favourite" onclick={(event: MouseEvent) => {
                            event.stopPropagation()
                            favourites.value = [...TabletBehaviour.toggleFavourite(favourites.value, entry.key)]
                            localStorage.setItem("tablet-favourites", JSON.stringify(favourites.value))
                            refreshStars()
                            render()
                            elementOf(entry).scrollIntoView({block: "nearest"})
                        }}>☆</button>
                    )}
                    {coarsePointer && category === "instrument" && (
                        <button className="sample-button" onclick={(event: MouseEvent) => {
                            event.stopPropagation()
                            samplePhrase(entry).catch(console.warn)
                        }}>▶ Sample</button>
                    )}
                    {bundle}
                    <span className="badge">{isDefined(badge) ? <Icon symbol={badge}/> : null}</span>
                </div>
            )
            entry.preset.ifSome(preset => {
                if (preset.source !== "user") {return}
                lifecycle.own(ContextMenu.subscribe(element, collector => collector.addItems(...presetCommands(preset)
                    .map(({label, run}) => MenuItem.default({label}).setTriggerProcedure(() => run().catch(console.warn))))))
            })
            elements.set(entry.key, element)
            const star = element.querySelector<HTMLButtonElement>(".favourite-button")
            if (star !== null) {stars.set(entry.key, star); refreshStars()}
            renderBrief(entry)
            return element
        }
        const needsLoad = (entry: DeviceEntry): boolean =>
            DeviceCatalog.exceedsLimit(entry, autoLoadLimit.getValue()) && !storedKeys.has(entry.key) && !requestedKeys.has(entry.key)
        const isSelected = (entry: DeviceEntry): boolean => selected.mapOr(({key}) => key === entry.key, false)
        const renderBrief = (entry: DeviceEntry): void => {
            const brief = briefs.get(entry.key)
            if (!isDefined(brief)) {return}
            const loading = loadingKeys.has(entry.key)
            const offersLoad = !loading && isSelected(entry) && needsLoad(entry)
            brief.classList.toggle("missing", !loading && !offersLoad && entry.brief.length === 0)
            brief.classList.toggle("offers-load", offersLoad)
            brief.replaceChildren(loading ? "Loading..." : offersLoad
                ? <button className="load" onclick={(event: MouseEvent) => {
                    event.stopPropagation()
                    pick(entry)
                }}>{entry.download.mapOr(({size}) => size > 0 ? `Download ${Bytes.toString(size)}` : "Load", "Load")}</button>
                : coarsePointer && heroOf(entry).length > 0
                    ? heroBriefOf(entry)
                    : entry.brief.length > 0 ? entry.brief : "No description")
        }
        const markSelection = (): void => {
            elements.forEach((element, key) =>
                element.classList.toggle("selected", selected.mapOr(entry => entry.key === key, false)))
            visible.forEach(renderBrief)
        }
        const ready = {value: false}
        const render = (): void => {
            if (!ready.value) {
                rows.replaceChildren(<div className="loading"><ThreeDots/></div>)
                return
            }
            const query = searchText.getValue().trim()
            const entries = DeviceCatalog.entriesFor(slot, sources.getValue())
            visible.splice(0, visible.length, ...entries
                .filter(entry => isVisible(entry) && matches(entry, query)
                    && (tagName.getValue() === HeroesTag
                        ? heroOf(entry).length > 0
                        : DeviceTags.accepts(tagName.getValue(), entry.tags)))
                .toSorted((left, right) => {
                        const rank = (entry: DeviceEntry): number => favourites.value.includes(entry.key) ? 0
                            : recent.value.includes(entry.key) ? 1 : 2
                        return rank(left) - rank(right)
                            || (query.length > 0 ? byRelevance(query)(left, right)
                                : coarsePointer ? byTouchRank(left, right) : 0)
                    }))
            count.textContent = `${visible.length} / ${entries.length}`
            rows.replaceChildren(...visible.map(elementOf))
            if (visible.length === 0) {rows.appendChild(<span className="empty">Nothing matches that feel yet - try warm, bright, worship, or clear the search.</span>)}
            markSelection()
            if (!selected.mapOr(entry => visible.some(({key}) => key === entry.key), false)) {pendingPick.terminate()}
            if (query.length > 0 && visible.length === 1 && !cancelledKeys.has(visible[0].key)
                && !selected.mapOr(entry => entry.key === visible[0].key, false)) {
                choose(visible[0])
            }
        }
        const select = (entry: DeviceEntry): void => {
            selected.wrap(entry)
            elementOf(entry).scrollIntoView({block: "nearest"})
        }
        const pendingPick = lifecycle.own(new Terminator())
        const pick = (entry: DeviceEntry): Promise<void> => {
            pendingPick.terminate()
            select(entry)
            const large = DeviceCatalog.isLarge(entry)
            if (large) {
                requestedKeys.add(entry.key)
                loadingKeys.add(entry.key)
                renderBrief(entry)
            }
            return audition.pick(entry).then(cancelled => {
                if (large) {
                    loadingKeys.delete(entry.key)
                    if (!audition.applied.mapOr(({key}) => key === entry.key, false)) {requestedKeys.delete(entry.key)}
                    renderBrief(entry)
                }
                if (!cancelled) {return}
                cancelledKeys.add(entry.key)
                audition.applied.match({none: () => selected.clear(), some: select})
            })
        }
        const choose = (entry: DeviceEntry): void => {
            if (coarsePointer) {
                // Pass 53: tap selects only; Add loads it (Sample still auditions)
                pendingPick.terminate()
                select(entry)
            } else if (needsLoad(entry)) {
                pendingPick.terminate()
                select(entry)
            } else {
                pick(entry)
            }
        }
        const step = (delta: number): void => {
            if (visible.length === 0) {return}
            const index = selected.mapOr(entry => visible.findIndex(({key}) => key === entry.key), -1)
            const next = index < 0 ? (delta > 0 ? 0 : visible.length - 1) : Math.max(0, Math.min(visible.length - 1, index + delta))
            if (next === index) {return}
            const entry = visible[next]
            select(entry)
            pendingPick.terminate()
            pendingPick.own(Runtime.scheduleTimeout(() => choose(entry), PickDelayMs))
        }
        const approving = {value: false}
        const approve = async (): Promise<void> => {
            // Add must wait for the pick to actually apply (built-ins included),
            // otherwise approve() runs before anything is loaded and closes empty.
            const entry = selected.unwrapOrNull()
            const action = TabletBehaviour.libraryApproveAction(entry !== null, approving.value)
            if (action === "wait") {return}
            if (action === "select-first" || entry === null) {
                RuntimeNotifier.notify({message: "Tap a sound first, then Add loads it.", icon: "Info"})
                return
            }
            approving.value = true
            cancelPreview()
            try {
                if (!audition.applied.mapOr(({key}) => key === entry.key, false)) {
                    await pick(entry)
                }
                recent.value = [...TabletBehaviour.pushRecent(recent.value, entry.key)]
                localStorage.setItem("tablet-recent-sounds", JSON.stringify(recent.value))
                await audition.approve()
                approved.value = true
                dialog.close("approve")
            } finally {
                approving.value = false
            }
        }
        const togglePlayback = (): void => {
            const {engine} = service
            if (engine.isPlaying.getValue()) {engine.stop()} else {engine.play()}
        }
        const {captureDevices, userEditingManager, boxAdapters, liveStreamReceiver} = service.project
        const armedBefore = new Set(captureDevices.allCaptures().filter(capture => capture.armed.getValue()))
        const notes = lifecycle.own(new NoteStreamReceiver(liveStreamReceiver))
        const noteBinding = lifecycle.own(new Terminator())
        const armEditing = (): void => (slot.type === "new-instrument"
            ? userEditingManager.audioUnit.get().map(vertex => boxAdapters.adapterFor(vertex.box, Devices.isHost))
            : Option.wrap(slot.host)).ifSome(host => {
            const audioUnit = host.audioUnitBoxAdapter()
            noteBinding.terminate()
            noteBinding.own(notes.bind(liveStreamReceiver, audioUnit.address))
            captureDevices.get(audioUnit.uuid)
                .ifSome(target => captureDevices.allCaptures().forEach(capture => capture.armed.setValue(capture === target)))
        })
        const piano: Nullable<SVGElement> = !coarsePointer && DeviceSlot.takesNotes(slot)
            ? <DevicePiano lifecycle={lifecycle} notes={notes} playedKey={DeviceSlot.padKey(slot)}/> : null
        const onKeyDown = (event: KeyboardEvent): void => {
            const typing = Events.isTextInput(event.target) && searchText.getValue().length > 0
            if (event.code === "ArrowDown" || event.code === "ArrowUp") {
                step(event.code === "ArrowDown" ? 1 : -1)
            } else if (event.code === "Enter" || event.code === "NumpadEnter") {
                if (pendingPick.isEmpty() && searchText.getValue().trim().length > 0 && visible.length > 0
                    && !audition.applied.mapOr(entry => visible.some(({key}) => key === entry.key), false)) {
                    pick(visible[0])
                }
                approve().catch(console.warn)
            } else if (event.code === "Space" && !typing) {
                togglePlayback()
            } else {
                return
            }
            event.preventDefault()
            event.stopPropagation()
        }
        const content: HTMLElement = (
            <div className={className} style={{"--color": color.toString()}}>
                <div className="filter-bar">
                    <div className={coarsePointer ? "toggles hidden" : "toggles"}>
                        {toggle(filter.showStock, "Show what comes from the openDAW cloud", IconSymbol.CloudFolder)}
                        {toggle(filter.showUser, "Show what is stored on this device", IconSymbol.UserFolder)}
                        <div className="separator"/>
                        {toggle(filter.showPresets, "Show presets", IconSymbol.Folder)}
                        {toggle(filter.showScripts, "Show community scripts", IconSymbol.Code)}
                        {toggle(filter.showWclaps, "Show WebCLAP plugins", IconSymbol.WebClap)}
                        {category === "instrument" && toggle(filter.showSoundfonts, "Show soundfonts", IconSymbol.SoundFont)}
                    </div>
                    <div className="query">
                        {search}
                        {count}
                    </div>
                    {coarsePointer && category === "instrument" && (
                        <div className="feel-chips" aria-label="Search by feel">
                            {TabletBehaviour.FeelChips.map(feel => (
                                <button className="feel-chip" onclick={() => {
                                    blurSearch()
                                    searchText.setValue(searchText.getValue() === feel ? "" : feel)
                                }}>{feel}</button>
                            ))}
                        </div>
                    )}
                </div>
                {tagList}
                {list}
                {card}
                {piano}
            </div>
        )
        const autoLoadField: HTMLElement = (
            <div style={{display: "flex", alignItems: "center", columnGap: "0.5em", color: Colors.shadow.toString()}}>
                <span>Auto load up to</span>
                <NumberInput lifecycle={lifecycle} model={autoLoadLimit} maxChars={4} guard={{guard: value => Math.max(0, Math.round(value))}}/>
                <span>MB</span>
            </div>
        )
        const dialog: HTMLDialogElement = (
            <Dialog headline={headlineOf(slot)}
                    icon={IconSymbol.Add}
                    cancelable={true}
                    growWidth={true}
                    leading={
                        <div style={{display: "flex", alignItems: "center", columnGap: "1em"}}>
                            {isDefined(piano) && <MidiAccessButton lifecycle={lifecycle} style={{fontSize: "16px"}}/>}
                            {!coarsePointer && autoLoadField}
                        </div>
                    }
                    style={{width: "min(78em, 90vw)", minWidth: "min-content", height: "min(30em, 70vh)"}}
                    buttons={[
                        {text: "Cancel", onClick: () => dialog.close()},
                        {text: "Add", primary: true, onClick: () => {approve().catch(console.warn)}}
                    ]}>
                {coarsePointer && <div style={{fontSize: "1.05rem", opacity: "0.85", padding: "0.25rem 0"}}>★ Start here is the shortlist. Tap to select, ▶ Sample to preview in your key and tempo, ☆ to favourite (favourites and recent sit on top), Add to load it.</div>}
                <div style={{height: "1em"}}/>
                {content}
            </Dialog>
        )
        lifecycle.ownAll(
            Events.subscribe(dialog, "keydown", onKeyDown),
            searchText.subscribe(render),
            tagName.subscribe(render),
            tagName.subscribe(renderTags),
            sources.subscribe(renderTags),
            filter.showStock.subscribe(render),
            filter.showUser.subscribe(render),
            filter.showPresets.subscribe(render),
            filter.showScripts.subscribe(render),
            filter.showWclaps.subscribe(render),
            filter.showSoundfonts.subscribe(render),
            ...Object.values(filter).map(model => model.subscribe(renderTags)),
            sources.subscribe(render),
            service.presets.userIndex.subscribe(() => sources.setValue({...sources.getValue(), presets: service.presets.presets()})),
            service.presets.cloudIndex.subscribe(() => sources.setValue({...sources.getValue(), presets: service.presets.presets()})),
            selected.subscribe(() => {
                markSelection()
                renderCard()
            }),
            audition.applied.subscribe(() => armEditing()),
            audition.loading.subscribe(renderCard),
            autoLoadLimit.subscribe(() => {
                selected.ifSome(entry => {
                    if (DeviceCatalog.isLarge(entry) && !needsLoad(entry) && !storedKeys.has(entry.key)
                        && !requestedKeys.has(entry.key)) {pick(entry)}
                })
                visible.forEach(renderBrief)
            }),
            service.projectProfileService.subscribe(() => dialog.close()),
            audition.subscribeInvalidated(() => {
                RuntimeNotifier.notify({message: "Another participant changed what you were previewing.", icon: "Info"})
                dialog.close()
            })
        )
        render()
        renderTags()
        renderCard()
        // Tablet DAW fork: every source falls back to empty, the dialog must always become ready
        Promise.all([
            service.presets.cloudReady.catch((reason: unknown) => console.warn(reason)),
            CommunityAPI.get().scripts().then(index => index.scripts, (reason: unknown) => {
                console.warn(reason)
                return []
            }),
            SpotlightCreate.wclaps().catch((reason: unknown) => {
                console.warn(reason)
                return []
            }),
            category === "instrument"
                ? DeviceCatalog.loadSoundfonts().catch((reason: unknown) => {
                    console.warn(reason)
                    return []
                })
                : Promise.resolve([])
        ]).then(([_, scripts, wclaps, soundfonts]) => {
            if (!dialog.open) {return}
            ready.value = true
            sources.setValue({presets: service.presets.presets(), scripts, wclaps, soundfonts})
            Promise.all(DeviceCatalog.entriesFor(slot, sources.getValue())
                .filter(DeviceCatalog.isLarge)
                .map(entry => entry.download.unwrap().stored()
                    .then(stored => {if (stored) {storedKeys.add(entry.key)}}, (reason: unknown) => console.warn(reason))))
                .then(() => {if (dialog.open) {visible.forEach(renderBrief)}})
            currentKey.ifSome(key => Option.wrap(visible.find(entry => entry.kind === "device" && entry.deviceKey === key))
                .ifSome(select))
        })
        armEditing()
        dialog.addEventListener("close", () => {
            if (!approved.value) {audition.cancel()}
            captureDevices.allCaptures().forEach(capture => capture.armed.setValue(armedBefore.has(capture)))
            lifecycle.terminate()
        }, {once: true})
        Surface.get().body.appendChild(dialog)
        dialog.showModal()
        lifecycle.own(followLayout(dialog, list))
        if (coarsePointer) {
            const active = document.activeElement
            if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {active.blur()}
        } else {
            search.focus()
            search.querySelector("input")?.select()
        }
    }
}
