import css from "./ChordPads.sass?inline"
import {Events, Html} from "@opendaw/lib-dom"
import {Arrays, int, Lifecycle, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Harmony} from "@opendaw/lib-dsp"
import {StudioService} from "@/service/StudioService"
import {ChordPadPlayer} from "@/ui/software-midi/ChordPadPlayer"
import {ChordShortcuts} from "@/ui/shortcuts/SoftwareMIDIShortcuts"
import {TabletBehaviour} from "@/ui/TabletBehaviour"

const className = Html.adoptStyleSheet(css, "ChordPads")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    player: ChordPadPlayer
}

export const ChordPads = ({lifecycle, service, player}: Construct) => {
    const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
    const names: ReadonlyArray<HTMLElement> = Arrays.create(() => <span className="name"/>, ChordPadPlayer.NumPads)
    const pads: ReadonlyArray<HTMLElement> = names.map((name, index) => {
        const {shortcut} = ChordShortcuts[index]
        return (
            <div className="pad">
                <div className="info">
                    <span>{String(index + 1)}</span>
                    <span onInit={element => lifecycle.own(shortcut.subscribe(() =>
                        element.textContent = shortcut.format().join("")))}>{shortcut.format()}</span>
                </div>
                {name}
            </div>
        )
    })
    const keyLabel: HTMLElement = <span className="key-label"/>
    const sectionLabel: HTMLElement = <span className="section-label"/>
    const majorButton: HTMLButtonElement = <button className="key-button">Major</button>
    const filterButton: HTMLButtonElement = <button className="key-button">Chords: All</button>
    const strumButton: HTMLButtonElement = <button className="key-button">Strum</button>
    const minorButton: HTMLButtonElement = <button className="key-button">Minor</button>
    const currentKey = (): Harmony.Key => service.projectProfileService.getValue().mapOr(
        ({project: {engine, timelineBoxAdapter: {keyTrack}}}) => keyTrack.keyAt(engine.position.getValue()),
        Harmony.DefaultKey)
    const updateKey = () => {
        const key = currentKey()
        keyLabel.textContent = `Key: ${Harmony.keyName(key)}`
        majorButton.classList.toggle("active", key.bits === Harmony.MajorBits)
        minorButton.classList.toggle("active", key.bits === Harmony.NaturalMinorBits)
    }
    const setKey = (rootDelta: int, bits: int) => service.projectProfileService.getValue().ifSome(({project}) => {
        const {root, scale} = project.timelineBoxAdapter.keyTrack.object
        project.editing.modify(() => {
            root.setValue(((root.getValue() + rootDelta) % 12 + 12) % 12)
            scale.setValue(bits)
        })
        updateKey()
    })
    const shownSection = {signature: ""}
    const updateNames = () => {
        const changed = {value: true}
        service.projectProfileService.getValue().ifSome(({project}) => {
            const markers = project.timelineBoxAdapter.markerTrack.events.asArray()
            const sections = markers.map((marker, index) => ({label: marker.label,
                from: marker.position, to: markers[index + 1]?.position ?? marker.position + 3840}))
            const section = TabletBehaviour.sectionAt(sections, project.engine.position.getValue())
            const key = currentKey()
            const signature = `${section.label}|${section.nextLabel}|${key.root}|${key.bits}|${markers.length}`
            if (signature === shownSection.signature) {changed.value = false; return}
            shownSection.signature = signature
            sectionLabel.textContent = section.nextLabel.length > 0
                ? `${section.label} → ${section.nextLabel} · try ${section.progression.join(" – ")}`
                : `${section.label} · try ${section.progression.join(" – ")}`
            pads.forEach((pad, index) => pad.classList.toggle("suggested",
                section.progression.includes(index + 1)))
        })
        if (!changed.value) {return}
        names.forEach((name, index) => {
            const text = player.chordAt(index + 1).mapOr(chord => Harmony.chordName(chord), "-")
            if (name.textContent !== text) {name.textContent = text}
        })
        updateKey()
    }
    const updateActive = () => pads.forEach((pad, index) => pad.classList.toggle("active", player.isActive(index + 1)))
    const projectLifetime = lifecycle.own(new Terminator())
    lifecycle.ownAll(
        service.projectProfileService.catchupAndSubscribe(optProfile => {
            projectLifetime.terminate()
            shownSection.signature = ""
            updateNames()
            optProfile.ifSome(({project: {engine, timelineBoxAdapter: {keyTrack}}}) => projectLifetime.ownAll(
                keyTrack.subscribe(updateNames),
                engine.position.subscribe(updateNames)))
        }),
        player.subscribe(updateActive),
        ...pads.map((pad, index) => Events.subscribe(pad, "pointerdown", (event: PointerEvent) => {
            if (!Events.isPrimaryButton(event)) {return}
            event.stopPropagation()
            player.press(index + 1)
            const release = () => {
                upSubscription.terminate()
                cancelSubscription.terminate()
                player.release(index + 1)
            }
            const upSubscription = Events.subscribe(window, "pointerup", release, {capture: true})
            const cancelSubscription = Events.subscribe(window, "pointercancel", release, {capture: true})
        }))
    )
    const keyBar: HTMLElement = (
        <div className="key-bar">
            <button className="key-button" onclick={() => setKey(-1, currentKey().bits)}>Key −</button>
            {keyLabel}{sectionLabel}
            <button className="key-button" onclick={() => setKey(1, currentKey().bits)}>Key +</button>
            {majorButton}
            {minorButton}
            {filterButton}
            {strumButton}
        </div>
    )
    strumButton.onclick = () => {
        player.strum = !player.strum
        strumButton.classList.toggle("active", player.strum)
        strumButton.textContent = player.strum ? "Strum On" : "Strum"
    }
    let chordFilter: TabletBehaviour.ChordFilter = "all"
    filterButton.onclick = () => {
        chordFilter = chordFilter === "all" ? "major" : chordFilter === "major" ? "minor" : "all"
        filterButton.textContent = `Chords: ${chordFilter === "all" ? "All" : chordFilter === "major" ? "Major only" : "Minor only"}`
        filterButton.classList.toggle("active", chordFilter !== "all")
        pads.forEach((pad, index) => {
            const visible = TabletBehaviour.chordVisible(chordFilter, names[index].textContent ?? "")
            pad.style.opacity = visible ? "1" : "0.25"
            pad.style.pointerEvents = visible ? "" : "none"
        })
    }
    majorButton.onclick = () => setKey(0, Harmony.MajorBits)
    minorButton.onclick = () => setKey(0, Harmony.NaturalMinorBits)
    updateKey()
    return (
        <div className={className}>
            {coarsePointer && keyBar}
            <div className="pads">{pads}</div>
        </div>
    )
}
