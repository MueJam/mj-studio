export interface Faq {
  question: string;
  answer: string;
}

export const HOME_FAQS: readonly Faq[] = [
  {
    question: "Is Muejam available today?",
    answer:
      "Yes. Create an account, verify your email, and open Studio in a current desktop version of Chrome or Edge. The editor runs in your browser on your own machine.",
  },
  {
    question: "What does the Free plan include?",
    answer:
      "The full editing timeline, transcript rough-cut tools, one-click Recipes and Brand Kits, and all four frame shapes. Your project files stay on your computer.",
  },
  {
    question: "Where do my files live?",
    answer:
      "On your computer. Muejam edits in your browser, and your raw footage is not uploaded to us for editing. Syncing, AI requests and sharing happen only when you ask for them.",
  },
  {
    question: "Can I undo a change?",
    answer:
      "Yes. Every timeline edit is recorded by the local editing kernel, so undo and redo restore the exact previous state, including cuts, trims and source ranges.",
  },
  {
    question: "What do AI credits pay for?",
    answer:
      "Optional cloud AI steps such as generated voice and stock B-roll. Cutting, captions and local transcript tools use zero credits.",
  },
  {
    question: "Which browser works best?",
    answer:
      "A current desktop version of Chrome or Edge is required for the isolated Studio workspace. You can browse the site and manage your account from other modern browsers.",
  },
  {
    question: "How is billing handled?",
    answer:
      "Paid plans are billed in Egyptian pounds through Paymob using a card or mobile wallet. You can review your plan, credits and full ledger under Billing at any time.",
  },
];

export const PRICING_FAQS: readonly Faq[] = [
  {
    question: "Are these prices final?",
    answer:
      "Yes. The prices shown are the current prices charged in Egyptian pounds through Paymob. Annual plans are billed once per year and save two months compared with monthly billing.",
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
    question: "Which payment methods are supported?",
    answer:
      "Paymob checkout supports Egyptian cards and mobile wallets. All payments are verified by the Muejam billing service before credits are added.",
  },
];
