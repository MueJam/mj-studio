import type {
  AboutPageCopy,
  AgenciesPageCopy,
  DocsPageCopy,
  EditPageCopy,
  HomeCopy,
} from "../../lib/i18n/types";

export const EN_HOME: HomeCopy = {
  heading: "Edit faster on your own computer.",
  lead: "Muejam Studio is a local-first browser editor built in Cairo. Trim clips, cut from imported transcript JSON, apply Recipes, and keep raw footage inside your browser.",
  primaryCta: "Open Studio",
  secondaryCta: "Explore Recipes",
  browserNote:
    "Requires a current desktop version of Chrome or Edge for the isolated Studio workspace.",
  proofHeading: "What works today",
  proofItems: [
    {
      title: "Local timeline kernel",
      body: "Trim, split, move, ripple, duplicate, and undo with exact frame timing directly in your browser.",
    },
    {
      title: "Manual transcript rough cut",
      body: "Import a transcript JSON file or load a sample, delete words, reorder segments, and trim pauses cleanly.",
    },
    {
      title: "Starter Recipes & Brand Kits",
      body: "Start from three built-in Editing Recipes and store account-backed Recipes and Brand Kits with PNG or WebP logos.",
    },
    {
      title: "Local WAV audio export",
      body: "Extract audio from imported media into a clean RIFF/WAVE file without uploading raw footage.",
    },
  ],
  recipesHeading: "Three starter Editing Recipes",
  recipesLead:
    "Pick a repeatable pacing preset and apply it straight inside the local Studio editor.",
  viewAllRecipes: "View all Recipes",
  faqHeading: "Common questions",
  faqs: [
    {
      question: "What can I use right now?",
      answer:
        "You can open the local Studio editor in a current desktop version of Chrome or Edge to import media, edit on the timeline, review visual diffs, apply starter Recipes, and export local WAV audio from imported clips.",
    },
    {
      question: "Where do my project files live?",
      answer:
        "Your raw footage and project files stay saved locally inside this browser profile using OPFS. Download a .muejam.json file whenever you want a portable backup.",
    },
    {
      question: "How does the transcript rough cut work?",
      answer:
        "Import your own transcript JSON file or try the sample transcript inside Studio. Removing words or reordering blocks updates the timeline in one undoable step.",
    },
    {
      question: "Do I need an account to edit locally?",
      answer:
        "Local editing opens directly in Studio without signing in. Create and verify an account when you want to save personal Recipes, Brand Kits, or view usage records.",
    },
    {
      question: "Which browsers support Studio?",
      answer:
        "Desktop Chrome and Edge support the isolated WebGPU, WebCodecs, and SharedArrayBuffer workspace required by Studio. You can browse this site and manage your account from modern browsers.",
    },
  ],
};

export const EN_EDIT: EditPageCopy = {
  heading: "Edit with frame-exact local control",
  lead: "Trim, ripple, split, review visual diffs, and back up editable .muejam.json projects directly from desktop Chrome or Edge.",
  ctaLabel: "Open Studio",
  capabilitiesHeading: "Live editing capabilities",
  capabilities: [
    {
      title: "Exact timeline mutations",
      body: "Split, trim, reorder, lift gaps, and copy or paste across tracks with deterministic undo and redo.",
    },
    {
      title: "Local media ingest & waveforms",
      body: "Drop video, image, or audio files to build local proxies, filmstrips, and waveform peaks inside your browser.",
    },
    {
      title: "Visual timeline diff review",
      body: "Inspect proposed DeltaBundle edits side by side before applying or discarding them in a single transaction.",
    },
    {
      title: "Frame aspect preview",
      body: "Switch stage framing between 16:9, 9:16, 1:1, and 4:5 while composing your edit locally.",
    },
    {
      title: "Manual transcript JSON rough cut",
      body: "Load a sample or import your own transcript JSON to delete words, reorder lines, and trim silence spans.",
    },
    {
      title: "Local WAV audio export",
      body: "Extract audio from imported clips as a standard WAV file right on your device.",
    },
  ],
  scopeTitle: "Local browser scope",
  scopeBody:
    "Projects remain stored on this computer via OPFS with an editable .muejam.json download and import flow. Desktop Chrome or Edge is required for full hardware-isolated editing.",
};

export const EN_AGENCIES: AgenciesPageCopy = {
  heading: "Repeatable editing workflows for client retainers",
  lead: "Standardize pacing with Editing Recipes, keep brand logos organized in account Brand Kits, and hand off clean .muejam.json project files.",
  ctaLabel: "Browse Recipes",
  workflowHeading: "Practical workflow today",
  workflowSteps: [
    {
      title: "Keep client assets local",
      body: "Open raw client footage inside desktop Chrome or Edge without uploading large source files to edit.",
    },
    {
      title: "Store Brand Kits in your account",
      body: "Upload verified PNG or WebP logos up to 256 KiB and organize reusable brand definitions per client.",
    },
    {
      title: "Hand off editable .muejam.json files",
      body: "Export the structured project JSON to archive deliverables or move an edit between workstations manually.",
    },
  ],
  handoffNote:
    "Current accounts support individual Recipe libraries, Brand Kits CRUD, and manual .muejam.json handoff.",
};

export const EN_ABOUT: AboutPageCopy = {
  heading: "Built in Cairo for steady, local-first editing",
  lead: "Muejam Studio pairs exact timeline engineering with warm bilingual Arabic and English product craft.",
  principlesHeading: "How we build",
  principles: [
    {
      title: "Local files stay yours",
      body: "We run editing directly in the browser so creators keep control of their source footage inside OPFS and portable .muejam.json backups.",
    },
    {
      title: "Honest capability scope",
      body: "Every page describes features that actually run in production today, naming real browser requirements and Beta labels clearly.",
    },
    {
      title: "Arabic and English as equals",
      body: "Every screen, label, and guide is written natively in both Arabic (RTL) and English (LTR) with matching layout precision.",
    },
  ],
};

export const EN_DOCS: DocsPageCopy = {
  heading: "Documentation for shipped workflows",
  lead: "Clear guides for what runs in Muejam Studio today: local editing, .muejam.json backups, transcript JSON rough cuts, Recipes, and Brand Kits.",
  sections: [
    {
      id: "supported-browsers",
      title: "Supported browsers",
      body: "Open Studio in a current desktop version of Chrome or Edge with WebGPU, WebCodecs, and SharedArrayBuffer active. Unsupported environments display a clear localized fallback notice.",
    },
    {
      id: "local-projects",
      title: "Local projects & .muejam.json backups",
      body: "Studio persists projects inside your browser profile using OPFS. Download a .muejam.json backup file from the editor whenever you want to archive or import your project on another machine.",
    },
    {
      id: "transcript-json",
      title: "Manual transcript JSON rough cut",
      body: "Open the Transcript panel to load the sample or import your own transcript JSON file. Deleting words or reordering segments commits an exact undoable batch to the timeline kernel.",
    },
    {
      id: "recipes-and-kits",
      title: "Editing Recipes & Brand Kits",
      body: "Three starter Recipes are available offline right away. Sign in with a verified email to save personal Recipes in your account and manage Brand Kits with PNG or WebP logos up to 256 KiB.",
    },
    {
      id: "wav-export",
      title: "Local WAV audio export",
      body: "Extract audio from imported media clips into a local RIFF/WAVE file directly on your computer.",
    },
  ],
};
