import {Snapping} from "@/ui/timeline/Snapping.ts"
import {TimeGrid, TimelineRange} from "@opendaw/studio-core"
import {SignatureTrackAdapter} from "@opendaw/studio-adapters"

const SnapColor = "rgba(255, 255, 255, 0.62)"
const SubSnapColor = "rgba(210, 210, 210, 0.30)"

export const renderTimeGrid = (context: CanvasRenderingContext2D,
                               signatureTrack: SignatureTrackAdapter,
                               range: TimelineRange,
                               snapping: Snapping,
                               top: number,
                               bottom: number) => {
    const snapValue = snapping.value(0)
    TimeGrid.fragment(signatureTrack, range, ({pulse}) => {
        const x = Math.floor(range.unitToX(pulse) * devicePixelRatio)
        context.fillStyle = pulse % snapValue === 0 ? SnapColor : SubSnapColor
        context.fillRect(x, top, (pulse % snapValue === 0 ? 2 : 1) * devicePixelRatio, bottom - top)
    }, {minLength: 16, snapInterval: snapValue})
}