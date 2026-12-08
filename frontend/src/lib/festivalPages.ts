import type { TestimonialEmbeds } from "./store";

export const festivalPageNames = { rakhi: "Rakhi Page", "eco-friendly-ganesha": "Eco Friendly Ganesha Page", about: "About Us Page" } as const;
export type FestivalPageHandle = keyof typeof festivalPageNames;

export const pageSectionEditors = [
  { handle: "rakhi", label: "Rakhi" },
  { handle: "eco-friendly-ganesha", label: "Eco-Friendly Ganesha" },
  { handle: "about", label: "About Us" },
] as const satisfies readonly { handle: FestivalPageHandle; label: string }[];

export type FestivalImage = { src: string; alt: string; width?: number; height?: number };
export type FestivalCard = { id: string; title: string; image: FestivalImage; href: string; html: string };
type Base = { id: string; title: string; visible: boolean };
type SectionHeading = { smallTitle: string; accent: string; beforeAccent?: string };
export type FestivalSection = Base & (
  | (SectionHeading & { kind: "hero"; html: string; image: FestivalImage; mobileImage: FestivalImage; button: string; href: string })
  | (SectionHeading & { kind: "collections" | "features" | "cards"; html: string; columns: number; items: FestivalCard[] })
  | { kind: "assurances"; columns: number; items: { id: string; image: FestivalImage }[] }
  | (SectionHeading & { kind: "guide"; html: string; columns: number; items: { id: string; image: FestivalImage }[] })
  | (SectionHeading & { kind: "imageText"; html: string; image: FestivalImage; eyebrow: string; imageFirst: boolean; band: boolean; button: string; href: string })
  | (SectionHeading & { kind: "text"; html: string })
);

export type FestivalSettings = { revision: string | null; sections: FestivalSection[] };
export type PublicFestivalSection = FestivalSection & { testimonialEmbeds?: TestimonialEmbeds };

export function festivalHeading(section: PublicFestivalSection) {
  if (section.kind === "assurances") return section.title;
  return [section.beforeAccent, section.accent, section.title].map((part) => part?.trim()).filter(Boolean).join(" ");
}

export function isFestivalPageHandle(handle: string): handle is FestivalPageHandle {
  return Object.hasOwn(festivalPageNames, handle);
}

export function primaryFestivalSection(sections: PublicFestivalSection[]) {
  const hero = sections.find((section) => section.kind === "hero");
  return hero ?? sections.find((section) => section.kind === "text");
}
