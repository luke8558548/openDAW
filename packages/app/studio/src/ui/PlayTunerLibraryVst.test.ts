import {describe, expect, it} from "vitest"
import * as fs from "node:fs"
import * as path from "node:path"

// Luke slice C: Play options bar, tuner card, Library keyboard, VST windows.
// Source-level guards: these are DOM behaviours with no pure-logic seam in the
// allowed files, so the tests pin the exact regressions Luke reported.
const read = (relative: string): string =>
    fs.readFileSync(path.join(__dirname, relative), "utf8")
const viewBar = read("TabletViewBar.tsx")
const viewBarSass = read("TabletViewBar.sass")
const deviceDialog = read("browse/DeviceDialog.tsx")
const tunerEditor = read("devices/audio-effects/TunerDeviceEditor.tsx")
const tunerSass = read("devices/audio-effects/TunerDeviceEditor.sass")
const devicePanel = read("devices/panel/DevicePanel.tsx")
const devicePanelSass = read("devices/panel/DevicePanel.sass")
const between = (source: string, start: string, end: string): string => {
    const from = source.indexOf(start)
    const to = source.indexOf(end, from)
    expect(from).toBeGreaterThanOrEqual(0)
    expect(to).toBeGreaterThan(from)
    return source.slice(from, to)
}

describe("Play shows the purple options bar, never auto-opens a surface", () => {
    const playHandler = between(viewBar, 'const playPrimary = make("play"', "const soundPrimary")
    it("Play only toggles the options bar", () => {
        expect(playHandler).toContain('playBar.classList.contains("hidden")')
        expect(playHandler).toContain('playBar.classList.remove("hidden")')
        expect(playHandler).not.toContain("lastKeyboardKey)?.click()")
        expect(playHandler).not.toContain("toggleKeyboard")
        expect(playHandler).not.toContain("isSoftwareKeyboardVisible")
    })
    it("options are Keyboard/Pads/Fret/Chords/Sketch/Steps, last-used only marked", () => {
        for (const label of ["♬ Keyboard", "⊞ Pads", "♯ Fret", "♫ Chords", "∿ Sketch", "▦ Steps"]) {
            expect(viewBar).toContain(label)
        }
        expect(viewBar).toContain('classList.toggle("last-used", key === lastKeyboardKey)')
        expect(viewBar).toContain('aria-label", "Play options: Keyboard, Pads, Fret, Chords, Sketch, Steps"')
    })
    it("the options bar is a distinct purple panel", () => {
        const bar = between(viewBarSass, "> div.play-subbar", ".tablet-tuner-card")
        expect(bar).toContain("hsl(275")
        expect(bar).toContain("border-radius")
        expect(bar).toContain("&.last-used:not(.active)")
    })
})

describe("tuner is a small centred card with a big note/cents readout", () => {
    it("card is centred and capped, not a full-width massive strip", () => {
        const card = between(viewBarSass, ".tablet-tuner-card", ".tablet-tuner-editor")
        expect(card).toContain("left: 50%")
        expect(card).toContain("transform: translateX(-50%)")
        expect(card).toContain("width: min(92vw, 36rem)")
        expect(viewBar).not.toContain("min-height:55vh")
        expect(viewBar).not.toContain("max-height:70vh")
        expect(viewBar).toContain('strip.className = "tablet-tuner-card"')
    })
    it("editor shows big note, cents and in-tune status from live state", () => {
        expect(tunerEditor).toContain('className="big-readout"')
        expect(tunerEditor).toContain("MidiKeys.toFullString(Math.round(midi))")
        expect(tunerEditor).toContain("cents")
        expect(tunerEditor).toContain("● In tune")
        expect(tunerEditor).toContain("renderReadout()")
        expect(tunerSass).toContain("font-size: 4.2rem")
        expect(tunerSass).toContain("width: min(86vw, 33rem)")
    })
})

describe("Library typing keyboard only when search is tapped", () => {
    it("no autofocus on touch, desktop keeps focus", () => {
        const tail = between(deviceDialog, "dialog.showModal()", "}\n    }\n}")
        expect(tail).toContain("if (coarsePointer)")
        expect(tail).toContain("active.blur()")
        expect(tail.indexOf("search.focus()")).toBeGreaterThan(tail.indexOf("} else {"))
    })
    it("search is out of the dialog focus order until tapped, then tap focuses it", () => {
        expect(deviceDialog).toContain('searchInput.setAttribute("tabindex", "-1")')
        expect(deviceDialog).toContain('search.addEventListener("pointerdown"')
        expect(deviceDialog).toContain('search.addEventListener("click", () => searchInput.focus())')
        expect(deviceDialog).toContain("Tap to search by feel")
    })
    it("choosing a sound, tag or feel chip puts the keyboard away", () => {
        expect(deviceDialog).toContain("blurSearch(); choose(entry)")
        expect(deviceDialog).toContain("blurSearch(); tagName.setValue(name)")
        expect(deviceDialog).toContain("blurSearch()\n                                    searchText.setValue")
    })
})

describe("instrument windows: clean-room hero, presets, big controls", () => {
    const plugin = between(devicePanel, "const openWindow", "openButton.onclick")
    it("hero visual per family, no copied branding", () => {
        for (const family of ["hero-piano", "hero-drums", "hero-bass", "hero-synth"]) {
            expect(devicePanelSass).toContain(`&.${family}`)
        }
        expect(plugin).toContain("kit-piece")
        expect(plugin).toContain("piano-keys")
        expect(plugin).toContain("bass-knob")
        expect(plugin.toLowerCase()).not.toContain("keyscape")
        expect(plugin.toLowerCase()).not.toContain("addictive")
        expect(plugin.toLowerCase()).not.toContain("uad")
    })
    it("preset browser has search, chips, prev/next and A/B plain", () => {
        expect(plugin).toContain("plugin-preset-bar")
        expect(plugin).toContain("Previous preset")
        expect(plugin).toContain("Next preset")
        expect(plugin).toContain("Tap to search presets…")
        expect(plugin).toContain('preset: "Init"')
        expect(plugin).toContain('"tablet-preset"')
    })
    it("big labelled controls with values; mic/wood only for piano", () => {
        expect(plugin).toContain("plugin-control-value")
        expect(plugin).toContain("plugin-control-slider")
        expect(devicePanelSass).toContain("height: 2.8rem")
        expect(plugin).toContain('if (family === "piano")')
        expect(plugin).toContain("Mic position")
        expect(plugin).toContain('name !== "Pedal"')
    })
    it("window is centred and capped, drag converts to absolute position", () => {
        const win = between(devicePanelSass, ".tablet-plugin-window", ".plugin-head")
        expect(win).toContain("left: 50%")
        expect(win).toContain("width: min(94vw, 66rem)")
        expect(plugin).toContain('win.style.transform = "none"')
    })
})
