// White grid lines on the dark forest lanes: bars strongest, beats clear, subdivisions faint but visible.
export namespace TimelineGrid {
    export type Line = {readonly color: string, readonly width: number}

    export const line = (isBar: boolean, isBeat: boolean): Line => isBar
        ? {color: "rgba(255, 255, 255, 0.55)", width: 2}
        : isBeat
            ? {color: "rgba(255, 255, 255, 0.30)", width: 1}
            : {color: "rgba(255, 255, 255, 0.16)", width: 1}

    export const snapLine = (isSnap: boolean): Line => isSnap
        ? {color: "rgba(255, 255, 255, 0.62)", width: 2}
        : {color: "rgba(255, 255, 255, 0.34)", width: 1}
}
