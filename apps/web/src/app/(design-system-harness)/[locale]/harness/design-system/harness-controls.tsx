import { Plus, Settings2 } from "lucide-react";
import { Button, Field, IconButton, Input, Select, Tabs } from "../../../../../components/ui";

export function HarnessControls({ isArabic }: { readonly isArabic: boolean }) {
  return (
    <>
      <section aria-labelledby="buttons-heading" className="flex flex-col gap-3">
        <h2 id="buttons-heading" className="text-h2 font-bold">
          {isArabic ? "الأزرار" : "Buttons"}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>Primary action</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Delete</Button>
          <Button disabled>Disabled</Button>
          <Button loading loadingLabel="Saving…">
            Save
          </Button>
          <IconButton label="Add item" icon={<Plus className="size-5" />} />
          <IconButton label="Settings" icon={<Settings2 className="size-5" />} variant="primary" />
        </div>
      </section>

      <section aria-labelledby="forms-heading" className="grid gap-4 md:grid-cols-2">
        <h2 id="forms-heading" className="text-h2 font-bold md:col-span-2">
          {isArabic ? "الحقول" : "Fields"}
        </h2>
        <Field
          id="harness-name"
          label="Project name"
          description="Shown only on this device."
          required
        >
          <Input placeholder="Cairo cut" />
        </Field>
        <Field id="harness-email" label="Email" error="Enter a valid email address.">
          <Input type="email" defaultValue="not-an-email" />
        </Field>
        <Field id="harness-select" label="Format" description="Output format for the export.">
          <Select defaultValue="mp4">
            <option value="mp4">MP4</option>
            <option value="webm">WebM</option>
            <option value="wav">WAV</option>
          </Select>
        </Field>
        <Field id="harness-disabled" label="Locked field" disabled>
          <Input defaultValue="Locked" />
        </Field>
      </section>

      <section aria-labelledby="tabs-heading" className="flex flex-col gap-3">
        <h2 id="tabs-heading" className="text-h2 font-bold">
          {isArabic ? "التبويبات" : "Tabs"}
        </h2>
        <Tabs
          label="Project sections"
          defaultValue="overview"
          items={[
            { value: "overview", label: "Overview", content: "Overview panel content." },
            { value: "details", label: "Details", content: "Details panel content." },
            { value: "disabled", label: "Disabled", content: "Hidden", disabled: true },
          ]}
        />
      </section>
    </>
  );
}
