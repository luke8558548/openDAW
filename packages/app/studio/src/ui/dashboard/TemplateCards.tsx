import css from "./TemplateCards.sass?inline"
import {EmptyExec, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {SongTemplates} from "@/ui/dashboard/SongTemplates"
import {TabletBehaviour} from "@/ui/TabletBehaviour"

const className = Html.adoptStyleSheet(css, "TemplateCards")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TemplateCards = ({service}: Construct) => (
    <div className={className}>
        <div className="tape-reels" aria-hidden="true"><span className="reel"/><span className="tape-line"/><span className="reel"/></div>
        <div className="heading">Tap a card to start making music</div>
        <div className="sub">Each card makes a song for you and opens the keyboard or drum pads, ready to play. No setup needed.</div>
        <div className="cards">
            {SongTemplates.All.map((template, index) => (
                <button className={index < 2 ? "card featured" : "card"}
                        onInit={card => card.style.setProperty("--accent", `${TabletBehaviour.startAccents[index % 6]}`)}
                        onclick={() => SongTemplates.run(service, template).catch(EmptyExec)}>
                    <span className="name">{template.name}</span>
                    <span className="brief">{template.brief}</span>
                    <span className="meta">{`${template.bpm} BPM · ${template.keyLabel}`}</span>
                    <span className="play">{`▶ ${TabletBehaviour.startPlan(template.focus).action}`}</span>
                </button>
            ))}
        </div>
    </div>
)
