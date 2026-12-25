import { Badge, Button, Field, Input, Notice } from "../../../../../components/ui";
import type { HarnessCopy } from "./harness-copy";

export function HarnessDarkScope({ copy }: { readonly copy: HarnessCopy }) {
  const dark = copy.dark;
  return (
    <section
      data-surface="studio"
      data-theme="dark"
      aria-labelledby="dark-heading"
      className="flex flex-col gap-3 rounded-sm bg-paper p-4 text-ink"
    >
      <h2 id="dark-heading" className="text-h2 font-bold">
        {dark.heading}
      </h2>
      <div className="flex flex-wrap gap-3">
        <Button>{dark.primary}</Button>
        <Button variant="secondary">{dark.secondary}</Button>
        <Badge tone="success">{dark.live}</Badge>
        <Badge tone="error">{dark.error}</Badge>
      </div>
      <Field id="harness-dark-name" label={dark.projectName} error={dark.projectError}>
        <Input defaultValue="" />
      </Field>
      <Notice tone="offline" title={dark.offlineTitle}>
        {dark.offlineBody}
      </Notice>
    </section>
  );
}
