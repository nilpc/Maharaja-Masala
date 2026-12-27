"use client";

import { Children, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Icon } from "@/components/ui/Icons";

export function HomeCarousel({ label, children, className = "" }: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  const items = Children.toArray(children);
  const count = items.length;
  const track = useRef<HTMLDivElement>(null);
  const motion = useRef<Animation | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const [first, setFirst] = useState(0);
  const [visible, setVisible] = useState(3);
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [inView, setInView] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const row = track.current!;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const phone = matchMedia("(max-width: 579px)");
    const tablet = matchMedia("(max-width: 1100px)");
    const resize = () => {
      motion.current?.finish();
      setVisible(phone.matches ? 1 : tablet.matches ? 2 : 3);
      setReduced(preference.matches);
    };
    // Offscreen rows may skip layout, but focusability must still match the viewport.
    resize();
    const queries = [phone, tablet, preference];
    const size = new ResizeObserver(() => motion.current?.finish());
    size.observe(row);
    const observer = new IntersectionObserver(([entry]) => {
      setInView(entry.intersectionRatio >= 0.25);
    }, { threshold: 0.25 });
    observer.observe(row);
    // Fetch the recipe backgrounds shortly before they enter the viewport.
    const nearby = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      row.dataset.near = "";
      nearby.disconnect();
    }, { rootMargin: "600px 0px" });
    if (row.classList.contains("recipes")) nearby.observe(row);
    queries.forEach(query => query.addEventListener("change", resize));
    return () => {
      size.disconnect();
      observer.disconnect();
      nearby.disconnect();
      queries.forEach(query => query.removeEventListener("change", resize));
      motion.current?.cancel();
    };
  }, []);

  const slide = useCallback((direction: number) => {
    const row = track.current;
    if (!row || motion.current || count <= visible) return;
    const rotate = () => setFirst((i) => (i + direction + count) % count);
    if (reduced) return rotate();

    // For rightward travel, put the incoming card just off the left edge.
    const step = row.children[1].getBoundingClientRect().left - row.children[0].getBoundingClientRect().left;
    const shifted = { transform: `translateX(-${step}px)` };
    const resting = { transform: "translateX(0)" };
    if (direction < 0) flushSync(rotate);
    const animation = row.animate(direction < 0 ? [shifted, resting] : [resting, shifted], {
      duration: 680,
      easing: "cubic-bezier(.22,.72,.2,1)",
      fill: "forwards",
    });
    motion.current = animation;
    animation.onfinish = () => {
      if (direction > 0) flushSync(rotate);
      animation.cancel();
      motion.current = null;
    };
  }, [count, reduced, visible]);

  useEffect(() => {
    if (paused || reduced || hover || !inView || count <= visible) return;
    const timer = window.setInterval(() => {
      if (!touch.current && !document.hidden && !document.querySelector("dialog[open]")) slide(-1);
    }, 4800);
    return () => clearInterval(timer);
  }, [paused, reduced, hover, inView, count, visible, slide]);

  return (
    <div className="home-carousel" data-in-view={inView} role="group" aria-label={label} aria-roledescription="carousel">
      <div
        className="carousel-window"
        onPointerEnter={(e) => { if (e.pointerType === "mouse" && matchMedia("(hover: hover)").matches) setHover(true); }}
        onPointerLeave={() => setHover(false)}
        onFocusCapture={() => setPaused(true)}
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={(e) => {
          if (!touch.current) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - touch.current.x;
          const dy = t.clientY - touch.current.y;
          touch.current = null;
          if (Math.abs(dx) > Math.max(40, Math.abs(dy) * 1.4)) {
            setPaused(true);
            slide(dx > 0 ? -1 : 1);
          }
        }}
      >
        <div ref={track} className={`carousel-track ${className}`}>
          {items.map((_, slot) => {
            const index = (first + slot) % count;
            return (
              <div key={index} className="carousel-item" inert={slot >= visible}>
                {items[index]}
              </div>
            );
          })}
        </div>
      </div>
      {count > visible && (
        <div className="carousel-nav">
          <button type="button" aria-label="Previous slide" onClick={() => { setPaused(true); slide(-1); }}>
            <Icon name="chevron" />
          </button>
          <span aria-live={paused || reduced ? "polite" : "off"}>
            {String(first + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
          </span>
          <button type="button" aria-label="Next slide" onClick={() => { setPaused(true); slide(1); }}>
            <Icon name="chevron" />
          </button>
          {!reduced && (
            <button type="button" aria-label={paused ? "Play slideshow" : "Pause slideshow"} onClick={() => setPaused(!paused)}>
              <svg aria-hidden="true" viewBox="0 0 20 20">
                <path d={paused ? "M5 3L16 10L5 17Z" : "M5 4h3v12H5zM12 4h3v12h-3z"} />
              </svg>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
