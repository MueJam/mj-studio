export const ART = {
  arch: "/assets/art/plate-moroccan-arch.jpg",
  tea: "/assets/art/plate-tea-arch.jpg",
  tiger: "/assets/art/plate-tiger.jpg",
  dancer: "/assets/art/plate-dancer.jpg",
  cairo: "/assets/art/plate-cairo.jpg",
  rooftop: "/assets/art/plate-rooftop.jpg",
} as const;

export type ArtKey = keyof typeof ART;

export const ART_ALTS = {
  arch: "Painted scene of a seated figure in a red robe and a lion beneath a Moroccan arch, looking out at a minaret under a crescent moon.",
  tea: "Engraved illustration of a hand pouring tea from a pot beside a lantern, flowers and a framed Arabic calligraphy print.",
  tiger:
    "Blue block-print illustration of a tiger curled among oversized flowers and leaves on warm cream paper.",
  dancer:
    "Textured woodcut-style painting of a dancer in flowing green and cream robes against blocks of mustard, brick red and teal.",
  cairo:
    'Blue-and-cream poster illustration titled "Cairo, Bab Zuwayla": a crowd walks through the tall arched gate of the old city toward a distant minaret.',
  rooftop:
    "Illustration of people releasing pigeons from a rooftop coop above warm brick buildings, under a teal and gold sky.",
} as const;
