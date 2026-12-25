import type { Locale } from "../../../../lib/locale";

export type StudioExtraPanelId =
  | "voice"
  | "director"
  | "ai-gen"
  | "motion"
  | "captions"
  | "transitions"
  | "thumbnail";

export type StudioModalId = "template" | "youtube" | "credits" | "export" | "diff";

export interface StudioExtraPanelCopy {
  readonly tab: string;
  readonly title: string;
  readonly statusBadge: string;
  readonly description: string;
  readonly note: string;
}

export interface StudioCopy {
  readonly locale: Locale;
  readonly chrome: {
    readonly workspaceLabel: string;
    readonly railLabel: string;
    readonly mediaLibraryLabel: string;
    readonly inspectorLabel: string;
    readonly timelineLabel: string;
    readonly stageLabel: string;
    readonly programLabel: string;
    readonly fullscreenEnter: string;
    readonly fullscreenExit: string;
    readonly fullscreenUnavailable: string;
    readonly close: string;
    readonly loading: string;
    readonly themeLight: string;
    readonly themeDark: string;
    readonly shortcutsOn: string;
    readonly shortcutsOff: string;
    readonly help: string;
    readonly helpBody: string;
    readonly dropTitle: string;
    readonly dropSubtitle: string;
    readonly dismissToast: string;
  };
  readonly topbar: {
    readonly projects: string;
    readonly home: string;
    readonly addOverlay: string;
    readonly addCaption: string;
    readonly addBookmark: string;
    readonly diff: string;
    readonly exportCta: string;
    readonly template: string;
    readonly youtube: string;
    readonly credits: string;
    readonly projectMenuLabel: string;
    readonly copyJson: string;
    readonly downloadJson: string;
    readonly copiedJson: string;
  };
  readonly cloud: {
    readonly localBadge: string;
    readonly cloudBadge: string;
    readonly uploadToCloud: string;
    readonly uploading: string;
    readonly save: string;
    readonly saving: string;
    readonly savedLocally: string;
    readonly savedPrefix: string;
    readonly inMemory: string;
    readonly error: string;
    readonly conflict: string;
    readonly reload: string;
  };
  readonly media: {
    readonly tabMedia: string;
    readonly tabTranscript: string;
    readonly tabRecipes: string;
    readonly tabCode: string;
    readonly searchPlaceholder: string;
    readonly importMedia: string;
    readonly sortLabel: string;
    readonly sortRecent: string;
    readonly sortName: string;
    readonly sortDuration: string;
    readonly hint: string;
    readonly appendClip: string;
    readonly empty: string;
    readonly noMatch: string;
    readonly importingPrefix: string;
    readonly extraToolsLabel: string;
  };
  readonly inspector: {
    readonly tabCanvas: string;
    readonly tabClip: string;
    readonly aspectLabel: string;
    readonly qualityLabel: string;
    readonly clipLabel: string;
    readonly trackLabel: string;
    readonly durationLabel: string;
    readonly selectClipPrompt: string;
    readonly extractAudio: string;
    readonly soundRemoved: string;
    readonly transformTitle: string;
    readonly speedLabel: string;
    readonly audioTitle: string;
    readonly muteClip: string;
    readonly duckingNote: string;
  };
  readonly timeline: {
    readonly prevFrame: string;
    readonly play: string;
    readonly pause: string;
    readonly nextFrame: string;
    readonly undo: string;
    readonly redo: string;
    readonly split: string;
    readonly remove: string;
    readonly duplicate: string;
    readonly snap: string;
    readonly zoomOut: string;
    readonly zoomIn: string;
    readonly zoomFit: string;
    readonly clipActions: string;
    readonly resizeLabel: string;
    readonly resizeHint: string;
    readonly bookmarksLabel: string;
    readonly videoTrack: string;
    readonly audioTrack: string;
    readonly captionsTrack: string;
    readonly muteTrack: string;
    readonly hideTrack: string;
    readonly lockTrack: string;
    readonly removeTrack: string;
  };
  readonly panels: Record<StudioExtraPanelId, StudioExtraPanelCopy> & {
    readonly transcriptTitle: string;
    readonly transcriptHint: string;
    readonly transcriptCompile: string;
    readonly recipesTitle: string;
    readonly recipesHint: string;
    readonly recipesApply: string;
    readonly recipeFounder: string;
    readonly recipeShorts: string;
    readonly recipeEditorial: string;
    readonly thumbPreset: string;
    readonly thumbTypography: string;
    readonly thumbHeadline: string;
    readonly thumbExportPng: string;
    readonly thumbExportWebp: string;
    readonly thumbFailed: string;
    readonly codeTitle: string;
    readonly codeBadge: string;
    readonly codePlaceholder: string;
    readonly codeRun: string;
    readonly codeHint: string;
  };
  readonly modals: {
    readonly templateTitle: string;
    readonly templateDesc: string;
    readonly templateNote: string;
    readonly templateNameLabel: string;
    readonly templateSaveBtn: string;
    readonly youtubeTitle: string;
    readonly youtubeDesc: string;
    readonly youtubeNote: string;
    readonly youtubeTitleLabel: string;
    readonly creditsTitle: string;
    readonly creditsDesc: string;
    readonly creditsNote: string;
    readonly creditsPricingCta: string;
    readonly exportTitle: string;
    readonly exportDesc: string;
    readonly exportNote: string;
    readonly exportPresetLabel: string;
    readonly exportNormToggle: string;
    readonly exportNormTargetLabel: string;
    readonly exportStartBtn: string;
    readonly exportCancelBtn: string;
    readonly exportInvalidConfig: string;
    readonly diffTitle: string;
    readonly diffDesc: string;
    readonly diffEmpty: string;
    readonly diffApplyBtn: string;
  };
}
