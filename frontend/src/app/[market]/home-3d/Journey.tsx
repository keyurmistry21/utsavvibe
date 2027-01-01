"use client";

import { useEffect, useRef, type ReactNode } from "react";
import s from "./scene.module.css";

import scroll from "./scroll.module.css";

export default function Journey({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = root.current!;
    const motion = matchMedia("(prefers-reduced-motion: no-preference)");
    const hero = page.querySelector<HTMLElement>(".th-hero");
    const layers = Array.from(page.querySelectorAll<HTMLElement>(
      ".th-hero, .th-addr, .th-card2, .th-why-card, .th-show-imgs, .th-family-gallery img, .cw-track, .th-celebrate, .th-testi-carousel, .th-faq-in"
    ));
    let frame = 0;
    function draw() {
      frame = 0;
      const h = innerHeight;
      const bounds = layers.map(el => el.getBoundingClientRect());
      layers.forEach((el, i) => {
        const { top, height } = bounds[i];
        const clamp = (x: number) => Math.max(0, Math.min(1, x));
        const entry = clamp((top - h * .56) / (h * .44));
        const progress = clamp((h - top) / (h + height));
        el.style.setProperty("--arrival", String(motion.matches ? entry * entry : 0));
        el.style.setProperty("--travel", String(motion.matches ? progress - .5 : 0));
      });
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function follow(e: PointerEvent) {
      if (!hero || e.pointerType !== "mouse" || !motion.matches) return;
      const rect = hero.getBoundingClientRect();
      hero.style.setProperty("--mx", String((e.clientX - rect.left) / rect.width - .5));
      hero.style.setProperty("--my", String((e.clientY - rect.top) / rect.height - .5));
    }
    function reset() {
      hero?.style.removeProperty("--mx");
      hero?.style.removeProperty("--my");
    }
    let active: HTMLElement | null = null;
    function clearTilt() {
      active?.style.removeProperty("--pitch");
      active?.style.removeProperty("--yaw");
      active = null;
    }
    function tilt(e: PointerEvent) {
      if (!motion.matches || e.pointerType !== "mouse") return;
      const card = e.target instanceof Element
        ? e.target.closest<HTMLElement>(".th-addr-card, .th-card2, .th-why-card, .th-show-imgs, .pcard-wrap, .th-family-gallery img")
        : null;
      if (card !== active) clearTilt();
      if (!card) return;
      active = card;
      const box = card.getBoundingClientRect();
      card.style.setProperty("--pitch", ((.5 - (e.clientY - box.top) / box.height) * 12) + "deg");
      card.style.setProperty("--yaw", (((e.clientX - box.left) / box.width - .5) * 16) + "deg");
    }
    page.addEventListener("pointermove", tilt);
    page.addEventListener("pointerleave", clearTilt);
    const resize = new ResizeObserver(schedule);
    resize.observe(page);
    layers.forEach(el => resize.observe(el));
    hero?.addEventListener("pointermove", follow);
    hero?.addEventListener("pointerleave", reset);
    motion.addEventListener("change", schedule);
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    draw();
    return () => {
      page.removeEventListener("pointermove", tilt);
      page.removeEventListener("pointerleave", clearTilt);
      clearTilt();
      resize.disconnect();
      cancelAnimationFrame(frame);
      hero?.removeEventListener("pointermove", follow);
      hero?.removeEventListener("pointerleave", reset);
      motion.removeEventListener("change", schedule);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return <div ref={root} className={s.store + " " + scroll.story}>{children}</div>;
}
