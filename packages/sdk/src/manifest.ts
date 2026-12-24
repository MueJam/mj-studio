import { FLICKS_PER_SECOND } from "./flicks";
import { SDK_VERSION } from "./timeline";

/** Default maximum number of symbol entries returned by `discover()`. */
export const DEFAULT_DISCOVER_LIMIT = 6;

/** Hard upper bound of symbol entries returned by `discover()` to protect context budgets. */
export const MAX_DISCOVER_LIMIT = 12;

/** Ultra-compact, high-signal Code Mode system prompt (`<= 1,000` estimated tokens CI gate). */
export const CODE_MODE_BASELINE_PROMPT = [
  `Muejam Code Mode (@muejam/sdk v${SDK_VERSION})`,
  "Loop:",
  "- Call discover(query) to fetch SDK symbol signatures on demand (<= 12 matches; empty query lists categories).",
  '- Run execute(code, mode) with mode="dry_run" (validate/estimate) or mode="propose" (emit DeltaBundle for human review).',
  "Direct single-turn reads (no discover needed):",
  "- getSummary(): ProjectSummary (revision, dims, fpsNum/fpsDen, colorSpace, durationFlicks, counts).",
  "- getSelection(): SelectionSnapshot (selectedClipIds, selectedTrackId, rangeStartFlicks, rangeEndFlicks).",
  "- getPlayheadFrame(): PlayheadSnapshot (playheadFlicks, frameIndex, fpsNum, fpsDen).",
  "Timebase (Flicks):",
  `- 1 s = ${FLICKS_PER_SECOND} Flicks (int53 JS number, <= 2^53-1); never serialize BigInt in JSON.`,
  "- Duration >= 1, starts/in-points >= 0; use secondsToFlicks, msToFlicks, frameIndexToFlicks, addFlicks, subFlicks.",
  "Pure generate rule:",
  "- tx.generate(intent) is pure and declarative: zero network, I/O, or billing side effects inside execute().",
  "- Returns a deterministic GenerateIntentId placeholder handle for anchors and follow-up ops.",
  "Space & anchors:",
  "- Normalized +x right, +y down, CW +rotationRad; FitMode binds strictly to master dims.",
  "- Content anchors lock overlays/captions to parent sourcePtsFlicks.",
  "Limits: deterministic JS only; no eval, DOM, Node, or external imports.",
].join("\n");

/** Kind tag distinguishing runtime exports from TypeScript-only contracts. */
export type SdkSymbolKind = "value" | "type";

/** Progressive-disclosure catalog entry for a single `@muejam/sdk` symbol. */
export interface SdkSymbolEntry {
  readonly name: string;
  readonly kind: SdkSymbolKind;
  readonly category: string;
  readonly signature: string;
  readonly summary: string;
  readonly keywords: readonly string[];
  readonly sinceVersion: string;
}

/** Optional query controls for `discover()`. */
export interface DiscoverOptions {
  readonly limit?: number;
  readonly category?: string;
}

/** Category roll-up returned when `discover("")` runs an empty-query overview. */
export interface DiscoverCategorySummary {
  readonly category: string;
  readonly count: number;
  readonly sampleSymbols: readonly string[];
}

/** Bounded response payload returned by `discover()`. */
export interface DiscoverResult {
  readonly query: string;
  readonly totalMatches: number;
  readonly truncated: boolean;
  readonly entries: readonly SdkSymbolEntry[];
  readonly categories: readonly DiscoverCategorySummary[];
}

function sym(row: string): SdkSymbolEntry {
  const parts = row.split("|");
  const name = parts[0] ?? "";
  const kind: SdkSymbolKind = parts[1] === "type" ? "type" : "value";
  const category = parts[2] ?? "";
  const signature = parts[3] ?? "";
  const summary = parts[4] ?? "";
  const keywords = (parts[5] ?? "").split(",").filter((kw) => kw.length > 0);
  return { name, kind, category, signature, summary, keywords, sinceVersion: SDK_VERSION };
}

// Compact row schema: "name|kind|category|signature|summary|comma,keywords"
const RAW_CATALOG_ROWS: readonly string[] = [
  // timebase
  "FLICKS_PER_SECOND|value|timebase|const FLICKS_PER_SECOND = 705_600_000|Flicks ticks per second (Eq. 1).|flicks,timebase,hz,rate",
  "MAX_FLICKS_INT53|value|timebase|const MAX_FLICKS_INT53: number|Max safe positive int53 Flicks (~147.75d).|max,int53,overflow,bounds",
  "MIN_FLICKS_INT53|value|timebase|const MIN_FLICKS_INT53: number|Min safe negative int53 Flicks (~-147.75d).|min,int53,overflow,bounds",
  "flicks|value|timebase|(value: number) => Flicks|Brand signed int53 Flicks value.|flicks,brand,signed,delta",
  "nonNegativeFlicks|value|timebase|(value: number) => NonNegativeFlicks|Brand int53 Flicks >= 0.|flicks,start,inpoint,nonnegative",
  "durationFlicks|value|timebase|(value: number) => DurationFlicks|Brand strictly positive Flicks >= 1.|duration,clip,positive,flicks",
  "secondsToFlicks|value|timebase|(seconds: number) => Flicks|Convert seconds to exact int53 Flicks.|seconds,convert,flicks,time",
  "flicksToSeconds|value|timebase|(value: Flicks) => number|Convert int53 Flicks to seconds.|seconds,convert,flicks,time",
  "msToFlicks|value|timebase|(durationMs: number) => Flicks|Convert milliseconds to int53 Flicks.|ms,milliseconds,convert,flicks",
  "frameIndexToFlicks|value|timebase|(frameIndex: number, fpsNum: number, fpsDen: number) => Flicks|Convert rational fps frame index to Flicks.|frame,fps,rational,flicks,ntsc",
  "addFlicks|value|timebase|(a: Flicks, b: Flicks) => Flicks|Overflow-checked Flicks addition.|add,sum,arithmetic,overflow",
  "subFlicks|value|timebase|(a: Flicks, b: Flicks) => Flicks|Overflow-checked Flicks subtraction.|sub,diff,arithmetic,overflow",
  "spanDurationFlicks|value|timebase|(start: NonNegativeFlicks, end: NonNegativeFlicks) => Flicks|Signed delta end - start for spans.|span,delta,duration,range",
  // ids
  "clipId|value|ids|(value: string) => ClipId|Brand validated clip ID (1..128 chars).|clip,id,brand",
  "trackId|value|ids|(value: string) => TrackId|Brand validated track ID (1..128 chars).|track,id,brand",
  "assetSha256|value|ids|(value: string) => AssetSha256|Brand lowercase 64-hex SHA-256 digest.|asset,sha256,hash,digest",
  "transactionId|value|ids|(value: string) => TransactionId|Brand validated transaction/bundle ID.|transaction,bundle,id",
  "generateIntentId|value|ids|(value: string) => GenerateIntentId|Brand GenerateIntent placeholder handle.|generate,intent,id,placeholder",
  "revisionNumber|value|ids|(value: number) => RevisionNumber|Brand non-negative timeline revision.|revision,version,optimistic",
  "credits|value|ids|(value: number) => Credits|Brand non-negative integer credit amount.|credits,billing,cost,budget",
  // schema & enums
  'SDK_VERSION|value|schema|const SDK_VERSION = "0.1.0"|Semantic version of @muejam/sdk.|version,sdk',
  "SCHEMA_VERSION|value|schema|const SCHEMA_VERSION = 1|Wire schema version for envelopes.|schema,version,wire",
  'ExecuteMode|value|schema|{ DryRun: "dry_run", Propose: "propose" }|Code Mode execution modes.|execute,dry_run,propose,mode',
  "TransactionActor|value|schema|{ Human, Agent, Script, Plugin, System }|Transaction provenance actor enum.|actor,provenance,transaction",
  "TrackKind|value|schema|{ Main, Overlay, Audio, Caption }|Timeline track role enum.|track,main,overlay,audio,caption",
  "MediaKind|value|schema|{ Video, Image, Audio, Vector, Caption, Generator }|Discriminated media kind enum.|media,video,audio,caption,image",
  "FitMode|value|schema|{ Contain, Cover, Native }|Proxy-invariant master fit policy (Eq. 2).|fit,proxy,master,transform",
  'OrphanAnchorPolicy|value|schema|{ Detach: "detach", CascadeDelete: "cascade_delete" }|Orphan-anchor policy on ripple/trim.|ripple,orphan,anchor,detach,cascade',
  "ColorSpaceId|value|schema|{ Rec709, Bt2020Pq, Bt2020Hlg }|Working color space identifiers.|color,hdr,rec709,bt2020",
  'AspectRatioPreset|value|schema|{ "16:9", "9:16", "1:1", "4:5" }|Canonical output aspect ratios.|aspect,ratio,vertical,landscape',
  "GenerateIntentKind|value|generate|{ BrollVideo, VoiceoverTts, ImageAsset, MusicBed, SfxClip, CaptionTranslate }|Declarative GenerateIntent kinds.|generate,intent,broll,tts,music,sfx",
  "createDefaultTransform|value|schema|(fitMode?: FitMode) => SpatialTransform|Centered proxy-invariant transform (Eq. 2).|transform,spatial,default,fit",
  // read lenses & host types
  "ISdkTimelineReadView|type|read_lens|interface ISdkTimelineReadView|Read-only timeline lens for sandboxes.|read,lens,timeline,summary,selection,playhead",
  "ISdkSemanticReadView|type|read_lens|interface ISdkSemanticReadView|Read-only ASR transcript/silence lens.|read,lens,semantic,transcript,silence,asr",
  "ICodeModeHost|type|read_lens|interface ICodeModeHost|Host bridge exposing lenses and ExecuteMode.|host,bridge,read,lens,sandbox,mode",
  "TranscriptWord|type|semantic|interface TranscriptWord|Word-level ASR interval [start, end).|transcript,word,asr,timestamp,speaker",
  "SilenceSpan|type|semantic|interface SilenceSpan|Detected silence span for rough cuts.|silence,span,cut,peak,asr",
  "ProjectSummary|type|read_lens|interface ProjectSummary|getSummary() project overview snapshot.|summary,read,lens,project,revision",
  "SelectionSnapshot|type|read_lens|interface SelectionSnapshot|getSelection() clips and range snapshot.|selection,read,lens,selected,range",
  "PlayheadSnapshot|type|read_lens|interface PlayheadSnapshot|getPlayheadFrame() position and frame.|playhead,frame,read,lens,position",
  "ClipSpec|type|timeline|interface ClipSpec|Timeline clip descriptor for reads/ops.|clip,spec,track,speed,anchor",
  "SpatialTransform|type|timeline|interface SpatialTransform|Normalized screen-space transform (Eq. 2).|transform,position,scale,rotation,opacity",
  "ContentAnchor|type|timeline|interface ContentAnchor|Source PTS anchor locking overlays (Eq. 3).|anchor,orphan,ripple,pts,overlay",
  // recipes & brand kit
  "EditingRecipe|type|recipes|interface EditingRecipe|Shareable JSON recipe with caption, ducking, silence.|recipe,ducking,silence,caption,preset",
  "BrandKit|type|recipes|interface BrandKit|Creator brand palette, fonts, PNG/WebP logo.|brand,kit,palette,logo,font,caption",
  "MAX_RECIPE_PAYLOAD_BYTES|value|recipes|const MAX_RECIPE_PAYLOAD_BYTES: 32_768|Maximum UTF-8 byte size for EditingRecipe JSON.|recipe,max,bytes,size,cap",
  "MIN_SILENCE_PADDING_MS|value|recipes|const MIN_SILENCE_PADDING_MS: 30|Minimum silence excision pad in ms (REQ-SEM-02).|silence,padding,min,ms",
  "MAX_SILENCE_PADDING_MS|value|recipes|const MAX_SILENCE_PADDING_MS: 150|Maximum silence excision pad in ms (REQ-SEM-02).|silence,padding,max,ms",
  "RECIPE_SLUG_REGEX|value|recipes|const RECIPE_SLUG_REGEX: RegExp|Allowed public recipe slug format.|recipe,slug,regex,url",
  "HEX_COLOR_REGEX|value|recipes|const HEX_COLOR_REGEX: RegExp|Allowed #RRGGBB or #RRGGBBAA hex color regex.|color,hex,regex,caption",
  "ALLOWED_FONT_IDS|value|recipes|const ALLOWED_FONT_IDS: readonly string[]|Curated allowlisted caption/brand font families.|font,allowlist,caption,brand",
  "utf8ByteLength|value|recipes|(value: string) => number|Pure-JS UTF-8 byte length check for JSON caps.|utf8,bytes,size,cap,json",
  "validateEditingRecipe|value|recipes|(recipe: EditingRecipe) => ValidationResult|Validate EditingRecipe bounds (ducking, silence, slug).|recipe,validate,ducking,silence,padding",
  "validateBrandKit|value|recipes|(kit: BrandKit) => ValidationResult|Validate BrandKit colors, fonts, PNG/WebP logo.|brand,kit,validate,logo,mime",
  // generate intents & credits
  "GenerateIntent|type|generate|interface GenerateIntent|Pure placeholder emitted by tx.generate().|generate,intent,placeholder,pure,credits",
  "MAX_INTENT_PROMPT_CHARS|value|generate|const MAX_INTENT_PROMPT_CHARS: 2_000|Maximum prompt character length per GenerateIntent.|generate,intent,prompt,max,chars",
  "MAX_METADATA_SCAN_DEPTH|value|generate|const MAX_METADATA_SCAN_DEPTH: 8|Maximum nested metadata depth for secret scan.|metadata,secret,scan,depth",
  "DEFAULT_CREDIT_RATES|value|generate|const DEFAULT_CREDIT_RATES|GTM §4.2 default credit rates (0/2/10/40).|credits,rate,generate,intent,billing",
  "validateGenerateIntent|value|generate|(intent: GenerateIntent) => ValidationResult|Validate declarative GenerateIntent fields and secrets.|generate,intent,validate,pure,placeholder",
  'computeEstimatedCredits|value|generate|(intents: readonly Pick<GenerateIntent, "estimatedCreditsMax">[]) => Credits|Sum estimatedCreditsMax across intents safely.|credits,estimate,generate,intent,billing',
  "estimateDefaultIntentCredits|value|generate|(kind: GenerateIntentKind, durationFlicks: DurationFlicks) => Credits|Estimate single intent credits via GTM defaults.|credits,estimate,default,generate,intent",
  // transaction builder & delta bundle
  "TransactionBuilder|value|transactions|class TransactionBuilder|Build atomic timeline ops, ripples, applyRecipe, intents.|transaction,builder,ripple,orphan,recipe,generate",
  "createDeltaBundle|value|transactions|(input: DeltaBundleInput) => DeltaBundle|Seal transactions and intents into frozen DeltaBundle.|delta,bundle,seal,transaction,propose",
  "MAX_CANONICAL_JSON_DEPTH|value|transactions|const MAX_CANONICAL_JSON_DEPTH: 32|Maximum nesting depth for canonicalizeJson.|canonical,json,depth,limit",
  "MAX_CANONICAL_JSON_NODES|value|transactions|const MAX_CANONICAL_JSON_NODES: 10_000|Maximum visited nodes preventing DAG DoS.|canonical,json,nodes,dag,limit",
  "canonicalizeJson|value|transactions|(value: unknown) => string|Deterministic sorted-key JSON serializer.|canonical,json,hash,deterministic",
  "validateDeltaBundle|value|transactions|(bundle: DeltaBundle) => ValidationResult|Validate DeltaBundle schema, intent parity, recipes, credits.|delta,bundle,validate,schema,parity,credits",
  // components / remotion-style compositions / three.js
  "defineComponent|value|components|(input: DefineComponentInput) => ComponentDefinition|Build and validate a reusable frozen component definition.|component,define,remotion,composition,reusable",
  "AbsoluteFill|value|components|(options?) => ComponentElement|Root/container element filling its parent bounds.|component,layout,absolute,container",
  "Sequence|value|components|(options) => ComponentElement|Time-windowed element group (from/durationInFrames).|component,sequence,time,frame,remotion",
  "Rect|value|components|(options) => ComponentElement|Rectangle shape element with fill/stroke/radius.|component,rect,shape,draw",
  "Circle|value|components|(options) => ComponentElement|Circle shape element.|component,circle,shape,draw",
  "Text|value|components|(options) => ComponentElement|Text element with props bindings and keyframes.|component,text,title,caption,typography",
  "Image|value|components|(options) => ComponentElement|Image layer bound to a safe assetId or same-origin src.|component,image,media,asset",
  "Video|value|components|(options) => ComponentElement|Video layer bound to a safe assetId or same-origin src.|component,video,media,asset",
  "Audio|value|components|(options) => ComponentElement|Audio layer marker bound to a safe asset.|component,audio,media,asset",
  "ThreeScene|value|components|(scene: ThreeSceneSpec, options?) => ComponentElement|Declarative three.js 3D scene element.|component,three,3d,webgl,scene,mesh",
  "ComponentRef|value|components|(componentId, options?) => ComponentElement|Nested reusable component instance.|component,ref,nested,instance",
  "HostWidget|value|components|(hostWidgetId, options?) => ComponentElement|Instance of a trusted host-registered React widget.|component,host,widget,react",
  "Keyframes|value|components|(frames: readonly Keyframe[]) => KeyframesSpec|Frozen keyframe animation sequence.|component,keyframes,animation,curve,easing",
  "interpolate|value|components|(frame, inputRange, outputRange, options?) => number|Remotion-style numeric interpolation with easing/extrapolation.|component,interpolate,animation,frame,easing",
  "spring|value|components|(options: SpringOptions) => number|Deterministic damped spring animation value.|component,spring,animation,physics,fps",
  "evaluateComposition|value|components|(definition, options) => RenderScene|Pure frame evaluation into deterministic RenderScene.|component,evaluate,render,scene,preview",
  "validateComponentDefinition|value|components|(def, registry?) => ValidationResult|Validate a component AST, props, keyframes and refs.|component,validate,ast,security,limits",
  "validateThreeScene|value|components|(scene: unknown) => ValidationResult|Validate a declarative three.js scene spec.|component,three,3d,validate,scene",
  "ComponentDefinition|type|components|interface ComponentDefinition|Frozen serializable component definition.|component,definition,ast,type",
  "ComponentElement|type|components|interface ComponentElement|Serializable element AST node.|component,element,ast,node",
  "RenderScene|type|components|interface RenderScene|Evaluated frame output consumed by React/SVG and canvas renderers.|component,render,scene,frame,output",
  "ThreeSceneSpec|type|components|interface ThreeSceneSpec|Declarative camera/lights/meshes scene spec.|component,three,3d,scene,mesh,camera",
  "Group|value|components|(options) => ComponentElement|Positioned container group with transforms and children.|component,group,layout,container",
  "Line|value|components|(options) => ComponentElement|Line shape element.|component,line,shape,draw",
  "Path|value|components|(options) => ComponentElement|SVG path shape element.|component,path,shape,svg",
  "ANIMATABLE_PROPERTIES|value|components|const ANIMATABLE_PROPERTIES|Property names supported by element keyframes.|component,animation,keyframes,properties",
  "COMPONENT_SCHEMA_VERSION|value|components|const COMPONENT_SCHEMA_VERSION = 1|Component AST schema version.|component,schema,version",
  "CONTAINER_TYPES|value|components|const CONTAINER_TYPES|Element types that accept children.|component,container,types",
  "EASING_NAMES|value|components|const EASING_NAMES|Named animation easing functions.|component,easing,animation,curve",
  "ELEMENT_TYPES|value|components|const ELEMENT_TYPES|All declarative component element types.|component,elements,types",
  "MAX_COMPONENT_DEPTH|value|components|const MAX_COMPONENT_DEPTH = 16|Maximum component AST nesting depth.|component,limit,depth",
  "MAX_COMPONENT_ID_CHARS|value|components|const MAX_COMPONENT_ID_CHARS = 64|Maximum component identifier length.|component,limit,id",
  "MAX_COMPONENT_KEYFRAMES|value|components|const MAX_COMPONENT_KEYFRAMES = 64|Maximum keyframes per animated property.|component,limit,keyframes",
  "MAX_COMPONENT_NODES|value|components|const MAX_COMPONENT_NODES = 500|Maximum nodes per component definition.|component,limit,nodes",
  "MAX_COMPONENT_TEXT_CHARS|value|components|const MAX_COMPONENT_TEXT_CHARS = 2_000|Maximum text element length.|component,limit,text",
  "freezeJsonClone|value|components|(value: T) => T|Deep-clone and deep-freeze plain JSON data.|component,freeze,json,clone",
  "applyEasing|value|components|(spec, progress) => number|Apply named or cubic-bezier easing to progress.|component,easing,curve,cubic",
  "cubicBezierEasing|value|components|(x1, y1, x2, y2) => CubicBezier|Create a frozen cubic-bezier easing tuple.|component,easing,cubic,bezier",
  "evaluateKeyframes|value|components|(spec, frame) => number | string|Evaluate numeric or color keyframes at a frame.|component,keyframes,animation,color",
  "MAX_THREE_LIGHTS|value|components|const MAX_THREE_LIGHTS = 8|Maximum lights in a 3D scene spec.|component,three,light,limit",
  "MAX_THREE_MESHES|value|components|const MAX_THREE_MESHES = 64|Maximum meshes in a 3D scene spec.|component,three,mesh,limit",
  "MAX_THREE_SCENE_DEPTH|value|components|const MAX_THREE_SCENE_DEPTH = 4|Maximum 3D scene JSON nesting depth.|component,three,depth,limit",
  "normalizeThreeScene|value|components|(scene) => ThreeSceneSpec|Fill defaults for a validated 3D scene.|component,three,normalize,scene",
  "THREE_LIGHT_TYPES|value|components|const THREE_LIGHT_TYPES|Supported 3D light types.|component,three,light,types",
  "THREE_PRIMITIVES|value|components|const THREE_PRIMITIVES|Supported 3D primitive types.|component,three,primitive,mesh",
  "validateComponentLibrary|value|components|(components, registry?) => ValidationResult|Validate component ids, ASTs and reference cycles.|component,validate,library,cycles",
  // studio creative primitives (T-046)
  "CAPTION_TEMPLATE_IDS|value|captions|const CAPTION_TEMPLATE_IDS|Built-in caption template identifiers.|caption,template,id",
  "CAPTION_TEMPLATES|value|captions|const CAPTION_TEMPLATES|Built-in RTL/LTR caption style templates.|caption,template,style,rtl",
  "getCaptionTemplateById|value|captions|(id: string) => CaptionTemplateSpec | undefined|Look up caption template by id.|caption,template,lookup",
  "applyCaptionTemplate|value|captions|(templateId, overrides?) => CaptionStyle|Apply caption template with optional overrides.|caption,template,apply,style",
  "MOTION_PACK_IDS|value|motion|const MOTION_PACK_IDS|Six Studio motion pack identifiers.|motion,pack,id",
  "MOTION_PACKS|value|motion|const MOTION_PACKS|Curated Studio motion asset packs.|motion,pack,stickers,callouts",
  "MOTION_ITEM_CATEGORIES|value|motion|const MOTION_ITEM_CATEGORIES|Motion pack item category enum values.|motion,category,icon,shape",
  "getMotionPackById|value|motion|(id: string) => MotionPackSpec | undefined|Look up motion pack by id.|motion,pack,lookup",
  "listMotionPackItems|value|motion|(packId, category?) => readonly MotionPackItem[]|List items in a motion pack.|motion,pack,items,list",
  "findMotionPackItem|value|motion|(itemId: string) => MotionPackItem | undefined|Find a motion pack item by id.|motion,pack,item,find",
  "THUMBNAIL_PRESET_IDS|value|thumbnails|const THUMBNAIL_PRESET_IDS|YouTube/Shorts/Square thumbnail preset ids.|thumbnail,preset,id",
  "THUMBNAIL_PRESETS|value|thumbnails|const THUMBNAIL_PRESETS|Thumbnail canvas dimension presets.|thumbnail,preset,youtube,shorts",
  "THUMBNAIL_TYPOGRAPHY_PAIRINGS|value|thumbnails|const THUMBNAIL_TYPOGRAPHY_PAIRINGS|Arabic/Latin thumbnail font pairings.|thumbnail,font,arabic,typography",
  "getThumbnailPresetById|value|thumbnails|(id: string) => ThumbnailPreset | undefined|Look up thumbnail canvas preset by id.|thumbnail,preset,lookup",
  "getThumbnailTypographyPairingById|value|thumbnails|(id: string) => ThumbnailTypographyPairing | undefined|Look up typography pairing by id.|thumbnail,font,lookup",
  "TOOL_IDS|value|tools|const TOOL_IDS|Eleven standalone AI tool identifiers.|tools,ai,id,registry",
  "TOOLS_REGISTRY|value|tools|const TOOLS_REGISTRY|Single source of truth for standalone AI tools.|tools,ai,registry,credits",
  "getToolById|value|tools|(id: string) => ToolRegistryEntry | undefined|Look up standalone AI tool by id.|tools,ai,lookup",
  "listToolsByCategory|value|tools|(category: string) => readonly ToolRegistryEntry[]|List AI tools by category.|tools,ai,category,list",
  "buildToolHref|value|tools|(params) => string|Build localized standalone AI tool href.|tools,ai,href,route",
  "TRANSITION_IDS|value|transitions|const TRANSITION_IDS|Built-in clip transition identifiers.|transition,id,cut,dissolve",
  "TRANSITION_REGISTRY|value|transitions|const TRANSITION_REGISTRY|Built-in transitions with Flicks durations.|transition,registry,flicks,duration",
  "getTransitionById|value|transitions|(id: string) => TransitionSpec | undefined|Look up transition spec by id.|transition,lookup",
  "clampTransitionDurationFlicks|value|transitions|(id, durationFlicks) => DurationFlicks|Clamp transition duration to allowed Flicks range.|transition,clamp,flicks,duration",
  // manifest / discovery
  "DEFAULT_DISCOVER_LIMIT|value|discovery|const DEFAULT_DISCOVER_LIMIT: 6|Default discover() result cap.|discover,limit,default",
  "MAX_DISCOVER_LIMIT|value|discovery|const MAX_DISCOVER_LIMIT: 12|Maximum discover() result cap.|discover,limit,max",
  "CODE_MODE_BASELINE_PROMPT|value|discovery|const CODE_MODE_BASELINE_PROMPT: string|Compact Code Mode system prompt (<= 1k tokens).|prompt,system,code,mode,tokens",
  "SDK_SYMBOL_CATALOG|value|discovery|const SDK_SYMBOL_CATALOG: readonly SdkSymbolEntry[]|Searchable index of all @muejam/sdk symbols.|catalog,manifest,symbols,discover",
  "discover|value|discovery|(query: string, options?: DiscoverOptions) => DiscoverResult|Progressive symbol lookup capped at 12 entries.|discover,search,lookup,manifest",
  "estimatePromptTokens|value|discovery|(text: string) => number|Conservative upper-bound token estimator.|tokens,estimate,prompt,budget",
];

/** Searchable progressive-disclosure catalog of `@muejam/sdk` values and read/host types. */
export const SDK_SYMBOL_CATALOG: readonly SdkSymbolEntry[] = RAW_CATALOG_ROWS.map(sym);

/** Conservative upper-bound token estimator with zero WASM tokenizer dependency. */
export function estimatePromptTokens(text: string): number {
  if (text.length === 0) {
    return 0;
  }
  const byChars = Math.ceil(text.length / 3.2);
  const parts = text.match(/[A-Za-z0-9_]+|[^\sA-Za-z0-9_]/g);
  const bySplits = parts === null ? 0 : parts.length;
  return Math.max(byChars, bySplits);
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined || !Number.isFinite(limit)) {
    return DEFAULT_DISCOVER_LIMIT;
  }
  const floored = Math.floor(limit);
  if (floored < 1) {
    return 1;
  }
  return Math.min(floored, MAX_DISCOVER_LIMIT);
}

function tokenizeQuery(query: string): string[] {
  const raw = query.toLowerCase().split(/[^a-z0-9_]+/);
  const seen = new Set<string>();
  const tokens: string[] = [];
  for (const part of raw) {
    if (part.length > 0 && !seen.has(part)) {
      seen.add(part);
      tokens.push(part);
    }
  }
  return tokens;
}

function scoreToken(entry: SdkSymbolEntry, lowerName: string, token: string): number {
  let score = 0;
  if (lowerName === token) {
    score += 30;
  } else if (lowerName.includes(token)) {
    score += 15;
  }
  if (entry.keywords.includes(token)) {
    score += 12;
  } else if (entry.keywords.some((kw) => kw.includes(token))) {
    score += 6;
  }
  if (entry.category.toLowerCase().includes(token)) {
    score += 8;
  }
  if (entry.summary.toLowerCase().includes(token)) {
    score += 4;
  }
  if (entry.signature.toLowerCase().includes(token)) {
    score += 3;
  }
  return score;
}

function scoreEntry(entry: SdkSymbolEntry, fullQuery: string, tokens: readonly string[]): number {
  const lowerName = entry.name.toLowerCase();
  let score = lowerName === fullQuery ? 100 : 0;
  for (const token of tokens) {
    score += scoreToken(entry, lowerName, token);
  }
  return score;
}

function buildCategoryOverview(categoryFilter: string | undefined): DiscoverCategorySummary[] {
  const grouped = new Map<string, string[]>();
  const lowerFilter = categoryFilter?.trim().toLowerCase();
  for (const entry of SDK_SYMBOL_CATALOG) {
    if (lowerFilter && entry.category.toLowerCase() !== lowerFilter) {
      continue;
    }
    const list = grouped.get(entry.category);
    if (list === undefined) {
      grouped.set(entry.category, [entry.name]);
    } else {
      list.push(entry.name);
    }
  }
  const overview: DiscoverCategorySummary[] = [];
  for (const [category, names] of grouped) {
    overview.push({ category, count: names.length, sampleSymbols: names.slice(0, 3) });
  }
  return overview.sort((a, b) => a.category.localeCompare(b.category));
}

/** Progressive symbol lookup; empty query returns category overview with zero dumped signatures. */
export function discover(query: string, options?: DiscoverOptions): DiscoverResult {
  const trimmed = query.trim();
  const categoryFilter = options?.category?.trim().toLowerCase();
  if (trimmed.length === 0) {
    return {
      query: "",
      totalMatches: 0,
      truncated: false,
      entries: [],
      categories: buildCategoryOverview(categoryFilter),
    };
  }
  const limit = clampLimit(options?.limit);
  const fullQuery = trimmed.toLowerCase();
  const tokens = tokenizeQuery(trimmed);
  const scored: { readonly entry: SdkSymbolEntry; readonly score: number }[] = [];
  for (const entry of SDK_SYMBOL_CATALOG) {
    if (categoryFilter && entry.category.toLowerCase() !== categoryFilter) {
      continue;
    }
    const score = scoreEntry(entry, fullQuery, tokens);
    if (score > 0) {
      scored.push({ entry, score });
    }
  }
  scored.sort((a, b) =>
    b.score !== a.score ? b.score - a.score : a.entry.name.localeCompare(b.entry.name),
  );
  return {
    query: trimmed,
    totalMatches: scored.length,
    truncated: scored.length > limit,
    entries: scored.slice(0, limit).map((item) => item.entry),
    categories: [],
  };
}
