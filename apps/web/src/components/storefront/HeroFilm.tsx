"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HERO_SLIDES } from "@maharaja/shared";
import { Icon } from "@/components/ui/Icons";

export function HeroFilm() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pausedByUser, setPausedByUser] = useState(false);
  const [fills, setFills] = useState([0, 0, 0]);
  const [poster, setPoster] = useState("/images/motion-poster.webp?v=2");

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const phone = window.matchMedia("(max-width: 760px)");
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const startPaused =
      calm.matches ||
      Boolean(conn?.saveData) ||
      /2g/.test(conn?.effectiveType || "");
    if (startPaused) setPausedByUser(true);

    const applyPosterAndSrc = (loadSrc: boolean) => {
      const nextPoster = phone.matches
        ? "/images/mob-cover.webp?v=2"
        : "/images/motion-poster.webp?v=2";
      setPoster(nextPoster);
      if (loadSrc || v.src) {
        const nextSrc = phone.matches
          ? "/images/spices-mobile.mp4?v=2"
          : "/images/spices-film.mp4?v=2";
        if (!v.src.endsWith(nextSrc)) {
          const prev = v.currentTime;
          const wasPlaying = !v.paused;
          v.src = nextSrc;
          if (prev > 0) v.currentTime = prev;
          if (wasPlaying && !startPaused) v.play().catch(() => {});
        }
      }
    };

    applyPosterAndSrc(false);

    const onMediaChange = () => applyPosterAndSrc(false);
    phone.addEventListener("change", onMediaChange);

    const onTime = () => {
      const t = v.currentTime;
      const idx = Math.min(2, Math.floor(t / 6));
      setScene(idx);
      setFills([
        Math.min(1, Math.max(0, t / 6)),
        Math.min(1, Math.max(0, t / 6 - 1)),
        Math.min(1, Math.max(0, t / 6 - 2)),
      ]);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);

    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) {
        v.pause();
      } else if (!startPaused && !pausedByUser) {
        applyPosterAndSrc(true);
        v.play().catch(() => {});
      }
    });
    io.observe(v);

    return () => {
      phone.removeEventListener("change", onMediaChange);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      io.disconnect();
    };
  }, [pausedByUser]);

  const loadSrc = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!v.src) {
      v.src =
        window.innerWidth <= 760
          ? "/images/spices-mobile.mp4?v=2"
          : "/images/spices-film.mp4?v=2";
    }
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      setPausedByUser(false);
      loadSrc();
      v.play().catch(() => {});
    } else {
      setPausedByUser(true);
      v.pause();
    }
  };

  const jumpScene = (idx: number) => {
    const v = videoRef.current;
    if (!v) return;
    loadSrc();
    const target = idx * 6 + 0.68;
    if (v.readyState >= 1) {
      v.currentTime = target;
    } else {
      v.addEventListener(
        "loadedmetadata",
        () => {
          v.currentTime = target;
        },
        { once: true },
      );
    }
    setScene(idx);
    setFills([
      idx > 0 ? 1 : 0.12,
      idx > 1 ? 1 : idx === 1 ? 0.12 : 0,
      idx === 2 ? 0.12 : 0,
    ]);
    if (!pausedByUser) v.play().catch(() => {});
  };

  const [lead, accent, body] = HERO_SLIDES[scene];

  return (
    <section className="hero">
      <video
        ref={videoRef}
        muted
        playsInline
        loop
        preload="none"
        poster={poster}
        aria-label="Maharaja ground spices, whole spices, dry chillies and Maharaja Besan"
      />
      <div className="wrap">
        <div className="heroText">
          <small>Maharaja Masala</small>
          <div id="copy">
            <h1>
              {lead}
              <br />
              <em className="italic">{accent}</em>
            </h1>
            <p>{body}</p>
          </div>
          <div className="pair">
            <Link className="cta" href="/products" prefetch={false}>
              Shop spices <Icon name="arrow" />
            </Link>
            <Link href="/bulk" className="line" prefetch={false}>
              Bulk orders
            </Link>
          </div>
        </div>
        <div className="controls">
          <div className="progress">
            {HERO_SLIDES.map((s, i) => (
              <button
                key={s[0]}
                type="button"
                aria-label={`${s[0]} ${s[1]}`}
                onClick={() => jumpScene(i)}
              >
                <i style={{ ["--fill" as string]: fills[i] }} />
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label={playing ? "Pause film" : "Play film"}
            onClick={togglePlay}
          >
            {playing ? "Ⅱ" : "▶"}
          </button>
        </div>
      </div>
    </section>
  );
}
