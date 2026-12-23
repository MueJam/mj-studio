import type { RefObject } from "react";
import { DEMO_COPY, type DiffItemCopy, fillTemplate, formatSeconds } from "../../data/demo";
import {
  RAW_DURATION_SEC,
  SAVED_DURATION_SEC,
  TIGHTENED_DURATION_SEC,
} from "../../lib/demo-machine";
import { formatTimecode } from "../../lib/format";
import { CheckIcon } from "./demo-icons";

export function PanelHead({
  title,
  headingRef,
}: {
  title: string;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <header className="cutroom__panel-head">
      <h3 ref={headingRef} tabIndex={-1} className="cutroom__panel-title">
        {title}
      </h3>
    </header>
  );
}

export function Ledger() {
  const { diff } = DEMO_COPY;
  const savedText = formatSeconds(SAVED_DURATION_SEC);
  return (
    // biome-ignore lint/a11y/useSemanticElements: read-only duration comparison, not a form fieldset
    <div className="cutroom__ledger" role="group" aria-label={diff.ledgerLabel}>
      <div className="cutroom__ledger-col">
        <span>{diff.durationBeforeLabel}</span>
        <strong>{formatTimecode(RAW_DURATION_SEC)}</strong>
      </div>
      <span className="cutroom__ledger-arrow" aria-hidden="true">
        →
      </span>
      <div className="cutroom__ledger-col">
        <span>{diff.durationAfterLabel}</span>
        <strong>{formatTimecode(TIGHTENED_DURATION_SEC)}</strong>
      </div>
      <span className="cutroom__ledger-saved">
        {fillTemplate(diff.durationSavedLabel, { seconds: savedText })}
      </span>
    </div>
  );
}

export function DiffList({ items, applied }: { items: DiffItemCopy[]; applied?: boolean }) {
  return (
    <ul className="cutroom__diff-list">
      {items.map((item) => (
        <li key={item.id} className={`cutroom__diff-item cutroom__diff-item--${item.tone}`}>
          <span className="cutroom__diff-sign" aria-hidden="true">
            {applied ? <CheckIcon size={16} /> : item.sign}
          </span>
          <span className="cutroom__diff-text">
            <strong>{item.label}</strong>
            <span>{item.detail}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
