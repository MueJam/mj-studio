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
import type { HarnessCopy } from "./harness-copy";

export function HarnessContent({ copy }: { readonly copy: HarnessCopy }) {
  const content = copy.content;
  return (
    <section aria-labelledby="content-heading" className="flex flex-col gap-4">
      <h2 id="content-heading" className="text-h2 font-bold">
        {content.heading}
      </h2>
      <div className="flex flex-wrap gap-2">
        <Badge tone="info">{content.badgeInfo}</Badge>
        <Badge tone="success">{content.badgeSuccess}</Badge>
        <Badge tone="warning">{content.badgeWarning}</Badge>
        <Badge tone="error">{content.badgeError}</Badge>
        <Badge tone="offline">{content.badgeOffline}</Badge>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Notice tone="info" title={content.infoTitle}>
          {content.infoBody}
        </Notice>
        <Notice tone="success" title={content.successTitle}>
          {content.successBody}
        </Notice>
        <Notice tone="warning" title={content.warningTitle}>
          {content.warningBody}
        </Notice>
        <Notice tone="error" title={content.errorTitle}>
          {content.errorBody}
        </Notice>
        <Notice tone="offline" title={content.offlineTitle}>
          {content.offlineBody}
        </Notice>
      </div>
      <Accordion
        label={content.accordionLabel}
        items={[
          {
            id: "one",
            title: content.accordionFirstTitle,
            content: content.accordionFirstBody,
          },
          {
            id: "two",
            title: content.accordionSecondTitle,
            content: content.accordionSecondBody,
          },
          {
            id: "disabled",
            title: content.accordionDisabledTitle,
            content: content.accordionDisabledBody,
            disabled: true,
          },
        ]}
      />
      <Table>
        <TableCaption>{content.tableCaption}</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead>{content.tableProject}</TableHead>
            <TableHead>{content.tableStatus}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>{content.tableRowProject}</TableCell>
            <TableCell>{content.tableRowStatus}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
      <div className="grid gap-4 md:grid-cols-2">
        <Progress label={content.progressExport} value={62} valueLabel="62%" />
        <Progress
          label={content.progressPreparing}
          value={null}
          valueLabel={content.progressWorking}
        />
      </div>
      <Skeleton lines={3} />
      <div className="grid gap-3 md:grid-cols-3">
        <EmptyState
          headingLevel="h3"
          title={content.emptyTitle}
          description={content.emptyDescription}
          action={<Button>{content.newProject}</Button>}
        />
        <ErrorState
          headingLevel="h3"
          title={content.loadErrorTitle}
          description={content.loadErrorDescription}
          action={<Button variant="secondary">{content.retry}</Button>}
        />
        <OfflineState
          headingLevel="h3"
          title={content.offlineStateTitle}
          description={content.offlineStateDescription}
        />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <MediaFrame
          aspect="16/9"
          label={content.mediaReadyLabel}
          caption={content.mediaReadyCaption}
        >
          <img src="/icon.svg" alt={content.mediaAlt} width={64} height={64} />
        </MediaFrame>
        <MediaFrame aspect="16/9" state="loading" label={content.mediaLoadingLabel} />
        <MediaFrame
          aspect="16/9"
          state="error"
          label={content.mediaErrorLabel}
          fallback={content.mediaErrorFallback}
        />
        <MediaFrame
          aspect="16/9"
          state="empty"
          label={content.mediaEmptyLabel}
          fallback={content.mediaEmptyFallback}
        />
      </div>
    </section>
  );
}
