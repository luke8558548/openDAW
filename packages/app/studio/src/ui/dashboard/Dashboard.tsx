import css from "./Dashboard.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {Html} from "@opendaw/lib-dom"
import {Resources} from "@/ui/dashboard/Resources"
import {IntroTiles} from "@/ui/dashboard/IntroTiles"
import {ActionButtons} from "@/ui/dashboard/ActionButtons"
import {TemplateCards} from "@/ui/dashboard/TemplateCards"
import {Backup} from "@/ui/dashboard/Backup"
import {Sponsors} from "@/ui/dashboard/Sponsors"
import {Contributors} from "@/ui/dashboard/Contributors"
import {SampleProviders} from "@/ui/dashboard/SampleProviders"
import {HelpFeedback} from "@/ui/dashboard/HelpFeedback"
import {Links} from "@/ui/dashboard/Links"
import {ScrollFade} from "@/ui/components/ScrollFade"

const className = Html.adoptStyleSheet(css, "Dashboard")

// Tablet DAW fork: clean start on touch, New Project and your songs only, no community clutter
const coarsePointer = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const Dashboard = ({lifecycle, service}: Construct) => (
    <div className={className}>
        <div className="scroll" onInit={scroll => ScrollFade.install(lifecycle, scroll)}>
            <div className="intro">
                <header className="hero">
                    <h1>{coarsePointer ? "Prosody Touch" : "Prosody Touch"}</h1>
                    <div className="tagline">{coarsePointer ? "Botanical Analog Tablet Studio · Syncs with Prosody Studio & Stage" : "Prosody Tablet & Web Studio"}</div>
                </header>
                <ActionButtons lifecycle={lifecycle} service={service}/>
                {coarsePointer && <TemplateCards lifecycle={lifecycle} service={service}/>}
            </div>
            <div className="main">
                <div className="panel">
                    <Resources lifecycle={lifecycle} service={service}/>
                </div>
                {!coarsePointer && (
                    <div className="rail">
                        <div className="column">
                            <HelpFeedback/>
                            <Backup service={service}/>
                        </div>
                        <div className="column">
                            <Links/>
                            <SampleProviders/>
                        </div>
                        <div className="column">
                            <Sponsors/>
                            <Contributors/>
                        </div>
                    </div>
                )}
            </div>
            {!coarsePointer && <IntroTiles/>}
        </div>
    </div>
)