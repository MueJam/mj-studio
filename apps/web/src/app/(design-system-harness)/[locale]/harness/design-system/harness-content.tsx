import {
  Accordion,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  MediaFrame,
  Notice,
  OfflineState,
  Progress,
  Skeleton,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../../../components/ui";

export function HarnessContent({ isArabic }: { readonly isArabic: boolean }) {
  return (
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
        label="FAQ"
        items={[
          { id: "one", title: "First section", content: "First panel content." },
          { id: "two", title: "Second section", content: "Second panel content." },
          { id: "disabled", title: "Disabled section", content: "Unavailable", disabled: true },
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
        <OfflineState title="You are offline" description="Local edits will stay on this device." />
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
  );
}
