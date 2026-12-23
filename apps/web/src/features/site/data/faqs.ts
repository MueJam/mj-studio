export interface Faq {
  question: string;
  answer: string;
}

export const HOME_FAQS: readonly Faq[] = [
  {
    question: "Is Muejam available today?",
    answer:
      "Not yet. We are finishing the first release and opening early access in small batches. Join the list or request a Founding seat and we will email you when your batch opens.",
  },
  {
    question: "What does the Free plan include?",
    answer:
      "At launch: the full editing timeline, transcript cutting for up to 30 minutes a month, five AI Co-Director passes, and clean 1080p exports with no watermark.",
  },
  {
    question: "Where do my files live?",
    answer:
      "On your computer. Muejam edits in your browser, and your raw footage is not uploaded to us for editing. Syncing, AI requests and sharing happen only when you ask for them.",
  },
  {
    question: "Does the AI edit my timeline on its own?",
    answer:
      "No. The AI Co-Director proposes changes as a visual diff, with any credit cost shown first. You apply, adjust or discard the edit — and you can undo in one click.",
  },
  {
    question: "What is the Founding Creator Pass?",
    answer:
      "$99 for your first year of Creator, normally $180, plus a done-with-you rough cut for one video. We open 25 seats per batch. No card is charged today.",
  },
  {
    question: "What do AI credits pay for?",
    answer:
      "Optional cloud AI such as Co-Director passes, generated voice and stock B-roll. Cutting, captions, local transcription and local exports use zero credits.",
  },
  {
    question: "Which browser works best?",
    answer:
      "A current desktop version of Chrome or Edge is recommended at launch for the full local editing and export experience. Safari and Firefox work for browsing this site and joining early access.",
  },
  {
    question: "Is there a plan for teams?",
    answer:
      "Yes. A founder-led Agency Pilot is $299 today. The three-seat Studio workspace, shared Brand Kits and timestamped client review links arrive with the full Studio plan.",
  },
];

export const PRICING_FAQS: readonly Faq[] = [
  {
    question: "Are these prices final?",
    answer:
      "They are the planned prices for the first public release. We will confirm them in writing before any card is charged, and Founding Creator Pass members lock in $99 for their first year.",
  },
  {
    question: "When will I be charged?",
    answer:
      "Not today. Requesting a Founding seat or joining the early-access list is free. When your batch opens, we will email you a secure link to confirm your seat and payment.",
  },
  {
    question: "Do unused AI credits roll over?",
    answer:
      "Paid plans can roll unused credits into the next month, up to two times their monthly allowance. Local edits never use credits, so your allowance is there when you choose to use cloud AI.",
  },
  {
    question: "What happens if I cancel?",
    answer:
      "Your projects and local files stay on your computer. Cloud-synced files remain available for a short grace window so you can download anything you want to keep.",
  },
  {
    question: "How does the Agency Pilot differ from Studio at launch?",
    answer:
      "The $299 pilot is a founder-led service with a real rough-cut sprint, 1,800 AI credits, 1 TB sync and custom client Recipes. At full launch, Studio becomes a $79/month three-seat workspace with shared spaces and client review links.",
  },
];

export const AGENCY_FAQS: readonly Faq[] = [
  {
    question: "Do you sign NDAs?",
    answer:
      "Yes. The pilot is built around editing on your machine, so raw client footage does not need to leave your computer for the rough cut. We will agree on working terms before you share anything.",
  },
  {
    question: "What do I get for $299?",
    answer:
      "A founder-led rough-cut sprint on one real client project, a custom client Recipe and Brand Kit set up with you, 1,800 AI credits and 1 TB private sync for the pilot period.",
  },
  {
    question: "When do team seats and client review links arrive?",
    answer:
      "They are planned for the full Studio release at month six. Pilot agencies get first access and help shape how shared workspaces and review links work.",
  },
];
