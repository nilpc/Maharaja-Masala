"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { HERO_SLIDES } from "@maharaja/shared";
import { Icon } from "@/components/ui/Icons";

const SCENE_LABELS = ["Ground", "Whole", "Chillies"];
const PHONE = "(max-width: 760px)";
function filmSource() {
  return window.matchMedia(PHONE).matches
    ? "/images/spices-mobile.mp4?v=5"
    : "/images/spices-film.mp4?v=5";
}

export function HeroFilm() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const pausedByUserRef = useRef(false);
  const activeSrcRef = useRef<string>("");
  const blobEntryRef = useRef<{ src: string; url: string } | null>(null);
  const blobFetchRef = useRef<{
    src: string;
    promise: Promise<string | null>;
  } | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const seekSeqRef = useRef(0);
  const disposedRef = useRef(false);
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(false);
  const bars = useRef<(HTMLElement | null)[]>([]);
  const updateBars = (progress: number) => {
    bars.current.forEach((bar, i) => {
      const fill = String(Math.min(1, Math.max(0, progress - i)));
      if (bar && bar.style.getPropertyValue("--fill") !== fill) bar.style.setProperty("--fill", fill);
    });
  }
  const [showPoster, setShowPoster] = useState(true);

  useEffect(() => {
    disposedRef.current = false;
    const v = videoRef.current;
    if (!v) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    const phone = window.matchMedia(PHONE);
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
    const startPaused =
      calm.matches ||
      Boolean(conn?.saveData) ||
      /2g/.test(conn?.effectiveType || "");
    if (startPaused) pausedByUserRef.current = true;

    const applySource = (shouldLoad: boolean) => {
      const nextSrc = filmSource();
      if ((shouldLoad || activeSrcRef.current) && activeSrcRef.current !== nextSrc) {
        if (blobEntryRef.current && blobEntryRef.current.src !== nextSrc) {
          URL.revokeObjectURL(blobEntryRef.current.url);
          blobEntryRef.current = null;
          blobFetchRef.current = null;
        }
        seekSeqRef.current += 1;
        pendingSeekRef.current = null;
        const prev = v.currentTime;
        const wasPlaying = !v.paused;
        activeSrcRef.current = nextSrc;
        v.src = nextSrc;
        if (prev > 0) v.currentTime = prev;
        if (wasPlaying && !startPaused && !pausedByUserRef.current) {
          v.play().catch(() => {});
        }
      }
    };

    const onMediaChange = () => applySource(false);
    phone.addEventListener("change", onMediaChange);

    const onTime = () => {
      if (pendingSeekRef.current !== null) return;
      const t = v.currentTime;
      const idx = Math.min(2, Math.floor(t / 6));
      setScene(idx);
      updateBars(t / 6);
    };
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("play", onPlay);
    v.addEventListener("pause", onPause);

    let visible = false;
    let ready = document.readyState === "complete";
    const syncPlayback = () => {
      if (!visible || document.hidden) {
        v.pause();
      } else if (ready && !startPaused && !pausedByUserRef.current) {
        applySource(true);
        v.play().catch(() => {});
      }
    };
    // Let the poster and first screen finish loading before autoplay competes for bandwidth.
    const onLoad = () => {
      ready = true;
      syncPlayback();
    };
    if (!ready) window.addEventListener("load", onLoad, { once: true });
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      syncPlayback();
    });
    document.addEventListener("visibilitychange", syncPlayback);
    io.observe(v);

    return () => {
      disposedRef.current = true;
      seekSeqRef.current += 1;
      pendingSeekRef.current = null;
      if (blobEntryRef.current) {
        URL.revokeObjectURL(blobEntryRef.current.url);
        blobEntryRef.current = null;
      }
      blobFetchRef.current = null;
      phone.removeEventListener("change", onMediaChange);
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("play", onPlay);
      v.removeEventListener("pause", onPause);
      document.removeEventListener("visibilitychange", syncPlayback);
      window.removeEventListener("load", onLoad);
      io.disconnect();
    };
  }, []);

  const loadSrc = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!activeSrcRef.current) {
      const nextSrc = filmSource();
      activeSrcRef.current = nextSrc;
      v.src = nextSrc;
    }
  };

  const canSeekNatively = (v: HTMLVideoElement, target: number): boolean => {
    if (v.src.startsWith("blob:")) return true;
    if (v.readyState < 1) return false;
    for (let i = 0; i < v.seekable.length; i += 1) {
      if (v.seekable.start(i) <= target && v.seekable.end(i) >= target) {
        return true;
      }
    }
    return false;
  };

  const ensureBlobUrl = (src: string): Promise<string | null> => {
    if (blobEntryRef.current?.src === src) {
      return Promise.resolve(blobEntryRef.current.url);
    }
    if (blobFetchRef.current?.src === src) {
      return blobFetchRef.current.promise;
    }
    const promise = fetch(src)
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        if (disposedRef.current || activeSrcRef.current !== src) {
          URL.revokeObjectURL(url);
          return null;
        }
        if (blobEntryRef.current && blobEntryRef.current.url !== url) {
          URL.revokeObjectURL(blobEntryRef.current.url);
        }
        blobEntryRef.current = { src, url };
        return url;
      })
      .catch(() => null)
      .finally(() => {
        if (blobFetchRef.current?.promise === promise) {
          blobFetchRef.current = null;
        }
      });
    blobFetchRef.current = { src, promise };
    return promise;
  };

  const clearPendingAfterSeek = (v: HTMLVideoElement, seq: number) => {
    let settled = false;
    let timer = 0;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      v.removeEventListener("seeked", done);
      if (seq === seekSeqRef.current) {
        pendingSeekRef.current = null;
      }
    };
    v.addEventListener("seeked", done, { once: true });
    timer = window.setTimeout(done, 500);
  };

  const upgradeToBlobAndSeek = (v: HTMLVideoElement, seq: number) => {
    const src = activeSrcRef.current || filmSource();
    if (!activeSrcRef.current) {
      activeSrcRef.current = src;
    }
    void ensureBlobUrl(src).then((blobUrl) => {
      if (disposedRef.current || seq !== seekSeqRef.current) return;
      if (!blobUrl) {
        pendingSeekRef.current = null;
        return;
      }
      const target = pendingSeekRef.current ?? 0;
      const finishBlobSeek = () => {
        if (disposedRef.current || seq !== seekSeqRef.current) return;
        const finalTarget = pendingSeekRef.current ?? target;
        clearPendingAfterSeek(v, seq);
        v.currentTime = finalTarget;
        if (!pausedByUserRef.current) v.play().catch(() => {});
      };
      if (v.src === blobUrl) {
        if (v.readyState >= 1) {
          finishBlobSeek();
        } else {
          v.addEventListener("loadedmetadata", finishBlobSeek, { once: true });
        }
      } else {
        v.addEventListener("loadedmetadata", finishBlobSeek, { once: true });
        v.src = blobUrl;
        v.load();
      }
    });
  };

  const performSeek = (v: HTMLVideoElement, target: number, seq: number) => {
    if (disposedRef.current || seq !== seekSeqRef.current) return;
    if (v.readyState < 1) {
      v.addEventListener(
        "loadedmetadata",
        () => performSeek(v, target, seq),
        { once: true },
      );
      return;
    }
    if (v.src.startsWith("blob:")) {
      clearPendingAfterSeek(v, seq);
      v.currentTime = target;
      if (!pausedByUserRef.current) v.play().catch(() => {});
      return;
    }
    if (!canSeekNatively(v, target)) {
      upgradeToBlobAndSeek(v, seq);
      return;
    }
    let checked = false;
    let timer = 0;
    const verifySeek = () => {
      if (checked) return;
      checked = true;
      window.clearTimeout(timer);
      v.removeEventListener("seeked", verifySeek);
      if (disposedRef.current || seq !== seekSeqRef.current) return;
      if (Math.abs(v.currentTime - target) <= 0.45) {
        pendingSeekRef.current = null;
        if (!pausedByUserRef.current) v.play().catch(() => {});
      } else {
        upgradeToBlobAndSeek(v, seq);
      }
    };
    v.addEventListener("seeked", verifySeek, { once: true });
    timer = window.setTimeout(verifySeek, 350);
    v.currentTime = target;
  };

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      pausedByUserRef.current = false;
      loadSrc();
      v.play().catch(() => {});
    } else {
      pausedByUserRef.current = true;
      v.pause();
    }
  };

  const jumpScene = (idx: number) => {
    const v = videoRef.current;
    if (!v) return;
    loadSrc();
    const seq = ++seekSeqRef.current;
    const target = idx * 6 + 0.65;
    pendingSeekRef.current = target;
    setScene(idx);
    updateBars(idx + 0.12);
    performSeek(v, target, seq);
  };

  const [lead, accent, body] = HERO_SLIDES[scene];

  return (
    <section className="hero">
      <video
        ref={videoRef}
        muted
        playsInline
        loop
        preload="metadata"
        onLoadedData={() => setShowPoster(false)}
        onPlaying={() => setShowPoster(false)}
        onError={() => setShowPoster(true)}
        aria-label="Maharaja ground spices, whole spices, dry chillies and Maharaja Besan"
      />
      {showPoster && <div className="hero-poster" aria-hidden="true" />}
      <div className="wrap">
        <div className="heroText">
          <small className="origin-mark">Silchar &nbsp;&bull;&nbsp; Assam</small>
          <div id="copy" key={scene} className="hero-copy-enter">
            <h1>
              {lead}{" "}
              <br />
              <em className="italic">{accent}</em>
            </h1>
            <p>{body}</p>
          </div>
          <div className="pair">
            <Link className="cta" href="/products" prefetch={false}>
              Explore spices <Icon name="arrow" />
            </Link>
            <Link href="/bulk" className="line" prefetch={false}>
              Wholesale
            </Link>
          </div>
        </div>
        <div className="controls">
          <div className="progress">
            {HERO_SLIDES.map((s, i) => (
              <button
                key={s[0]}
                type="button"
                aria-current={scene === i ? "step" : undefined}
                aria-label={`0${i + 1} ${SCENE_LABELS[i]} — ${s[0]} ${s[1]}`}
                onClick={() => jumpScene(i)}
              >
                <span className="scene-name"><b>0{i+1}</b> {SCENE_LABELS[i]}</span>
                <i ref={(el) => { bars.current[i] = el; }} />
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
