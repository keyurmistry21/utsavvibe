"use client";

import { useEffect, useRef } from "react";
import s from "./unwrap.module.css";

const images = [
  "couple_rakhi-pink-white",
  "eco-friendly-dagdusheth-halwai-ganesha-idol-24-inch",
  "eco-friendly-lalbaugh-cha-raja-ganesh-murti-canada",
];

function ease(x: number) {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

export default function Unwrap() {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scene.current!;
    let frame = 0;
    function draw() {
      frame = 0;
      const { top, height } = el.getBoundingClientRect();
      if (!height || top > innerHeight || top < -height) return;
      const p = -top / Math.max(1, height - el.firstElementChild!.clientHeight);
      const values = {
        turn: ease((p + .24) / .72),
        open: ease((p - .26) / .32),
        rise: ease((p - .43) / .32),
        spread: ease((p - .6) / .34),
      };
      for (const [key, value] of Object.entries(values)) {
        el.style.setProperty("--" + key, value.toFixed(4));
      }
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(draw);
    }
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    window.addEventListener("scroll", schedule, { passive: true });
    draw();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
    };
  }, []);
  return (
    <div className={s.scene} ref={scene} aria-hidden="true">
      <div className={s.stage}>
        <div className={s.halo} />
        <div className={s.title}>
          <span>Unwrap the celebration</span>
          <span>From our family to yours</span>
        </div>
        <div className={s.shadow} />
        <div className={s.box}>
          {[0, 90, 180, 270].map(angle => (
            <div key={angle} className={s.wall} style={{ transform: "rotateY(" + angle + "deg) translateZ(var(--half))" }} />
          ))}
          <div className={s.floor} />
          <div className={s.lid} />
        </div>
        <div className={s.photos}>
          {images.map(name => <div key={name} style={{ backgroundImage: "url(/theme/" + name + ".webp)" }} />)}
        </div>
        <div className={s.line} />
      </div>
    </div>
  );
}