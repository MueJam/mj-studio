import { cx } from "../cx";
import { Icon } from "./icon";

export interface FaqListItem {
  readonly question: string;
  readonly answer: string;
}

export interface FaqListProps {
  readonly items: readonly FaqListItem[];
  readonly groupName: string;
  readonly className?: string;
}

export function FaqList({ items, groupName, className }: FaqListProps) {
  return (
    <div className={cx(["faq-list", className])}>
      {items.map((item, index) => (
        <details key={item.question} className="faq-item" name={groupName} open={index === 0}>
          <summary className="faq-item__summary">
            <span className="faq-item__question">{item.question}</span>
            <span className="faq-item__icon" aria-hidden="true">
              <Icon name="plus" size={20} />
            </span>
          </summary>
          <div className="faq-item__body">
            <p>{item.answer}</p>
          </div>
        </details>
      ))}
    </div>
  );
}

export default FaqList;
