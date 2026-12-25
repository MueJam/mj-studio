import { Badge, Button, Field, Input, Notice } from "../../../../../components/ui";

export function HarnessDarkScope({ isArabic }: { readonly isArabic: boolean }) {
  return (
    <section
      data-surface="studio"
      data-theme="dark"
      aria-labelledby="dark-heading"
      className="flex flex-col gap-3 rounded-sm bg-paper p-4 text-ink"
    >
      <h2 id="dark-heading" className="text-h2 font-bold">
        {isArabic ? "نطاق الاستوديو الداكن" : "Dark Studio scope"}
      </h2>
      <div className="flex flex-wrap gap-3">
        <Button>Primary action</Button>
        <Button variant="secondary">Secondary</Button>
        <Badge tone="success">Live</Badge>
        <Badge tone="error">Error</Badge>
      </div>
      <Field id="harness-dark-name" label="Project name" error="Required field.">
        <Input defaultValue="" />
      </Field>
      <Notice tone="offline" title="Offline">
        Reconnect to sync changes.
      </Notice>
    </section>
  );
}
