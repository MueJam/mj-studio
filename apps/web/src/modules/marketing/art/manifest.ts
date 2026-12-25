import type { Locale } from "../../../lib/locale";
import type { ArtAssetEntry } from "./art-picture";

export interface OgAssetEntry {
  readonly id: string;
  readonly src: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly locale: Locale;
  readonly alt: string;
}

export const ART_MANIFEST = {
  plateTiger: {
    id: "plate-tiger",
    kind: "plate",
    claimScope: "decorative",
    aspect: "4/5",
    width: 1024,
    height: 1280,
    sizes: "(min-width: 1024px) 42vw, 92vw",
    avif: [
      { src: "/art/plates/plate-tiger-480.avif", width: 480, height: 600, bytes: 34139 },
      { src: "/art/plates/plate-tiger-768.avif", width: 768, height: 960, bytes: 74519 },
      { src: "/art/plates/plate-tiger-1024.avif", width: 1024, height: 1280, bytes: 126284 },
    ],
    webp: [
      { src: "/art/plates/plate-tiger-480.webp", width: 480, height: 600, bytes: 57174 },
      { src: "/art/plates/plate-tiger-768.webp", width: 768, height: 960, bytes: 124216 },
      { src: "/art/plates/plate-tiger-1024.webp", width: 1024, height: 1280, bytes: 196774 },
    ],
    fallbackSrc: "/art/plates/plate-tiger-1024.webp",
    alt: {
      en: "Cairo-blue block print of a person covering their eyes beneath a wide-brimmed hat overflowing with flowers, birds, a rabbit and a curled tiger on warm cream paper.",
      ar: "طبعة فنية باللون الأزرق القاهري لشخص يغطي عينيه أسفل قبعة عريضة الحواف تعلوها أزهار وطيور وأرنب ونمر ملتف على ورق كريمي دافئ.",
    },
  },
  plateDancer: {
    id: "plate-dancer",
    kind: "plate",
    claimScope: "decorative",
    aspect: "3/4",
    width: 952,
    height: 1280,
    sizes: "(min-width: 1024px) 38vw, 92vw",
    avif: [
      { src: "/art/plates/plate-dancer-480.avif", width: 480, height: 645, bytes: 66730 },
      { src: "/art/plates/plate-dancer-768.avif", width: 768, height: 1033, bytes: 137072 },
      { src: "/art/plates/plate-dancer-952.avif", width: 952, height: 1280, bytes: 186667 },
    ],
    webp: [
      { src: "/art/plates/plate-dancer-480.webp", width: 480, height: 645, bytes: 95908 },
      { src: "/art/plates/plate-dancer-768.webp", width: 768, height: 1033, bytes: 215832 },
      { src: "/art/plates/plate-dancer-952.webp", width: 952, height: 1280, bytes: 287360 },
    ],
    fallbackSrc: "/art/plates/plate-dancer-952.webp",
    alt: {
      en: "Woodcut-style painting of a whirling dancer in patterned teal and cream robes against ochre and oxblood blocks.",
      ar: "لوحة بأسلوب الحفر على الخشب لدرويش مولوي يدور برداء مزخرف أمام مربعات لونية بدرجات الطوبي والأوكر والأزرق الداكن.",
    },
  },
  plateRooftop: {
    id: "plate-rooftop",
    kind: "plate",
    claimScope: "decorative",
    aspect: "10/14",
    width: 1000,
    height: 1413,
    sizes: "(min-width: 1024px) 34vw, 92vw",
    avif: [
      { src: "/art/plates/plate-rooftop-480.avif", width: 480, height: 678, bytes: 18132 },
      { src: "/art/plates/plate-rooftop-768.avif", width: 768, height: 1085, bytes: 34174 },
      { src: "/art/plates/plate-rooftop-1000.avif", width: 1000, height: 1413, bytes: 50172 },
    ],
    webp: [
      { src: "/art/plates/plate-rooftop-480.webp", width: 480, height: 678, bytes: 28006 },
      { src: "/art/plates/plate-rooftop-768.webp", width: 768, height: 1085, bytes: 53064 },
      { src: "/art/plates/plate-rooftop-1000.webp", width: 1000, height: 1413, bytes: 80864 },
    ],
    fallbackSrc: "/art/plates/plate-rooftop-1000.webp",
    alt: {
      en: "Illustrated Cairo rooftop pigeon loft above warm brick apartments with flocks rising into a calm dawn sky.",
      ar: "رسم توضيحي لغية حمام فوق سطح مبنى طوبي في القاهرة مع أسراب تطير في سماء هادئة وقت الفجر.",
    },
  },
  illustrationEdit: {
    id: "illustration-edit",
    kind: "illustration",
    claimScope: "live-edit",
    aspect: "4/3",
    width: 1024,
    height: 768,
    sizes: "(min-width: 1024px) 46vw, 92vw",
    avif: [
      {
        src: "/art/illustrations/illustration-edit-480.avif",
        width: 480,
        height: 360,
        bytes: 10259,
      },
      {
        src: "/art/illustrations/illustration-edit-768.avif",
        width: 768,
        height: 576,
        bytes: 24013,
      },
      {
        src: "/art/illustrations/illustration-edit-1024.avif",
        width: 1024,
        height: 768,
        bytes: 41579,
      },
    ],
    webp: [
      {
        src: "/art/illustrations/illustration-edit-480.webp",
        width: 480,
        height: 360,
        bytes: 18026,
      },
      {
        src: "/art/illustrations/illustration-edit-768.webp",
        width: 768,
        height: 576,
        bytes: 54934,
      },
      {
        src: "/art/illustrations/illustration-edit-1024.webp",
        width: 1024,
        height: 768,
        bytes: 96348,
      },
    ],
    fallbackSrc: "/art/illustrations/illustration-edit-1024.webp",
    alt: {
      en: "Linocut illustration of charcoal and Cairo-blue shears beside a blank 35mm film strip marked with a flat iris dot.",
      ar: "رسم محفور باللينوليوم لمقص باللونين الفحمي والأزرق القاهري بجانب شريط فيلم فارغ تعلوه نقطة بنفسجية مسطحة.",
    },
  },
  illustrationSpeak: {
    id: "illustration-speak",
    kind: "illustration",
    claimScope: "illustrative-only",
    aspect: "4/3",
    width: 1024,
    height: 768,
    sizes: "(min-width: 1024px) 46vw, 92vw",
    avif: [
      {
        src: "/art/illustrations/illustration-speak-480.avif",
        width: 480,
        height: 360,
        bytes: 23967,
      },
      {
        src: "/art/illustrations/illustration-speak-768.avif",
        width: 768,
        height: 576,
        bytes: 57255,
      },
      {
        src: "/art/illustrations/illustration-speak-1024.avif",
        width: 1024,
        height: 768,
        bytes: 94459,
      },
    ],
    webp: [
      {
        src: "/art/illustrations/illustration-speak-480.webp",
        width: 480,
        height: 360,
        bytes: 45548,
      },
      {
        src: "/art/illustrations/illustration-speak-768.webp",
        width: 768,
        height: 576,
        bytes: 99844,
      },
      {
        src: "/art/illustrations/illustration-speak-1024.webp",
        width: 1024,
        height: 768,
        bytes: 160182,
      },
    ],
    fallbackSrc: "/art/illustrations/illustration-speak-1024.webp",
    alt: {
      en: "Linocut editorial illustration of a classic studio microphone radiating oxblood sound arcs and Cairo-blue vertical bars on cream paper.",
      ar: "رسم توضيحي محفور لميكروفون استوديو كلاسيكي تنبعث منه أقواس صوتية باللون العنابي وخطوط رأسية بالأزرق القاهري على ورق كريمي.",
    },
  },
  illustrationPublish: {
    id: "illustration-publish",
    kind: "illustration",
    claimScope: "illustrative-only",
    aspect: "4/3",
    width: 1024,
    height: 768,
    sizes: "(min-width: 1024px) 46vw, 92vw",
    avif: [
      {
        src: "/art/illustrations/illustration-publish-480.avif",
        width: 480,
        height: 360,
        bytes: 15220,
      },
      {
        src: "/art/illustrations/illustration-publish-768.avif",
        width: 768,
        height: 576,
        bytes: 35021,
      },
      {
        src: "/art/illustrations/illustration-publish-1024.avif",
        width: 1024,
        height: 768,
        bytes: 59720,
      },
    ],
    webp: [
      {
        src: "/art/illustrations/illustration-publish-480.webp",
        width: 480,
        height: 360,
        bytes: 23746,
      },
      {
        src: "/art/illustrations/illustration-publish-768.webp",
        width: 768,
        height: 576,
        bytes: 63576,
      },
      {
        src: "/art/illustrations/illustration-publish-1024.webp",
        width: 1024,
        height: 768,
        bytes: 113944,
      },
    ],
    fallbackSrc: "/art/illustrations/illustration-publish-1024.webp",
    alt: {
      en: "Linocut editorial illustration of a geometric hinge unfolding into four blank botanical-bordered frames (horizontal, vertical and two square) flanked by swallows.",
      ar: "رسم توضيحي محفور لمفصل هندسي يمتد إلى أربعة إطارات فارغة مزينة بسعف نخل أزرق (أفقي ورأسي ومربعين) تحيط بها طيور سنونو.",
    },
  },
} as const satisfies Record<string, ArtAssetEntry>;

export type ArtAssetKey = keyof typeof ART_MANIFEST;

export const OG_ASSETS = {
  home: {
    id: "home",
    src: "/og/home.png",
    width: 1200,
    height: 630,
    bytes: 330703,
    locale: "en",
    alt: "Muejam Studio share card: local video editing in your browser on desktop Chromium.",
  },
  homeAr: {
    id: "home-ar",
    src: "/og/home-ar.png",
    width: 1200,
    height: 630,
    bytes: 330319,
    locale: "ar",
    alt: "بطاقة مشاركة استوديو معجم: مونتاج فيديو محلي في متصفحك على كروميوم لسطح المكتب.",
  },
  edit: {
    id: "edit",
    src: "/og/edit.png",
    width: 1200,
    height: 630,
    bytes: 382758,
    locale: "en",
    alt: "Muejam Studio Edit share card: cut locally on a real timeline with waveforms and WAV audio export.",
  },
  pricing: {
    id: "pricing",
    src: "/og/pricing.png",
    width: 1200,
    height: 630,
    bytes: 212080,
    locale: "en",
    alt: "Muejam Studio Pricing share card: local editing works without a card; account plans are priced in Egyptian pounds.",
  },
  recipes: {
    id: "recipes",
    src: "/og/recipes.png",
    width: 1200,
    height: 630,
    bytes: 331866,
    locale: "en",
    alt: "Muejam Studio Recipes share card: reuse starter and account-backed editing recipes across local projects.",
  },
} as const satisfies Record<string, OgAssetEntry>;

export type OgAssetKey = keyof typeof OG_ASSETS;
