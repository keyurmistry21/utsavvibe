"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import type { HomeTestimonials } from "@/lib/store";

function slideStep(track: HTMLDivElement) {
  const card = track.firstElementChild;
  return card ? card.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap) : 0;
}

export function Testimonials({ group }: { group: HomeTestimonials }) {
  const id = useId();
  const titleId = id + "-title";
  const trackId = id + "-slides";
  const track = useRef<HTMLDivElement>(null);
  const columns = Math.min(group.slidesPerView, group.items.length);
  const [position, setPosition] = useState({ index: 0, last: group.items.length - columns });

  useEffect(() => {
    const slider = track.current;
    if (!slider) return;

    const update = () => {
      const step = slideStep(slider);
      const last = step ? Math.max(0, Math.round((slider.scrollWidth - slider.clientWidth) / step)) : 0;
      const index = step ? Math.min(last, Math.max(0, Math.round(slider.scrollLeft / step))) : 0;
      setPosition((previous) => previous.index === index && previous.last === last ? previous : { index, last });
    };

    const observer = new ResizeObserver(update);
    observer.observe(slider);
    slider.addEventListener("scroll", update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      slider.removeEventListener("scroll", update);
    };
  }, [group]);

  function go(index: number) {
    const slider = track.current;
    if (!slider) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    slider.scrollTo({ left: slideStep(slider) * index, behavior: reduceMotion ? "auto" : "smooth" });
  }

  const { index, last } = position;
  const arrow = (direction: -1 | 1) => (
    <button
      type="button"
      className={`th-testi-arrow ${direction === -1 ? "previous" : "next"}`}
      aria-label={direction === -1 ? "Previous testimonial" : "Next testimonial"}
      aria-controls={trackId}
      disabled={direction === -1 ? index === 0 : index === last}
      onClick={() => go(index + direction)}
    >
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={direction === -1 ? "M15 4l-8 8 8 8" : "M9 4l8 8-8 8"} />
      </svg>
    </button>
  );

  return (
    <section className="th-sec th-testi" aria-labelledby={titleId}>
      <h2 className="th-title" id={titleId}>{group.heading}{group.accent && <> <span className="acc">{group.accent}</span></>}</h2>
      {group.description && <p className="th-lead">{group.description}</p>}
      <div className={`th-testi-carousel${group.showArrows && last > 0 ? " with-arrows" : ""}`}>
        {group.showArrows && last > 0 && arrow(-1)}
        <div
          className="th-testi-track"
          id={trackId}
          ref={track}
          tabIndex={0}
          role="group"
          aria-label="Testimonial slides"
          style={{ "--testimonials-desktop": columns } as CSSProperties}
        >
          {group.items.map(({ quote, author, format }, i) => (
            <figure key={i} className="th-testi-card">
              {format === "html" ? <blockquote dangerouslySetInnerHTML={{ __html: quote }} /> : <blockquote>{quote}</blockquote>}
              <figcaption>- {author}</figcaption>
            </figure>
          ))}
        </div>
        {group.showArrows && last > 0 && arrow(1)}
      </div>
      {group.showDots && last > 0 && (
        <div className="th-testi-dots" role="group" aria-label="Testimonial pagination">
          {Array.from({ length: last + 1 }, (_, i) => (
            <button
              key={i}
              type="button"
              aria-label={`Go to testimonial ${i + 1}`}
              aria-controls={trackId}
              aria-current={i === index ? "true" : undefined}
              onClick={() => go(i)}
            />
          ))}
        </div>
      )}
    </section>
  );
}
