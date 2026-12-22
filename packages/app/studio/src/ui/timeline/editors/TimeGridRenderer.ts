import {Snapping} from "@/ui/timeline/Snapping.ts"
import {TimeGrid, TimelineRange} from "@opendaw/studio-core"
import {SignatureTrackAdapter} from "@opendaw/studio-adapters"
import {TimelineGrid} from "@/ui/timeline/TimelineGrid"

export const renderTimeGrid = (context: CanvasRenderingContext2D,
                               signatureTrack: SignatureTrackAdapter,
                               range: TimelineRange,
                               snapping: Snapping,
                               top: number,
                               bottom: number) => {
    const snapValue = snapping.value(0)
    TimeGrid.fragment(signatureTrack, range, ({pulse}) => {
        const x = Math.floor(range.unitToX(pulse) * devicePixelRatio)
        const line = TimelineGrid.snapLine(pulse % snapValue === 0)
        context.fillStyle = line.color
        context.fillRect(x, top, line.width * devicePixelRatio, bottom - top)
    }, {minLength: 16, snapInterval: snapValue})
}