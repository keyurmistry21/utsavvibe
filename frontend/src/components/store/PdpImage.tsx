"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

// The image chosen by picking a variant; the gallery shows it.
const Ctx = createContext<{
  url: string | null;
  galleryUrl: string | null;
  set: (url: string | null, fromGallery?: boolean) => void;
}>({ url: null, galleryUrl: null, set: () => {} });
export const usePdpImage = () => useContext(Ctx);
export function PdpImageProvider({ initial, children }: { initial?: string | null; children: ReactNode }) {
  const [image, setImage] = useState({ url: initial ?? null, galleryUrl: null as string | null });
  const set = (url: string | null, fromGallery = false) => {
    setImage({ url, galleryUrl: fromGallery ? url : null });
  };
  return <Ctx.Provider value={{ ...image, set }}>{children}</Ctx.Provider>;
}
