import { Badge, Card, CardHeader, PageHeader } from "@muejam/ui";
import { getLocaleDirection, getMessages, type Locale, localizeHref, useLocale } from "../../i18n";

export interface CreatorsDirectoryPageProps {
  readonly locale?: Locale;
}

export interface CreatorProfilePageProps {
  readonly locale?: Locale;
  readonly slug?: string;
}

interface FeaturedCreator {
  readonly slug: string;
  readonly nameEn: string;
  readonly nameAr: string;
  readonly specialtyEn: string;
  readonly specialtyAr: string;
  readonly format: string;
}

const FEATURED_CREATORS: readonly FeaturedCreator[] = [
  {
    slug: "nadia-mansour",
    nameEn: "Nadia Mansour",
    nameAr: "نادية منصور",
    specialtyEn: "Tech podcasts & bilingual explainers",
    specialtyAr: "بودكاست تقني وشروحات ثنائية اللغة",
    format: "16:9 / 9:16",
  },
  {
    slug: "karim-adel",
    nameEn: "Karim Adel",
    nameAr: "كريم عادل",
    specialtyEn: "Documentary reels & Egyptian narration",
    specialtyAr: "مقاطع وثائقية وتعليق صوتي مصري",
    format: "9:16 / 4:5",
  },
];

export function CreatorsDirectoryPage({ locale }: CreatorsDirectoryPageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.creatorsDirectory;

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader eyebrow={copy.eyebrow} title={copy.title} description={copy.description} />
        <div className="mjs-grid">
          {FEATURED_CREATORS.map((creator) => (
            <Card key={creator.slug}>
              <CardHeader
                title={activeLocale === "ar" ? creator.nameAr : creator.nameEn}
                description={activeLocale === "ar" ? creator.specialtyAr : creator.specialtyEn}
                action={<Badge>{creator.format}</Badge>}
              />
              <a
                className="mj-btn"
                data-variant="default"
                href={localizeHref(activeLocale, `/creators/${creator.slug}`)}
              >
                {copy.viewProfileLabel}
              </a>
            </Card>
          ))}
        </div>
      </main>
    </div>
  );
}

export function CreatorProfilePage({ locale, slug = "nadia-mansour" }: CreatorProfilePageProps) {
  const ctx = useLocale();
  const activeLocale = locale ?? ctx.locale;
  const dir = getLocaleDirection(activeLocale);
  const t = getMessages(activeLocale);
  const copy = t.marketing.creatorProfile;
  const creator = FEATURED_CREATORS.find((item) => item.slug === slug) ?? FEATURED_CREATORS[0];

  return (
    <div dir={dir} lang={activeLocale} className="mjs-site-page">
      <main id="main" tabIndex={-1} className="container">
        <PageHeader
          eyebrow={copy.eyebrow}
          title={creator ? (activeLocale === "ar" ? creator.nameAr : creator.nameEn) : copy.title}
          description={copy.description}
          actions={
            <a
              className="mj-btn"
              data-variant="default"
              href={localizeHref(activeLocale, "/creators")}
            >
              {copy.backToDirectory}
            </a>
          }
        />
        {creator ? (
          <Card>
            <CardHeader
              title={activeLocale === "ar" ? creator.specialtyAr : creator.specialtyEn}
              action={<Badge>{creator.format}</Badge>}
            />
            <p>{copy.description}</p>
          </Card>
        ) : null}
      </main>
    </div>
  );
}
