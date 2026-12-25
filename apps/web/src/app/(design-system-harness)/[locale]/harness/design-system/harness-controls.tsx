import { Plus, Settings2 } from "lucide-react";
import { Button, Field, IconButton, Input, Select, Tabs } from "../../../../../components/ui";
import type { HarnessCopy } from "./harness-copy";

export function HarnessControls({ copy }: { readonly copy: HarnessCopy }) {
  const { buttons, fields, tabs } = copy;
  return (
    <>
      <section aria-labelledby="buttons-heading" className="flex flex-col gap-3">
        <h2 id="buttons-heading" className="text-h2 font-bold">
          {buttons.heading}
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button>{buttons.primary}</Button>
          <Button variant="secondary">{buttons.secondary}</Button>
          <Button variant="ghost">{buttons.ghost}</Button>
          <Button variant="danger">{buttons.danger}</Button>
          <Button disabled>{buttons.disabled}</Button>
          <Button loading loadingLabel={buttons.saving}>
            {buttons.save}
          </Button>
          <IconButton label={buttons.addItem} icon={<Plus className="size-5" />} />
          <IconButton
            label={buttons.settings}
            icon={<Settings2 className="size-5" />}
            variant="primary"
          />
        </div>
      </section>

      <section aria-labelledby="forms-heading" className="grid gap-4 md:grid-cols-2">
        <h2 id="forms-heading" className="text-h2 font-bold md:col-span-2">
          {fields.heading}
        </h2>
        <Field
          id="harness-name"
          label={fields.projectName}
          description={fields.projectDescription}
          required
        >
          <Input placeholder={fields.projectPlaceholder} />
        </Field>
        <Field id="harness-email" label={fields.email} error={fields.emailError}>
          <Input type="email" defaultValue={fields.emailInvalidValue} />
        </Field>
        <Field id="harness-select" label={fields.format} description={fields.formatDescription}>
          <Select defaultValue="mp4">
            <option value="mp4">MP4</option>
            <option value="webm">WebM</option>
            <option value="wav">WAV</option>
          </Select>
        </Field>
        <Field id="harness-disabled" label={fields.locked} disabled>
          <Input defaultValue={fields.lockedValue} />
        </Field>
      </section>

      <section aria-labelledby="tabs-heading" className="flex flex-col gap-3">
        <h2 id="tabs-heading" className="text-h2 font-bold">
          {tabs.heading}
        </h2>
        <Tabs
          label={tabs.label}
          defaultValue="overview"
          items={[
            { value: "overview", label: tabs.overview, content: tabs.overviewContent },
            { value: "details", label: tabs.details, content: tabs.detailsContent },
            {
              value: "disabled",
              label: tabs.disabled,
              content: tabs.disabledContent,
              disabled: true,
            },
          ]}
        />
      </section>
    </>
  );
}
