import css from "./PianoRoll.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, Frag} from "@opendaw/lib-jsx"
import {PianoRollLayout} from "@/ui/PianoRollLayout"
import {NoteShortcuts} from "@/ui/shortcuts/SoftwareMIDIShortcuts"
import {Lifecycle} from "@opendaw/lib-std"

const className = Html.adoptStyleSheet(css, "PianoRoll")

type Construct = {
    lifecycle: Lifecycle
    pianoLayout: PianoRollLayout
}

export const PianoRoll = ({lifecycle, pianoLayout}: Construct): SVGElement => {
    const {sizes: {whiteKeys, blackKeys}} = pianoLayout
    // Tablet DAW fork: touch keyboard has more keys than computer-key shortcuts (18);
    // label those with note names instead of crashing on a missing shortcut.
    const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches
    const fontSize = coarsePointer ? "15px" : "8px"
    const noteNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    const labelOf = (key: number): string => coarsePointer || key >= NoteShortcuts.length
        ? noteNames[key % 12] : NoteShortcuts[key].shortcut.format().join("")
    return (
        <svg classList={className}
             viewBox={`0.5 0 ${pianoLayout.whiteKeys.length * whiteKeys.width - 1} ${(whiteKeys.height)}`}
             width="320px">
            {pianoLayout.whiteKeys.map(({key, x}) => {
                const noteShortcut = NoteShortcuts[key]
                return (
                    <Frag>
                        <rect classList="white" data-key={key} x={x + 0.5} y={0} rx={1} ry={1}
                              width={whiteKeys.width - 1} height={whiteKeys.height}/>
                        <text x={(x + whiteKeys.width / 2).toString()}
                              y={(whiteKeys.height - 8).toString()}
                              fill="black"
                              font-size={fontSize}
                              text-anchor="middle"
                              dominant-baseline="alphabetic"
                              onInit={element => {
                                  if (!coarsePointer && noteShortcut) {
                                      lifecycle.own(noteShortcut.shortcut.subscribe(() =>
                                          element.textContent = labelOf(key)))
                                  }
                              }}>
                            {labelOf(key)}
                        </text>
                    </Frag>
                )
            })}
            {pianoLayout.blackKeys.map(({key, x}) => {
                const noteShortcut = NoteShortcuts[key]
                return (
                    <Frag>
                        <rect classList="black" data-key={key} x={x} y={-2} rx={1} ry={1}
                              width={blackKeys.width} height={blackKeys.height}/>
                        <text classList="black" x={(x + blackKeys.width / 2).toString()}
                              y={(blackKeys.height - 8).toString()}
                              fill="white"
                              font-size={fontSize}
                              text-anchor="middle"
                              dominant-baseline="alphabetic"
                              onInit={element => {
                                  if (!coarsePointer && noteShortcut) {
                                      lifecycle.own(noteShortcut.shortcut.subscribe(() =>
                                          element.textContent = labelOf(key)))
                                  }
                              }}>
                            {labelOf(key)}
                        </text>
                    </Frag>
                )
            })}
        </svg>
    )
}