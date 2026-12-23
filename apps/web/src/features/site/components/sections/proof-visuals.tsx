import { ArtPlate, Icon } from "@muejam/ui";
import { ART } from "../../data/art";
import ProofPublishFrames from "./proof-publish-frames";

export default function ProofVisual({ rowId }: { readonly rowId: string }) {
  return (
    <div className="proof__visual">
      {rowId === "cut" && (
        <div
          className="mock on-dark"
          role="img"
          aria-label="Illustrative preview: a transcript where two pauses are struck out as removed, shortening the rough cut from thirteen and a half seconds to nine and a half seconds."
        >
          <div className="mock__inner" aria-hidden="true">
            <div className="mock__top">
              <span className="mock__label">Transcript · rough cut</span>
              <span className="mock__badge mock__badge--add">−4.0s</span>
            </div>
            <div className="mock__transcript">
              <p>The best videos don't start with a perfect take.</p>
              <p className="mock__gap">
                <span>−</span> 2.2s pause · removed
              </p>
              <p>They start with a rough cut that respects your time.</p>
              <p className="mock__gap">
                <span>−</span> 1.8s pause · removed
              </p>
              <p>Then the story has room to move.</p>
            </div>
            <div className="mock__strip">
              <span className="mock__seg" data-w="26" />
              <span className="mock__seg mock__seg--gap" data-w="14" />
              <span className="mock__seg" data-w="30" />
              <span className="mock__seg mock__seg--gap" data-w="10" />
              <span className="mock__seg" data-w="20" />
            </div>
          </div>
        </div>
      )}

      {rowId === "direct" && (
        <div
          className="mock on-dark"
          role="img"
          aria-label="Illustrative preview: a proposed edit that removes two pauses for four seconds shorter and adds three caption beats, waiting for Apply or Discard."
        >
          <div className="mock__inner" aria-hidden="true">
            <div className="mock__top">
              <span className="mock__label">Proposed edit</span>
              <span className="mock__time">0:13.5 → 0:09.5</span>
            </div>
            <div className="mock__diff-row mock__diff-row--remove">
              <span className="mock__sign">−</span>
              <span>
                <strong>Trim dead air</strong>
                <small>2 pauses · 4.0s shorter</small>
              </span>
            </div>
            <div className="mock__diff-row mock__diff-row--add">
              <span className="mock__sign">+</span>
              <span>
                <strong>Add 3 caption beats</strong>
                <small>Clean, readable captions for every take</small>
              </span>
            </div>
            <div className="mock__diff-row mock__diff-row--keep">
              <span className="mock__sign mock__sign--keep">
                <Icon name="check" size={14} />
              </span>
              <span>
                <strong>Keep every take</strong>
                <small>Nothing is deleted for good</small>
              </span>
            </div>
            <div className="mock__foot">
              <span className="mock__btn">Apply edit</span>
              <span className="mock__btn mock__btn--ghost">Discard</span>
            </div>
          </div>
        </div>
      )}

      {rowId === "style" && (
        <div className="proof-style">
          <ArtPlate
            src={ART.dancer}
            alt="Textured woodcut-style painting of a dancer in flowing green and cream robes against blocks of mustard, brick red and teal."
            shape="rounded"
            index="Look 02"
            caption="Fast Shorts · saved recipe"
            sizes="(max-width: 920px) 82vw, 27rem"
          />
          {/* biome-ignore lint/a11y/useSemanticElements: visual example chips group, not a form field */}
          <div className="proof-style__chips" role="group" aria-label="Example recipe settings">
            <span className="badge badge--cobalt">Pace · Tight</span>
            <span className="badge badge--warm">Captions · Bold</span>
            <span className="badge badge--warm">Ducking · −12 dB</span>
            <span className="badge badge--warm">Accent · Amber</span>
            <span className="badge badge--warm">9:16 safe</span>
          </div>
        </div>
      )}

      {rowId === "publish" && <ProofPublishFrames />}
    </div>
  );
}
