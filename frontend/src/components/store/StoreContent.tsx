"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { TestimonialEmbeds } from "@/lib/store";
import { Testimonials } from "./Testimonials";

export function StoreContent({ html, testimonialEmbeds, style }: {
  html: string;
  testimonialEmbeds?: TestimonialEmbeds;
  style?: CSSProperties;
}) {
  const root = useRef<HTMLDivElement>(null);
  const content = useMemo(() => ({ __html: html }), [html]);
  const [targets, setTargets] = useState<HTMLDivElement[]>([]);

  useEffect(() => {
    const elements = testimonialEmbeds && root.current?.querySelectorAll<HTMLDivElement>("div[data-testimonial-embed]");
    setTargets(elements ? Array.from(elements) : []);
  }, [html, testimonialEmbeds]);

  return (
    <>
      <div className="desc" ref={root} style={style} dangerouslySetInnerHTML={content} />
      {targets.map((target, index) => {
        const group = testimonialEmbeds?.[target.dataset.testimonialEmbed ?? ""];
        return group && createPortal(<Testimonials group={group} />, target, index + ":" + target.dataset.testimonialEmbed);
      })}
    </>
  );
}
