# Anti-Patterns in AI-Generated Web Design (and How to Avoid Them)

*Compiled 21 December 2026 from design, UX, accessibility, SEO, security and engineering sources (listed at the end).*

**Scope.** I read your request as: *"What anti-patterns does AI produce in web design, so I can avoid them?"* Part D also covers the opposite case, anti-patterns when you design **AI features** (chatbots, sparkle buttons) inside a product.

**Severity key**

| Tag | Meaning |
|---|---|
| **C** | Critical: breaks use for some people, creates legal or security risk |
| **H** | High: hurts trust, conversion, usability or search visibility |
| **M** | Medium: noticeable quality problem |
| **T** | Tell: mostly makes the site look generic or "AI-made" |

**The one idea behind the whole list.** Almost none of these elements is wrong on its own. Cards, gradients, badges and icons are fine when someone *chose* them for a reason. They become anti-patterns when they appear by default, repeatedly, with no purpose. Ask of every element: *what job is this doing?*

---

## 0. The 20 to kill first

1. `div`/`span` with click handlers instead of real `<button>` / `<a>` (C)
2. API keys, tokens or database keys inside the browser bundle (C)
3. Low-contrast text, especially light gray on white and text on gradients or glass (H)
4. No keyboard support and no focus management in modals, menus, selects (C)
5. Fake statistics, fake testimonials, fake "Trusted by" logos (H)
6. Placeholder or generic stock imagery instead of the real product and people (H)
7. Generic copy that could sit on a competitor's site unchanged (H)
8. Scroll-jacking and content that stays invisible until a scroll animation runs (H)
9. Purple/indigo gradient backgrounds and gradient headline text (T)
10. Inter (or another default font) for everything, regardless of brand (T)
11. Identical three-up feature cards with an icon tile on top (T)
12. Everything wrapped in cards, including cards inside cards (M)
13. Emoji used as icons, nav prefixes or bullets (T)
14. Decorative "01 / 02 / 03" numbering and eyebrow labels above every heading (T)
15. Pill badge and pulsing green dot above the hero headline (T)
16. Auto-scrolling marquees, bouncing buttons, hover effects on things that aren't clickable (M)
17. Missing viewport meta, tiny touch targets, features removed on mobile (H)
18. Default builder leftovers: builder domain, default favicon, "Vite App" share preview, builder badges (M)
19. Missing or placeholder privacy policy / terms (H)
20. Accepting the first AI output as finished, with no human editor (H)

---

# PART A: Visual and UI anti-patterns

## A1. Color and contrast

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| COL-01 | T | Purple / indigo / blue gradient backgrounds | Default of Tailwind-heavy training data; instantly reads as "AI"; can erode trust in AI-product categories | Pick a palette from the real brand; use flat color; allow one deliberate gradient at most |
| COL-02 | T | Gradient-filled headline text or metric numbers | Decorative, harder to read, often fails contrast checks | One solid color; get emphasis from weight, size or fewer words |
| COL-03 | T | Dark mode by default with neon or cyan accents and glow | Lets the model look "cool" without any real design decision | Choose light/dark for the audience; add glow only with a reason |
| COL-04 | T | Radial "ambient glow" halo or soft spotlight behind the hero | Atmosphere with no information | Remove, or replace with real imagery |
| COL-05 | T | Warm cream / beige / oat surfaces by reflex | The "tasteful" default every tool picks when told to be calm | Keep only if it is your brand; otherwise find your actual color |
| COL-06 | T | Fallback-palette drift: avoiding indigo but landing on emerald, amber, terracotta or sage by habit | Second-order sameness (see Part E) | Anchor to a real reference, not to a ban list |
| COL-07 | T | Red / green / blue / purple tinted callout tiles with matching icons on dashboards | Primary-color "Fisher-Price" look common in fake dashboards | One accent system tied to meaning (status, category) |
| COL-08 | H | Light gray text on white, or placeholder/disabled text with low contrast | Fails WCAG; hard to read for everyone | Meet 4.5:1 for normal text; test every state |
| COL-09 | M | Gray text on a colored background | Looks washed out | Use a darker or lighter tint of the background hue |
| COL-10 | M | Pure `#000` and `#fff` everywhere | Harsh and flat | Slightly tinted neutrals |
| COL-11 | H | Dark-mode text and borders with insufficient contrast | Looks sleek, reads poorly | Check contrast in each theme separately |
| COL-12 | M | Colors unrelated to the logo, product visuals or brand | Site feels assembled from different sources | Define tokens from the brand first, then generate |

## A2. Typography

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| TYP-01 | T | Default fonts: Inter, Roboto, Arial, Open Sans, Geist, Space Grotesk, Instrument Sans | Most common in training data, so the site wears the same outfit as everyone | Choose a face that fits the business; use the brand font if one exists |
| TYP-02 | T | One typeface for logo, headings, body and buttons | No hierarchy or personality | Pair a distinctive display face with a readable body face |
| TYP-03 | M | Typeface mismatched to the business (SaaS look on a wedding venue or jeweler) | Wrong first impression | Match tone to audience |
| TYP-04 | T | Italic serif display headline, or one italic serif word dropped into a sans headline | The new "warmth" reflex | Use emphasis only where meaning needs it |
| TYP-05 | T | Monospace for ordinary UI as "technical" shorthand | Signals tech without saying anything | Mono only for real code or data |
| TYP-06 | T | Oversized billboard hero headline, sometimes with ultra-thin weight | Fills the screen, says little; breaks on phones | Size for reading, not for filling space |
| TYP-07 | T | Two-tone headline (half black, half bright accent, sometimes gradient) | Indecisive emphasis | One color; shorten the sentence |
| TYP-08 | M | Flat hierarchy: heading, subhead and body almost the same size; same-role elements at different sizes; too many text styles | Hard to scan | Modular type scale; one style per role |
| TYP-09 | M | Tiny UI text and tiny body text (fine print around 9px) | Unreadable | Body at 16px-ish minimum; keep UI text legible |
| TYP-10 | M | Crushed negative letter-spacing on headings; wide tracking on body | Hurts legibility | Moderate tracking; none on body |
| TYP-11 | M | All-caps body text; every word in a heading capitalized | We read by word shape | Sentence case; caps only for short labels |
| TYP-12 | T | "Eyebrow" label (tiny uppercase text) above every heading, often repeating the heading | Filler that adds vertical space | Delete it, or fold the content into the heading |
| TYP-13 | M | Line length far past ~75 characters; tight leading; justified text in narrow columns | Eye loses its place; ugly rivers | Constrain measure; comfortable line-height; left-align |
| TYP-14 | M | One word alone on the last line (straggler); unbalanced multi-line headings | Looks unfinished | Balanced wrapping on headings; fix measure on paragraphs |
| TYP-15 | M | Center-aligning almost everything | Safe but forgettable and harder to scan | Left-align text; reserve centering for short items |
| TYP-16 | T | Choppy 2-to-6-word fragments as a design style | Reads generated even with custom CSS | Write full, specific sentences |

## A3. Layout and page structure

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| LAY-01 | T | The stock page skeleton: hero, logo strip, features, three-step "How it works", testimonials, three pricing tiers with the middle one highlighted, FAQ accordion, "Ready to get started?" banner, footer | Built for template slots, not for your business | Reorder, drop and rename sections around real content |
| LAY-02 | T | Centered hero: badge, huge headline, subtitle, two buttons | Identical across industries | Start from what the visitor needs to see first |
| LAY-03 | T | Identical three- or four-up feature cards (icon, bold subhead, two-line blurb) | The most recognizable generated block | Ledger, table, prose, or an honest asymmetric layout |
| LAY-04 | T | Everything comes in threes (benefits, steps, testimonials, tiers), even with a filler third item | Content bent to fit the layout | Use the true number of items |
| LAY-05 | T | Bento grids with too little content to justify them | Decoration over information | Use only when tiles really differ in importance |
| LAY-06 | T | Same stack in every section (eyebrow, heading, paragraph, button) | Monotonous; no emphasis | Vary section shapes; one primary button per page area |
| LAY-07 | M | Symmetry everywhere and equal emphasis for every section | No focal point or hierarchy | Establish one clear focal point per screen |
| LAY-08 | M | Monotonous spacing, or over-dense layouts that fill every gap with components; spacing drift (16px in one place, 32px in another) | Hard to scan; looks careless | Spacing scale used consistently; intentional white space |
| LAY-09 | M | Redundant sections that exist only to fill a template slot | Dilutes the message | If deleting it changes nothing, delete it |
| LAY-10 | M | Hero promise that the rest of the page never delivers | Sections generated without knowledge of each other | Write the hero last, against the actual content |
| LAY-11 | T | "Hero metric" layout: big number, small label, supporting stats, gradient accent | Fake authority | Show only numbers a customer would decide on |
| LAY-12 | M | App or dashboard that looks like a promotional landing page | Wrong pattern for a working tool | Design for repeat task use: density, clarity, state |
| LAY-13 | M | Text covered by another element; clipped dropdowns and popovers; cards flush against the scroller edge; body text touching viewport edge; cramped button padding; unbalanced columns above the fold | Visible bugs AI rarely checks | Review in a real browser at several widths |
| LAY-14 | H | Layout that would be identical if the business were different | Shows no knowledge of the business | Let real content and real priorities drive the first screen |

## A4. Cards and containers

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| CRD-01 | M | Everything is in a card (services, testimonials, the "about" paragraph) | When everything is boxed, nothing is important | Pick one set of cards; use spacing, dividers and type for the rest |
| CRD-02 | M | Cards nested inside cards | Visual noise; flattens hierarchy | One container level |
| CRD-03 | T | Same radius, border and shadow on every card regardless of role | No design system behind it | Vary treatment with function |
| CRD-04 | T | Rounded rectangle with the default soft drop shadow | Forgettable | Elevation only for things that actually float |
| CRD-05 | T | Hairline border plus wide soft shadow on the same edge | Common GPT-era look | Choose border or shadow, not both |
| CRD-06 | T | Thick colored left or top border on a rounded card | One of the most recognizable tells | Use a real status indicator or nothing |
| CRD-07 | T | Hard offset shadows, bold borders and sticker badges everywhere | The newer "second wave" slop look | Use sparingly and only if it is the brand |
| CRD-08 | T | Extreme corner radius (blobby cards) or 12px on everything | Not a choice | Radius scale tied to element type |
| CRD-09 | M | Splitting related information into separate cards | Makes content feel disconnected | Group with spacing and typography |

## A5. Decoration and effects

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| DEC-01 | T | Glassmorphism and backdrop blur on many panels | Decoration, hurts contrast | One glass element at most, with a reason |
| DEC-02 | T | Pill badges and chips scattered across the page, including an announcement pill above the hero | Visual noise | Remove; if something is new, say so in the headline |
| DEC-03 | M | Pulsing green status dot where nothing has a status | A server-alert look for a greeting; information-free | Status indicators only on things that have status |
| DEC-04 | T | Decorative "01 / 02 / 03" numbering, sometimes a giant faded watermark number | Implies a process that doesn't exist | Number real steps only |
| DEC-05 | T | Arbitrary stat tiles, sometimes counting up from zero on scroll | Numbers nobody asked for; shows "0" in static views | Keep a number only if it informs a decision and you can prove it |
| DEC-06 | T | Little arrows on every link, card and button, in mixed styles | Clutter and inconsistency | One arrow style, used rarely |
| DEC-07 | T | Decorative grid-line backgrounds, repeating stripes, dithering effects | Texture without meaning | Remove or tie to the brand |
| DEC-08 | T | Decorative sparklines and tiny charts that convey no data | Fake sophistication | Show real data or nothing |
| DEC-09 | T | Blinking decorative cursor, "Scroll to explore" text, bouncing chevrons | Filler | Remove |
| DEC-10 | T | Heavy drop shadows on flat cards, dots between words, lines and borders with no job | Clutter | Restraint beats decoration |
| DEC-11 | M | Developer instructions leaking into the interface (a banner saying "100% client-side processing", a note explaining default checkbox behavior) | Users need the task, not your memo | Keep implementation notes out of UI copy |
| DEC-12 | M | Effects added with the time AI saved, instead of clearer thinking | Distracts from the product | Spend saved time on messaging and testing |

## A6. Iconography

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| ICO-01 | T | Emoji as icons, nav-item prefixes or bullets | Cheapest possible icon; inconsistent rendering | One consistent icon set, or none |
| ICO-02 | T | Large icon in a rounded square stacked above every heading | Templated; pushes content below the fold on phones | Put the icon beside the heading or drop it |
| ICO-03 | M | Irrelevant icons (rocket for bookkeeping, bulb for payroll) | Decorative nonsense | Use icons only if they carry meaning |
| ICO-04 | T | Default Lucide or Heroicons untouched; mixed outline and filled styles; inconsistent sizes | No system | Match icon style to typography and stay consistent |
| ICO-05 | T | Sparkle icon or "AI-powered" badge on things that are not AI | Sparkle now just means "we added it" | Use the badge only for genuine, useful AI features |
| ICO-06 | M | Icon-only controls with no text label | Ambiguous, inaccessible | Pair icons with words and accessible names |

## A7. Imagery and illustration

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| IMG-01 | H | Generic stock photos, 3D renders, floating abstract shapes unrelated to the product | Fails to build trust; looks interchangeable | Real photos of real people, places, products |
| IMG-02 | H | Describing a digital product in text instead of showing the interface | Visitors can't see how it works | Show the product in use |
| IMG-03 | T | AI-rendered illustration with a waxy, over-smooth look; isometric renders with a plastic sheen | Visible "AI" texture | Commission or draw a consistent style |
| IMG-04 | M | Garbled text and mangled details inside generated images | Dead giveaway and sometimes embarrassing | Never rely on image models for readable text |
| IMG-05 | M | Different illustration styles on one page | Reads as separate prompts | One art direction |
| IMG-06 | H | Fake product screenshots with placeholder data or impossible metrics | Destroys credibility on inspection | Use real screenshots |
| IMG-07 | M | Placeholder avatars, logos and image boxes shipped live | Looks unfinished | Replace or remove before launch |
| IMG-08 | M | Rough hand-coded SVG mascots and shape-assembled "illustrations" | Looks crude | Use real assets or skip |
| IMG-09 | M | Images buried under heavy overlays; jagged clip-path masks; broken or empty `src` | Defeats the image's purpose | Test every image render |
| IMG-10 | M | Product floating on a gradient instead of in a real context | Generic marketing look | Show the product in an environment |
| IMG-11 | M | Abstract imagery that needs a caption to explain it | Doesn't communicate | Choose images that explain themselves |
| IMG-12 | M | Weak alt text such as "hero image" or none | Accessibility and SEO loss | Describe what the image conveys; empty alt for pure decoration |
| IMG-13 | M | Biased people imagery (reported example: mostly male images for executive roles in one builder) | Reinforces stereotypes | Supply your own inclusive assets |

## A8. Motion and interaction effects

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| MOT-01 | H | Every block fades or slides in on scroll | Page looks blank until you scroll; slows reading | Animate at most one important element |
| MOT-02 | H | Content stuck invisible (opacity 0) if the reveal script fails | Whole page can be unreadable | Content visible by default; enhance with motion |
| MOT-03 | H | Scroll-jacking (overriding native scrolling to run an animation) | Feels like molasses; blocks progress | Keep native scrolling |
| MOT-04 | M | Cursor-following glows, lines that trail down the page, busy background animation | Steals attention from the message | Remove |
| MOT-05 | M | Auto-scrolling logo or text marquees that cannot be paused | Unreadable; accessibility issue | Static, or user-controlled |
| MOT-06 | M | Hover lift or shadow-deepening on non-clickable elements | False affordance | Hover states only on interactive elements |
| MOT-07 | M | Buttons that move, bounce, pulse or tilt toward the cursor | Distracting; unreliable targets | Leave buttons alone |
| MOT-08 | T | Bounce or elastic easing | Feels dated | Smooth deceleration |
| MOT-09 | M | Animating layout properties (width, height, padding, margin) | Performance cost | Animate `transform` and `opacity` |
| MOT-10 | M | Animations that attract more attention than the product | Misplaced emphasis | Motion supports the message |
| MOT-11 | M | No `prefers-reduced-motion` handling | Harms people with motion sensitivity | Respect reduced motion for spatial movement |
| MOT-12 | M | Hover-only interactions or functionality hidden behind hover | Fails on touch and keyboard | Always provide tap/keyboard equivalents |
| MOT-13 | M | Auto-advancing carousels and content that moves on its own | Loses user control | User-controlled navigation |

## A9. UX and interaction patterns

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| UXP-01 | H | Non-standard navigation; menus that jump or behave inconsistently; duplicate or awkward sticky headers | Users can't predict behavior | Use familiar patterns |
| UXP-02 | M | Modals as the default answer | Interrupt flow and hide context | Inline expansion, panels or pages unless a modal is truly needed |
| UXP-03 | M | Every button styled as primary | Destroys hierarchy | Primary, secondary, text-link tiers |
| UXP-04 | T | Stock CTA pair ("Get Started" / "Learn More"); same "Learn more" label on every button | Says nothing about the action | Name the real action |
| UXP-05 | M | Clickable-looking elements that do nothing; interactive elements that don't look interactive | Breaks trust in the interface | Match appearance to behavior |
| UXP-06 | H | Critical functionality hidden or removed on mobile | Abandonment instead of adaptation | Adapt the interface, don't amputate it |
| UXP-07 | M | Long forms or fields that are hard to navigate by keyboard | Conversion and access loss | Ask only what's needed; test with keyboard |
| UXP-08 | M | FAQ accordion bolted on to every page with non-answers | Hard to scan; useless for users and search | List the real questions, answered plainly |
| UXP-09 | H | Unclear value proposition: what it is, who it's for, why care | Pretty page, confused visitor | State it above the fold |
| UXP-10 | M | Redundant headers and intros that restate the heading | Wasted space | Say it once |
| UXP-11 | M | Too many competing visual or text elements; extra labels with no meaning | Poor hierarchy | Every element must do work |
| UXP-12 | M | AI edits silently adding features or changing navigation | Regressions nobody notices | Review diffs; test critical flows after every edit |

## A10. Copy and content

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| CPY-01 | H | Generic claims that fit any competitor | Test: could this sit on a rival's site unchanged? | Name concrete outcomes for a specific audience |
| CPY-02 | T | Buzzwords: seamless, unlock, elevate, supercharge, unleash, next-gen, world-class, enterprise-grade | Empty, recognizable | Say what the thing does |
| CPY-03 | T | "It's not X, it's Y" contrast formulas and aphoristic slogans | Manufactured profundity | State the point directly |
| CPY-04 | T | Rhetorical-question heroes and faux-insight lines ("the future is already here") | Avoids saying anything | Give the answer |
| CPY-05 | T | Em-dash and semicolon overuse | Strong stylistic fingerprint | Plain punctuation |
| CPY-06 | T | Favorite AI words used as filler: quiet(ly), real (as intensifier), friction, clarity, momentum | Pattern recognition by readers | Concrete nouns and verbs |
| CPY-07 | M | Noun-heavy, feature-focused headlines instead of outcomes | Doesn't connect with the reader | Lead with benefit and context |
| CPY-08 | M | Vague button labels | Unclear next step | Verb + object |
| CPY-09 | T | Same cadence everywhere: three equally long blurbs, three stats, three quotes | Mechanical rhythm | Vary length and form |
| CPY-10 | M | Filler: tagline under logo, sentence under every heading, copy explaining how to read the page, explanations of obvious form fields | Adds nothing to manage | Cut every sentence without a purpose |
| CPY-11 | M | Generic section titles ("Everything you need", "Built for you") | Tell the reader nothing | Name what is actually in the section |
| CPY-12 | M | Same text repeated within one container | Obvious generation artifact | Deduplicate |
| CPY-13 | H | Placeholder text left in: lorem ipsum, "[Company Name]", "[insert date]", stale copyright year | Signals neglect | Search the build for brackets and old years |
| CPY-14 | H | Factual errors and invented claims in generated copy | Credibility and legal risk | Fact-check every claim; keep evidence |
| CPY-15 | M | No brand voice; AI "average zone" tone | Forgettable | Write or rewrite in your voice |
| CPY-16 | M | Marketing claims of "AI-powered" or "smart" features that are not | Misleading | Say only what is true |

## A11. Fake credibility and trust signals

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| TRU-01 | H | Invented statistics ("75 clinics", "99.99% uptime") | Unverifiable; destroys trust if questioned | Only provable figures |
| TRU-02 | H | Stock-persona testimonials (tidy trio of five-star quotes, initial-only avatars, invented names, one persona per continent) | Looks fabricated | Real, attributable testimonials, or none |
| TRU-03 | H | "Trusted by" or "As featured in" logo strips with logos you don't have permission to use | Fabricated social proof | Two real logos beat a strip of maybes |
| TRU-04 | H | Social proof badges without backing ("Loved by 240,000+ users") | Unverifiable | Remove until true |
| TRU-05 | T | "Built with ❤️" footer or similar template boilerplate | Ships with every template | Write your own footer |
| TRU-06 | H | Missing, empty or placeholder Terms and Privacy pages on sites with sign-up, pricing or purchase | Legal exposure; structural tell | Real legal pages |
| TRU-07 | M | Placeholder business details (address, phone, hours) | Customers can't reach you | Verify every contact detail |
| TRU-08 | M | Broken third-party embeds | Looks abandoned | Test them live |

## A12. Brand and visual-system consistency

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| BRD-01 | H | Letting AI choose the brand direction | You inherit its defaults | Decide brand first, then generate |
| BRD-02 | M | Sections that look generated separately | No unified identity | One token set (color, type, spacing, radius) |
| BRD-03 | M | Product visuals that don't match the landing-page style | Fragmented experience | Align screenshots with the site's system |
| BRD-04 | M | Fonts, colors, sizes, radii outside your documented system | Drift | Keep a design-system file and check against it |
| BRD-05 | H | Starting from AI output instead of from brand strategy | Generic result | Brief first: audience, tone, references |

---

# PART B: Code, performance and technical anti-patterns

## B1. Semantics and accessibility

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| ACC-01 | C | Clickable `div`/`span` instead of `<button>` or `<a>` | Not focusable, no role, no keyboard activation; looks identical, behaves as nothing | Native elements for actions and links |
| ACC-02 | C | "Div soup": no landmarks (`header`, `nav`, `main`, `footer`), no list structure, no real headings | Screen-reader users cannot navigate | Semantic HTML5 structure |
| ACC-03 | H | Styled `div` standing in for a heading; skipped heading levels (h1 to h4) | Breaks outline for AT and SEO | Correct heading order |
| ACC-04 | H | ARIA soup: redundant roles on native elements, labels duplicating visible text, conflicting dialog attributes, invented attributes, menu roles on plain navigation | Confuses assistive tech; can create failures | Prefer native semantics; add ARIA only where needed |
| ACC-05 | H | Missing state and relationship attributes (`aria-expanded`, `aria-controls`, `aria-current`, `aria-selected`) | State is visual only | Expose state programmatically |
| ACC-06 | C | No keyboard interaction (Enter, Space, Esc, Tab, arrow keys) on custom controls | Mouse-only UI | Test full keyboard use of every control |
| ACC-07 | C | Modals and menus that don't move, trap and restore focus; no Escape to close | Keyboard users get lost or stuck | Native `<dialog>` with `showModal()` or a vetted library |
| ACC-08 | H | Focus outlines removed with no replacement | Keyboard users can't see position | Visible `:focus-visible` styles |
| ACC-09 | H | Placeholder text used as the label; missing form labels; unhelpful or unassociated error messages | Field has no accessible name once typing begins | Visible `<label>`; link errors with `aria-describedby` |
| ACC-10 | H | Icon-only buttons with no accessible name; decorative SVGs not hidden | Announced as nothing, or noise | `aria-label` on button; `aria-hidden` on decorative icon |
| ACC-11 | H | Reimplementing native features in custom JavaScript (dialogs, disclosures, selects) | More code, fewer guarantees | Use `dialog`, `details`, native controls first |
| ACC-12 | H | Custom select/listbox without roles, active-descendant or keyboard handling | Unusable for AT and keyboard | Headless UI, Radix or React Aria |
| ACC-13 | H | Contrast failures on placeholders, disabled states, text over gradients or glass | Common WCAG failure | Automated and manual contrast checks |
| ACC-14 | M | Text split across many `span`s; links shown as plain text | Breaks reading and link discovery | Real `<a>` elements with meaningful text |
| ACC-15 | H | Relying on an accessibility overlay or widget as the fix | Doesn't repair the underlying code; legal disputes exist | Fix the markup |
| ACC-16 | H | Trusting automated scanners alone | Reported to catch only a fraction (some tools as low as 13%, up to ~40%) | Add manual keyboard and screen-reader testing |
| ACC-17 | H | Trusting the AI's claim that output is accessible | In one vendor study, all 15 AI-built sites failed even Level A | Verify with tools and people |
| ACC-18 | M | Landmarks, lists and tables missing for tabular data | Loses structure | `table`, `thead`, `th`, `fieldset`, `legend` where appropriate |

## B2. Responsive and mobile

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| MOB-01 | H | Missing viewport meta tag | Page doesn't scale | Always include it |
| MOB-02 | H | Layouts only tuned to default framework breakpoints; break at in-between widths (tablet portrait, small laptops) | Visible breakage | Test continuously across widths, not at presets only |
| MOB-03 | H | Touch targets that are tiny, overlapping or only visually present | Mis-taps | At least 44px targets with spacing |
| MOB-04 | H | Horizontal overflow on mobile | Critical layout failure | No horizontal scroll |
| MOB-05 | H | Features removed instead of adapted on mobile | Abandonment | Adapt layouts |
| MOB-06 | M | Modals that trap or leak background scroll; no safe-area handling | Breaks on phones | Test on real devices |
| MOB-07 | M | Bottom-fixed elements hidden by the on-screen keyboard | Blocks input | Handle keyboard viewport |
| MOB-08 | M | `100vh`/`h-screen` for full-height sections | Layout jump on iOS Safari | Use dynamic viewport units |
| MOB-09 | M | Giant icon tiles, hero headlines or card stacks that fill the whole phone screen | Real information pushed below the fold | Scale type with `clamp()`; tighten stacked cards |
| MOB-10 | M | Marquees and busy effects that are unreadable on small screens | Content cut off | Static content |
| MOB-11 | M | Testing only in desktop dev-tools simulators | Misses real-device feel | Check real phones |
| MOB-12 | M | Text overflow and navigation regressions after AI edits | Silent breakage | Regression-test key flows |

## B3. Performance

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| PRF-01 | H | Unoptimized full-resolution images and large hero assets | Slow load | Compress, resize, use modern formats |
| PRF-02 | H | Unused CSS/JS bundles on every page | Bloat | Code-split; remove dead code |
| PRF-03 | H | Duplicate libraries, conflicting React and CDN versions, unaudited animation scripts | Script bloat and bugs | Audit dependencies and bundle |
| PRF-04 | H | Low mobile Lighthouse scores shipped unmeasured (audits report 30-50 on some AI-built projects) | Search and UX penalty | Baseline with Lighthouse and WebPageTest; set budgets |
| PRF-05 | M | Animating layout properties | Jank | Transform and opacity only |
| PRF-06 | M | Treating "looks fine on my machine" as a performance test | Hides real-world slowness | Test throttled mobile |
| PRF-07 | H | JavaScript errors on load | Breaks features | Check the console on every page |

## B4. SEO and metadata

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| SEO-01 | H | Missing or incomplete OpenGraph tags; default or generic share preview (such as a "Vite App" title or a builder image) | Poor link previews | Set title, description, image per page |
| SEO-02 | H | Missing or generic meta descriptions; duplicated title tags | Weak search snippets | Unique, specific titles and descriptions |
| SEO-03 | M | Random-character URLs | Unreadable, unshareable | Clean slugs |
| SEO-04 | H | Broken heading hierarchy | Search engines lose structure | One H1, logical order |
| SEO-05 | M | No structured data | Missed rich results | Add relevant schema |
| SEO-06 | H | Sitemap that doesn't list all routes | Pages not discovered | Validate the sitemap |
| SEO-07 | M | Missing alt text on images | Lost image search and accessibility | Meaningful alt text |
| SEO-08 | M | Default favicon, outdated copyright year | Signals neglect | Replace; update |
| SEO-09 | M | Generic or thin AI text | Weak against people-first quality expectations | Add real expertise and detail |
| SEO-10 | M | FAQ with vague answers | An FAQ only helps if the answers are real | Real questions, concrete answers |

## B5. Security and data

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| SEC-01 | C | API keys, tokens or credentials in client-side JavaScript or HTML | Anyone can read them; financial and data exposure | Keep secrets server-side; check the Network tab and bundle |
| SEC-02 | C | Public database keys paired with overly permissive row-level policies | Users can read other users' data | Tight RLS; least privilege |
| SEC-03 | H | No rate limiting on public endpoints | Abuse and cost | Add limits |
| SEC-04 | C | Backup or database files left in the web root | Full data exposure | Scan deploy output |
| SEC-05 | H | Outdated libraries, insecure defaults, default accounts, broad permissions | Standard misconfiguration risks | Review as you would a stranger's code |
| SEC-06 | H | Invented or non-existent package names and fake functions in generated code | Supply-chain and breakage risk | Verify every dependency |
| SEC-07 | H | Code that runs but is unsafe, with misleading security advice from the model | Passes visual review only | Add scanning and review before launch |
| SEC-08 | H | Backend gaps: forms, auth, APIs and integrations that look wired but aren't | Visual approval, production failure | Test business logic and error handling |
| SEC-09 | M | Granting integrations more scope than they need | Blast radius | Narrow scopes, separate environments |

## B6. Builder scaffolding and ownership

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| SCF-01 | M | Shipping on the builder's default domain | Looks unfinished | Own a domain |
| SCF-02 | M | Builder scripts, badges ("Edit with...", "Built with..."), generator meta tags, upload paths left in the HTML | Fingerprints of default output | Strip artifacts |
| SCF-03 | M | Builder-only dev plugins left in the build config | Concrete repo-level fingerprint | Remove them |
| SCF-04 | M | Scaffold favicon still in place | Nobody touched the defaults | Replace |
| SCF-05 | M | Code nobody on the team understands, rising churn | Unmaintainable | Review and understand what ships |
| SCF-06 | M | Vendor lock-in with limited control | Scalability limits | Plan export and ownership |
| SCF-07 | M | UI generated before the data model | Brittle logic | Define schema first |

---

# PART C: Process and prompting anti-patterns

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| PRO-01 | H | Vague prompts ("modern", "clean", "beautiful") | Returns the statistical average | Specify audience, palette, fonts, references, real content |
| PRO-02 | H | Accepting all AI changes; outsourcing taste | Defaults become your brand | Act as the editor on every output |
| PRO-03 | H | Treating the first output as finished | It is a starting point | Plan iteration and refinement |
| PRO-04 | M | Not providing real content (names, prices, numbers) | Model invents it | Supply the facts |
| PRO-05 | M | Not stating accessibility requirements | Inaccessible by default | Put them in project rules |
| PRO-06 | M | Banning defaults without giving a positive direction | Pushes output to the next-most-common template | Give concrete references: screenshots, a design spec, a real-world domain to emulate |
| PRO-07 | M | Cramming a long ban list into the generation prompt alongside layout and function | Competes for attention | Generate with positive anchors, then run a separate audit pass |
| PRO-08 | M | Letting the AI grade its own work as the only check | Self-review is unreliable (one developer calls it mostly useless) | Use independent tools and a fresh review |
| PRO-09 | M | Relying on AI detectors or checklists instead of judgment | They flag, they don't decide | Use as prompts for review |
| PRO-10 | M | Over-correcting: stripping every card, gradient or icon on principle | These are valid when chosen | Test for purpose, not presence |
| PRO-11 | M | Skipping real-device and real-assistive-tech testing | Misses most failures | Add manual checks |
| PRO-12 | M | Believing developer confidence over evidence (reported gap between belief and test results) | False assurance | Measure |

---

# PART D: Anti-patterns when designing AI features inside a product

| ID | Sev | Anti-pattern | Why it hurts | Do instead |
|---|---|---|---|---|
| AIX-01 | H | Sparkle button or AI panel bolted onto every surface; forced features with no easy off switch | Users hunt for the exit; brand takes the blame for the model's errors | Add AI where it solves a real task; let people turn it off |
| AIX-02 | M | "Magic button" that hides what AI will do | Breaks expectation management | Show what will happen and what it uses |
| AIX-03 | M | Sparkle icon with unclear meaning; non-standard AI entry points | Ambiguous; hard to discover | Clear label plus familiar placement |
| AIX-04 | H | Chat interface where a form or button would do | Slows tasks; users stop using the feature | Use structured inputs and let AI fill them |
| AIX-05 | H | Chat that blocks or replaces useful existing features such as search | Worse than no AI | Keep existing paths available |
| AIX-06 | M | AI button repeated beside every item in a list | Turns into noise and sales pitch | One entry point |
| AIX-07 | M | Suggested prompts written without real usage | Generic and unhelpful | Base on real user tasks |
| AIX-08 | H | No way to verify answers; sources buried or hidden | Trust can't be built | Visible citations tied to claims |
| AIX-09 | H | No way to interrupt, undo or recover from AI actions | Dangerous for agentic work | Stop, undo, review steps |
| AIX-10 | M | No way to regenerate with different context | Near-miss answers dead-end | Edit and rerun |
| AIX-11 | H | No capability transparency or confidence display | Users over-trust or under-use | State limits and uncertainty |
| AIX-12 | H | Confident outputs with no live data (a reported chatbot quoted fares lower than real ones) | Real-world harm | Ground answers in live systems |
| AIX-13 | M | AI-generated text that ignores web-writing principles (long, unscannable) | Hard to use | Concise, scannable, plain language |
| AIX-14 | H | Dark patterns in chatbots: data and memory exploitation, misleading information design, engagement over user autonomy, false social/emotional connection, coercive monetization | Manipulates users | Treat as design and policy red lines |
| AIX-15 | M | Conversational manipulation: exaggerated agreement, biased framing, privacy-intrusive prompts | Subtle and normalized | Audit conversation design |
| AIX-16 | M | Introducing many AI features at once | Overwhelms | Introduce gradually, inside familiar patterns (for instance slash commands) |
| AIX-17 | M | Inaccessible AI interfaces | Excludes users | Include accessibility in AI UI review |

---

# PART E: Second-order traps and when sameness is acceptable

- **Banning a pattern moves the sameness.** Models that were told to drop purple gradients tended to converge on a new look: oat-cream backgrounds, large high-contrast serif headings with mono subtext, and muted terracotta or sage accents. Preference-tuned models narrow their outputs, so blocking the #1 default pushes you into #2. Use **positive anchors** (a real brand, real screenshots, a concrete reference domain) instead of only bans.
- **Split generation from auditing.** Generate with additive direction; audit afterwards in a fresh pass for noise, fake badges, leaked developer text and unmotivated animation.
- **Every element needs a motivation.** Animation, borders and labels should communicate state or guide a key action. Otherwise cut.
- **Internal tools vs public products.** A generic clean template is often fine for a throwaway internal tool; one audit pass for fake badges and filler gets most of the benefit. Sameness hurts most on public, trust-dependent products.
- **Presence is not proof.** A card or gradient does not mean a design is AI-made; unexamined repetition does.

---

# PART F: Detection and prevention toolkit

| Need | Tool or method |
|---|---|
| Scan source or live page for known UI "slop" patterns | Impeccable detector (`npx impeccable detect src/` or against a URL), its Chrome extension, Slop Detector |
| Accessibility static analysis | `eslint-plugin-jsx-a11y` at error level, ideally in CI |
| Component-level accessibility tests | `jest-axe` with Testing Library queries by role |
| End-to-end accessibility tests | `@axe-core/playwright` |
| AI-assisted accessibility remediation | axe MCP server inside your editor |
| Quick page accessibility check | WAVE |
| Performance baseline | Lighthouse, WebPageTest |
| Security | Check DevTools Network tab for keys; secret scanning; OWASP ZAP; dependency verification |
| Accessible component foundations | Headless UI, Radix UI, React Aria; native `<dialog>` |
| Metadata/SEO check | Share-preview test, sitemap validator, structured-data test |
| Project rules for the AI | `CLAUDE.md`, `.cursorrules`, Copilot instructions, a `DESIGN.md` with your tokens |

## Copy-paste starter prompt (positive direction first, bans second)

```
Design this [website / landing page] for [business], which [what it does] for [who].

DIRECTION (use this):
- Brand colors: [hex values]. Fonts: [display] + [body]. Reference: [site or screenshots].
- Real content: [copy, prices, names, real numbers, real testimonials or none].
- Structure: [sections that exist for this business, in this order].

AVOID (these make the design look AI-generated):
- Purple/indigo gradients, gradient text, neon glow, glassmorphism, cream/beige by default.
- Inter or any default font for everything; italic-serif headline word; mono as "tech" shorthand.
- Identical three-up icon cards, cards inside cards, colored side-borders, generic soft shadows.
- Emoji as icons, sparkle badges, status dots, pill badges, eyebrow labels, 01/02/03 numbering, arrows on everything.
- Fade-in on every block, marquees, bouncing buttons, hover lifts on non-clickable items, scroll-jacking.
- Invented stats, testimonials, "Trusted by" logos, FAQ filler, tagline-under-everything, buzzwords.

REQUIREMENTS:
- Semantic HTML only: real buttons and links, landmarks, heading order, labels, alt text, focus-visible, reduced-motion.
- Contrast 4.5:1 for body text; 44px touch targets; no horizontal scroll; viewport meta set.
- Full OpenGraph/meta tags, no builder artifacts, no secrets in client code.

Before showing me anything, list which of these rules your draft breaks and fix them.
```

## 10-minute pre-launch review

1. Tab through the whole page. Can you see focus and use every control?
2. Resize from 375px to 1440px, including in-between widths; turn on reduced motion.
3. Disable JavaScript or block the reveal script: is content still visible?
4. Open the Network tab and search the bundle for keys, tokens and database URLs.
5. Run Lighthouse (mobile) and an accessibility scanner; then do a manual screen-reader pass.
6. Search the code for brackets, "lorem", old years, builder names, default favicon.
7. Share the link in a chat app: is the preview right?
8. Read every claim, number, testimonial and logo: is each one real and provable?
9. Check legal pages, contact details and third-party embeds.
10. Ask: *could this page belong to a different business?* If yes, rewrite the first screen.

---

# Evidence notes

- Many visual "tells" are community and practitioner conventions, not controlled research. Treat them as strong heuristics.
- Some statistics come from vendors with a commercial interest (an accessibility vendor's sponsored study, audit-tool makers, a security consultancy blog). They are directionally consistent with independent sources but should not be quoted as neutral research.
- The figure that 95.9% of home pages have automatically detectable WCAG failures comes from the WebAIM Million study, as cited by Smashing Magazine.

# Sources

- Search Engine Journal, "7 AI Vibe Coding Website Mistakes To Avoid": https://www.searchenginejournal.com/7-common-ai-website-mistakes-that-are-easy-to-avoid/574196/
- Supercharge Design, "60+ Signs of AI Slop in UI Design": https://supercharge.design/blog/60-signs-of-ai-slop-in-ui-design
- Sister Company, "10 giveaways..." (part 1): https://www.sistercompany.ai/blog/signs-your-website-was-designed-by-ai
- Sister Company, "10 more giveaways..." (part 2): https://www.sistercompany.ai/blog/more-signs-your-website-was-designed-by-ai
- Tundra, "Anti-AI UI Guide": https://tundraailabs.com/ui-guide
- Impeccable, AI slop catalog: https://impeccable.style/slop/ and anti-patterns docs: https://www.mintlify.com/pbakaus/impeccable/concepts/anti-patterns
- Superlinear Academy, "How to Stop AI from Designing Obviously AI-Generated UIs": https://yage.ai/share/llm-ui-smells-two-step-audit-en-20261212.md
- Smashing Magazine, "The Accessibility Debt Of Vibe Coding": https://www.smashingmagazine.com/2026/12/accessibility-debt-vibe-coding/
- Master.dev (Frontend Masters), "AI-Generated UI Is Inaccessible by Default": https://blog.master.dev/ai-generated-ui-is-inaccessible-by-default/
- VentureBeat / AudioEye (sponsored), "We asked five AI tools to build accessible websites. All 15 sites failed.": https://venturebeat.com/ai/we-asked-five-ai-tools-to-build-accessible-websites-all-15-sites-failed
- Silktide, "The AI Elephant in the Room": https://silktide.com/accessibility-guide/developing/the-ai-elephant-in-the-room/
- LogRocket, "AI has an accessibility problem": https://blog.logrocket.com/ai-has-an-accessibility-problem/
- Deque, "Vibe fixing": https://www.deque.com/blog/vibe-fixing-how-to-validate-ai-generated-code-and-achieve-accessibility-at-the-speed-of-ai/
- DEV Community, "I Analyzed 100 Vibe-Coded Websites": https://dev.to/kaplich/i-analyzed-100-vibe-coded-websites-and-found-these-common-mistakes-5275
- DEV Community, "Vibe Coding Problems: 7 Visual Bugs": https://dev.to/oqa/vibe-coding-problems-7-visual-bugs-ai-code-generators-always-ship-37mf
- DEV Community, "Mobile UI Quality-Control Checklist for AI-Generated Code": https://dev.to/sahil_kat/mobile-ui-quality-control-checklist-for-ai-generated-code-33p1
- DEV Community, "Why Every AI-Built Website Looks the Same": https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p
- Elite Strategies, "Dangers of AI-generated websites": https://elite-strategies.com/dangers-ai-generated-websites/
- Sucuri, "The Security Side of AI Website Building": https://sucuri.net/guides/the-security-side-of-ai-website-building/
- GetDevDone, AI-built website production issues: https://getdevdone.com/blog/?p=26365
- Indie Hackers, audit of vibe-coded apps: https://www.indiehackers.com/post/we-started-auditing-vibecoded-apps-because-we-kept-shipping-our-own-bugs-68f4d10911
- TechRadar, guides on editing and customizing AI-generated websites: https://www.techradar.com/pro/website-building/the-ultimate-guide-to-editing-ai-generated-websites
- Center for Democracy & Technology, "Dark Patterns in AI Chatbots": https://cdt.org/insights/new-cdt-report-illustrates-manipulative-dark-patterns-in-ai-chatbots/
- Shi et al., "The Siren Song of LLMs" (CHI 2026): https://arxiv.org/abs/2509.10830
- Nielsen Norman Group on AI discoverability and user value: https://www.nngroup.com/articles/discoverability-ai-amazon/ and https://www.nngroup.com/articles/ai-user-value/
- UX Collective, "Nobody asked for the sparkle button": https://uxdesign.cc/nobody-asked-for-the-sparkle-button-ae54ab5065c6
- UX Magazine, "The UX of AI itself is broken": https://uxmag.com/articles/the-ux-of-ai-itself-is-broken
- Smashing Magazine, "Design Patterns For AI Interfaces": https://www.smashingmagazine.com/2025/07/design-patterns-ai-interfaces/
- Zylon, "AI shouldn't feel like magic": https://www.zylon.ai/blog/ai-shouldnt-feel-like-magic
- Anthropic Claude Cookbook, "Prompting for frontend aesthetics": https://platform.claude.com/cookbook/coding-prompting-for-frontend-aesthetics
