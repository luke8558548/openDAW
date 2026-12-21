import css from "./TemplateCards.sass?inline"
import {EmptyExec, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {SongTemplates} from "@/ui/dashboard/SongTemplates"

const className = Html.adoptStyleSheet(css, "TemplateCards")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const TemplateCards = ({service}: Construct) => (
    <div className={className}>
        <div className="heading">Starting points - pick one, make it yours</div>
        <div className="cards">
            {SongTemplates.All.map(template => (
                <button className="card" onclick={() => SongTemplates.run(service, template).catch(EmptyExec)}>
                    <span className="name">{template.name}</span>
                    <span className="brief">{template.brief}</span>
                    <span className="meta">{`${template.bpm} BPM · ${template.keyLabel} · Piano / Synth / Drums · autosaves`}</span>
                </button>
            ))}
        </div>
    </div>
)
