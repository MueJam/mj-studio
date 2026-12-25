"use client";

import { Plus, Settings2 } from "lucide-react";
import { useState } from "react";
import {
  Accordion,
  Badge,
  Button,
  Dialog,
  DirectionProvider,
  EmptyState,
  ErrorState,
  Field,
  IconButton,
  Input,
  MediaFrame,
  Menu,
  Notice,
  OfflineState,
  Progress,
  Select,
  Sheet,
  Skeleton,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tabs,
  Toast,
  ToastRegion,
  Tooltip,
} from "../../../../../components/ui";

export interface DesignSystemHarnessProps {
  readonly locale: "ar" | "en";
  readonly dir: "rtl" | "ltr";
}

export function DesignSystemHarness({ locale, dir }: DesignSystemHarnessProps) {
  const [toastOpen, setToastOpen] = useState(false);
  const isArabic = locale === "ar";
  return (
    <DirectionProvider direction={dir}>
      <main
        data-testid="design-system-harness"
        className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-4 py-8"
      >
        <header className="flex flex-col gap-2 border-b-2 border-border pb-4">
          <h1 className="text-h1 font-bold">
            {isArabic ? "نظام تصميم الطباعة القاهرية" : "Cairo Print design system"}
          </h1>
          <p className="text-lead text-ink-muted">
            {isArabic
              ? "مرجع المكوّنات والحالات واللغة العربية والإنجليزية."
              : "Component, state, RTL/LTR and accessibility harness."}
          </p>
          <p className="text-label font-mono uppercase tracking-wide text-cairo-blue">
            Alexandria · JetBrains Mono · {locale.toUpperCase()}
          </p>
        </header>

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
            <IconButton
              label="Settings"
              icon={<Settings2 className="size-5" />}
              variant="primary"
            />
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
            dir={dir}
            label="Project sections"
            defaultValue="overview"
            items={[
              { value: "overview", label: "Overview", content: "Overview panel content." },
              { value: "details", label: "Details", content: "Details panel content." },
              { value: "disabled", label: "Disabled", content: "Hidden", disabled: true },
            ]}
          />
        </section>

        <section aria-labelledby="overlays-heading" className="flex flex-col gap-3">
          <h2 id="overlays-heading" className="text-h2 font-bold">
            {isArabic ? "الطبقات" : "Overlays"}
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <Dialog
              trigger="Open dialog"
              title="Dialog title"
              description="Dialog description"
              footer={
                <>
                  <Button variant="secondary">Cancel</Button>
                  <Button>Confirm</Button>
                </>
              }
            >
              Dialog body content.
            </Dialog>
            <Sheet trigger="Open sheet" title="Sheet title" side="inline-end">
              Sheet body content.
            </Sheet>
            <Sheet trigger="Bottom sheet" title="Bottom sheet" side="bottom">
              Bottom sheet content.
            </Sheet>
            <Menu
              trigger="Open menu"
              label="Actions"
              items={[
                { id: "rename", label: "Rename" },
                { id: "duplicate", label: "Duplicate" },
                { id: "delete", label: "Delete", destructive: true },
              ]}
            />
            <Tooltip content="Tooltip detail">
              <IconButton label="Tooltip target" icon={<Plus className="size-5" />} />
            </Tooltip>
            <Button variant="secondary" onClick={() => setToastOpen(true)}>
              Show toast
            </Button>
            <ToastRegion label="Notifications">
              {toastOpen ? (
                <Toast title="Saved" tone="success" onDismiss={() => setToastOpen(false)}>
                  Changes are stored on this device.
                </Toast>
              ) : null}
            </ToastRegion>
          </div>
        </section>

        <section aria-labelledby="content-heading" className="flex flex-col gap-4">
          <h2 id="content-heading" className="text-h2 font-bold">
            {isArabic ? "المحتوى والحالات" : "Content and states"}
          </h2>
          <div className="flex flex-wrap gap-2">
            <Badge tone="info">Info</Badge>
            <Badge tone="success">Live</Badge>
            <Badge tone="warning">Beta</Badge>
            <Badge tone="error">Error</Badge>
            <Badge tone="offline">Offline</Badge>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <Notice tone="info" title="Info notice">
              Informational message.
            </Notice>
            <Notice tone="success" title="Success notice">
              Saved successfully.
            </Notice>
            <Notice tone="warning" title="Warning notice">
              Check the export settings.
            </Notice>
            <Notice tone="error" title="Error notice">
              Could not save changes.
            </Notice>
            <Notice tone="offline" title="Offline notice">
              Reconnect to sync.
            </Notice>
          </div>
          <Accordion
            items={[
              { id: "one", title: "First section", content: "First panel content." },
              { id: "two", title: "Second section", content: "Second panel content." },
            ]}
          />
          <Table>
            <TableCaption>Recent projects</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Project</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>Cairo cut</TableCell>
                <TableCell>Draft</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          <div className="grid gap-4 md:grid-cols-2">
            <Progress label="Export progress" value={62} valueLabel="62%" />
            <Progress label="Preparing media" value={null} valueLabel="Working…" />
          </div>
          <Skeleton lines={3} />
          <div className="grid gap-3 md:grid-cols-3">
            <EmptyState
              title="No projects yet"
              description="Create a project to start editing."
              action={<Button>New project</Button>}
            />
            <ErrorState
              title="Could not load"
              description="Check your connection and try again."
              action={<Button variant="secondary">Retry</Button>}
            />
            <OfflineState
              title="You are offline"
              description="Local edits will stay on this device."
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <MediaFrame aspect="16/9" label="Ready media preview" caption="16:9 media frame">
              <img src="/icon.svg" alt="Muejam mark" width={64} height={64} />
            </MediaFrame>
            <MediaFrame aspect="16/9" state="loading" label="Loading media preview" />
            <MediaFrame aspect="16/9" state="error" label="Failed media preview" />
            <MediaFrame aspect="16/9" state="empty" label="Empty media preview" />
          </div>
        </section>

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
      </main>
    </DirectionProvider>
  );
}
