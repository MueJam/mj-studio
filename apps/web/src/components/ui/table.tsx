import type {
  HTMLAttributes,
  ReactNode,
  TableHTMLAttributes,
  TdHTMLAttributes,
  ThHTMLAttributes,
} from "react";
import { cx } from "../../lib/cx";

export interface TableProps extends TableHTMLAttributes<HTMLTableElement> {
  readonly wrapperClassName?: string;
  readonly children: ReactNode;
}

export function Table({ wrapperClassName, className, children, ...rest }: TableProps) {
  return (
    <div className={cx("w-full overflow-x-auto", wrapperClassName)}>
      <table
        {...rest}
        className={cx("w-full border-collapse text-start text-small text-ink", className)}
      >
        {children}
      </table>
    </div>
  );
}

export function TableCaption({ className, ...rest }: HTMLAttributes<HTMLTableCaptionElement>) {
  return (
    <caption {...rest} className={cx("pb-2 text-start text-small text-ink-muted", className)} />
  );
}

export function TableHeader({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...rest} className={cx("border-b-2 border-border", className)} />;
}

export function TableBody({ className, ...rest }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...rest} className={className} />;
}

export function TableRow({ className, ...rest }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr {...rest} className={cx("border-b border-border-subtle", className)} />;
}

export function TableHead({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      scope={rest.scope ?? "col"}
      {...rest}
      className={cx("min-h-11 px-3 py-3 text-start font-semibold text-ink", className)}
    />
  );
}

export function TableCell({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td {...rest} className={cx("px-3 py-3 align-top text-start text-ink", className)} />;
}
