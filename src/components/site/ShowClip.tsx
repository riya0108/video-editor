import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Disc3, FlipHorizontal2, Gem, Mic, Music, RefreshCw, RotateCw, Sparkles, Star } from "lucide-react";
import { CLIP_SEC, stillAt, type DemoId, type Show } from "../../lib/site/showcase";
import "../../styles/showcase.css";

/**
 * A SHOWCASE TILE: a clip with the tool's effect drawn over it. It is a still picture until it plays, and the video is
 * only fetched then. The effect is CSS animation moved by the video's own clock (--t), so a label or a blur stays on the
 * thing it follows.
 */
export type Play = "view" | "hover" | boolean;

/** Plays in view or under the pointer. "hover" means in view on touch screens, which have no pointer. */
export function usePlaying(play: Play) {
  const ref = useRef<HTMLElement | null>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof play === "boolean" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (play === "hover" && matchMedia("(hover: hover)").matches) {
      // The whole card reacts, not only the picture.
      const card = el.closest<HTMLElement>("a, button") ?? el;
      const start = () => setOn(true);
      const stop = () => setOn(false);
      const events = [["pointerenter", start], ["pointerleave", stop], ["focus", start], ["blur", stop]] as const;
      events.forEach(([e, f]) => card.addEventListener(e, f));
      return () => events.forEach(([e, f]) => card.removeEventListener(e, f));
    }
    const io = new IntersectionObserver(([e]) => setOn(e.intersectionRatio >= 0.5), { threshold: [0, 0.5] });
    io.observe(el);
    return () => io.disconnect();
  }, [play]);
  return [ref, typeof play === "boolean" ? play : on] as const;
}

const K = (name: string, style?: CSSProperties) => ({ className: "sd-a", style: { ...style, animationName: `sd-${name}` } });

function Wave({ n = 26, seed = 1, className = "", style, gaps }: { n?: number; seed?: number; className?: string; style?: CSSProperties; gaps?: [number, number][] }) {
  return (
    <span className={`sd-wave ${className}`} style={style}>
      {Array.from({ length: n }, (_, i) => {
        const quiet = gaps?.some(([a, b]) => i >= a && i < b);
        const h = quiet ? 8 : 28 + 72 * Math.abs(Math.sin(i * 1.7 * seed) * Math.cos(i * 0.63 + seed));
        return <i key={i} className={quiet ? "sd-quiet" : undefined} style={{ height: `${h.toFixed(1)}%` }} />;
      })}
    </span>
  );
}

/** Words that appear one after another, the newest one highlighted. */
const Words = ({ words, className }: { words: string[]; className: string }) => (
  <span className={className}>
    {words.map((w, i) => (
      <span key={i} className="sd-a" style={{ animationName: `sd-word${i + 1}` }}>{w} </span>
    ))}
  </span>
);

const Progress = () => <i {...K("progress")} />;

const DEMO: Record<DemoId, ReactNode> = {
  captions: <Words className="sd-big" words={["NO", "MORE", "EXCUSES"]} />,
  blur: <span {...K("face")} className="sd-a sd-blur" />,
  boxes: (["car", "bike", "walker", "dog", "people"] as const).map((id) => (
    <span key={id} {...K(id)} className={`sd-a sd-box sd-box-${id}`}><b>{{ car: "Car", bike: "Cyclist", walker: "Person", dog: "Dog", people: "People" }[id]}</b></span>
  )),
  follow: <span {...K("follow")} className="sd-a sd-follow">Good boy</span>,
  silences: <span className="sd-panel"><Wave seed={1.3} gaps={[[6, 11], [17, 21]]} /><Progress /></span>,
  fillers: <span className="sd-panel sd-text">So <s {...K("strike1")}>um,</s> these are <s {...K("strike2")}>uh,</s> really good</span>,
  clean: <span className="sd-panel"><Wave seed={2.1} n={34} className="sd-noisy" /><Wave seed={2.1} n={34} className="sd-a sd-over" style={{ animationName: "sd-reveal" }} gaps={[[0, 4], [13, 16], [24, 28]]} /></span>,
  stems: <span className="sd-panel"><em><Mic /> Voice</em><Wave seed={1.1} /><em><Music /> Music</em><Wave seed={2.7} className="sd-alt" /></span>,
  speakers: <><span {...K("say1")} className="sd-a sd-tag" data-left="">Maya</span><span {...K("say2")} className="sd-a sd-tag">Arjun</span></>,
  shorts: <><span className="sd-chip sd-chip-top">One long talk</span><span className="sd-chip sd-chip-shorts">Three shorts</span></>,
  scenes: <span className="sd-strip">{["ramen", "street", "concert"].map((c, i) => <img key={c} {...K(`scene${i + 1}`)} src={`/videos/show/${c}.webp`} alt="" loading="lazy" />)}</span>,
  highlights: <span className="sd-panel"><Wave seed={1.9} /><Star className="sd-star" style={{ left: "34%" }} /><Star className="sd-star" style={{ left: "70%" }} /><Progress /></span>,
  "edit-text": <span className="sd-panel sd-text">The Earth is <s {...K("strike1")}>really</s> <s {...K("strike2")}>really</s> round</span>,
  script: <span className="sd-panel sd-text"><em><Sparkles /> Hook</em><span {...K("type")} className="sd-a sd-type">What if your morning began an hour later?</span></span>,
  translate: <><span {...K("langA")} className="sd-a sd-sub">Let me tell you a story</span><span {...K("langB")} className="sd-a sd-sub" lang="hi">चलो, एक कहानी सुनाती हूँ</span></>,
  trim: <span className="sd-panel"><Wave seed={1.6} /><span {...K("trim")} className="sd-a sd-trim" /></span>,
  crop: <span {...K("crop")} className="sd-a sd-crop" />,
  rotate: <span className="sd-badge"><RotateCw /></span>,
  flip: <span className="sd-badge"><FlipHorizontal2 /></span>,
  loop: <span {...K("spin")} className="sd-badge sd-a"><RefreshCw /></span>,
  bars: <span className="sd-eq">{Array.from({ length: 9 }, (_, i) => <i key={i} {...K(`eq${(i % 3) + 1}`)} />)}</span>,
  speed: <><span {...K("slow")} className="sd-a sd-chip sd-chip-mid">0.5×</span><span {...K("fast")} className="sd-a sd-chip sd-chip-mid">2×</span></>,
  music: <span className="sd-panel"><em><span {...K("spin")}><Disc3 /></span> Your song</em><Wave seed={1.4} className="sd-alt" /></span>,
  sticker: <span {...K("stick")} className="sd-a sd-sticker"><Star /></span>,
  title: <span {...K("rise")} className="sd-a sd-title">Day 4<small>The blue lake</small></span>,
  logo: <span {...K("gone")} className="sd-a sd-logo"><Gem /> LOGO</span>,
  sharpen: <span {...K("sharpen")} className="sd-a sd-soft" />,
  shake: null,
  rec: <span className="sd-chip sd-rec"><i {...K("blink")} /> REC</span>,
  broll: <span {...K("mid")} className="sd-a sd-chip sd-chip-mid">Extra footage</span>,
  transcript: <span className="sd-panel sd-text"><b>Maya</b> How did it start?<br /><b>Arjun</b> In my kitchen!</span>,
};

export default function ShowClip({ show, play = "view", className = "", children }: { show: Show; play?: Play; className?: string; children?: ReactNode }) {
  const [root, playing] = usePlaying(play);
  const video = useRef<HTMLVideoElement>(null);
  // Mounted on the first play and kept, so a second hover doesn't fetch it again.
  const [wanted, setWanted] = useState(false);
  const [ready, setReady] = useState(false);
  const still = stillAt(show.clip) / CLIP_SEC;

  useEffect(() => {
    if (playing) setWanted(true);
  }, [playing]);
  useEffect(() => {
    const v = video.current;
    const el = root.current;
    if (!v || !el || !playing) return;
    v.currentTime = 0;
    void v.play().catch(() => {}); // the still stays when a browser refuses
    let raf = 0;
    const tick = () => {
      if (v.readyState >= 2 && !v.paused) {
        setReady(true);
        el.style.setProperty("--t", String(v.currentTime / CLIP_SEC));
      }
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelAnimationFrame(raf);
      v.pause();
      setReady(false);
      el.style.setProperty("--t", String(still));
    };
  }, [playing, wanted, root, still]);

  return (
    <span ref={root as React.RefObject<HTMLSpanElement>} className={`sd ${className}`} data-demo={show.demo} style={{ "--t": still } as CSSProperties} aria-hidden="true">
      <span className="sd-a sd-picture" data-cut={show.clip.startsWith("cut-") || undefined}>
        <img src={`/videos/show/${show.clip}.webp`} alt="" loading="lazy" decoding="async" />
        {wanted && <video ref={video} src={`/videos/show/${show.clip}.mp4`} muted loop playsInline disablePictureInPicture style={{ opacity: ready ? 1 : 0 }} />}
      </span>
      {show.demo && DEMO[show.demo]}
      {children}
    </span>
  );
}
