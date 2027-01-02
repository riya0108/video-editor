import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowUpRight, Blend, Captions, ChevronRight, Clapperboard, Crop, Eraser, Film, Focus, Image as ImageIcon, Languages, Loader2, Mic, MonitorPlay, PenLine, ScanFace, Scissors, Search, Star, TextCursorInput, Users, UserX, VolumeX, Wand2, AudioLines, MessageCircleOff } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { AI_TOOL_GROUPS, AI_TOOLS, searchAiTools, type AiTool, type AiToolId } from "./ai-tools-catalog";
import { BLUE_HUE, GREEN_HUE } from "../../../../lib/effects/green-screen";
import { formatEta, type BackgroundRemovalState } from "../composition/MasksPanel";
import { useCloud } from "./CloudAccount";

/**
 * AI TOOLS PANEL: a home page that lists every tool by what it does for you, and one page per tool with its steps,
 * the clip it works on and one main button.
 */

const ICON: Record<AiToolId, LucideIcon> = {
  "remove-bg": UserX, "green-screen": Wand2, "add-green": MonitorPlay, "change-bg": ImageIcon,
  "remove-object": Eraser, "blur-face": ScanFace, "find-objects": Search, follow: Focus,
  silences: VolumeX, fillers: MessageCircleOff, "clean-voice": Mic, stems: AudioLines, speakers: Users,
  reframe: Crop, highlights: Star, shorts: Clapperboard, scenes: Scissors, broll: Film,
  captions: Captions, "edit-text": TextCursorInput, script: PenLine, translate: Languages,
};

export const mainBtn = "flex w-full items-center justify-center gap-2 rounded-lg bg-primary-600 px-3 py-2.5 text-body-sm font-semibold text-white hover:bg-primary-700 disabled:pointer-events-none disabled:opacity-45";
export const sideBtn = "flex items-center justify-center gap-1.5 rounded-lg border border-(--color-border) px-3 py-2 text-caption font-medium hover:border-primary-400 hover:bg-(--color-bg-subtle) disabled:pointer-events-none disabled:opacity-45";

function ToolCard({ tool, onOpen, busy }: { tool: AiTool; onOpen: () => void; busy: boolean }) {
  const Icon = ICON[tool.id];
  return (
    <button type="button" onClick={onOpen} data-ai-tool={tool.id} className="group flex w-full items-start gap-3 rounded-xl border border-(--color-border) p-3 text-left hover:border-primary-400 hover:bg-(--color-bg-subtle)">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-primary-500/15 text-primary-500">{busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Icon className="h-[18px] w-[18px]" strokeWidth={1.7} />}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-body-sm leading-5 font-semibold">{tool.name}</span>
        <span className="mt-0.5 block text-caption leading-[1.45] text-(--color-text-muted)">{tool.text}</span>
        {(tool.panel || tool.credits || busy) && (
          <span className="mt-1.5 block text-[11px] text-(--color-text-faint)">{[busy && "Working now", tool.credits && "Uses credits", tool.panel && `Opens ${tool.panel.label}`].filter(Boolean).join(" · ")}</span>
        )}
      </span>
      {tool.panel ? <ArrowUpRight className="mt-1 h-4 w-4 shrink-0 text-(--color-text-faint)" /> : <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-(--color-text-faint)" />}
    </button>
  );
}

export interface ClipChoice {
  id: string;
  label: string;
}

export default function AiToolsHub({ tool, onOpen, onHome, clip, choices, onPickClip, onAddMedia, working, children }: {
  tool: AiTool | null;
  onOpen: (id: AiToolId) => void;
  onHome: () => void;
  /** The clip the open tool will work on; null when the selection doesn't suit it. */
  clip: ClipChoice | null;
  /** Clips on the timeline that suit the open tool. */
  choices: ClipChoice[];
  onPickClip: (id: string) => void;
  onAddMedia: () => void;
  /** Tools running right now. */
  working: ReadonlySet<AiToolId>;
  children: ReactNode;
}) {
  const cloud = useCloud();
  const [query, setQuery] = useState("");
  const top = useRef<HTMLDivElement>(null);
  // A page opened from far down the list starts at its top.
  useEffect(() => {
    top.current?.parentElement?.scrollTo({ top: 0 });
  }, [tool?.id]);
  const offered = (t: AiTool) => !t.credits || !!cloud?.me?.configured;

  if (tool) {
    const ready = !tool.needs || !!clip;
    const Icon = ICON[tool.id];
    return (
      <div ref={top} className="flex flex-col gap-4 px-2" data-testid="ai-tool-page" data-tool={tool.id}>
        <button type="button" onClick={onHome} className="flex items-center gap-1.5 self-start rounded-md py-1 pr-2 text-caption text-(--color-text-muted) hover:text-(--color-text)">
          <ArrowLeft className="h-4 w-4" /> All AI tools
        </button>
        <header className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary-500/15 text-primary-500">
            <Icon className="h-5 w-5" strokeWidth={1.7} />
          </span>
          <span>
            <h3 className="text-body font-semibold tracking-tight">{tool.name}</h3>
            <p className="text-caption text-(--color-text-muted)">{tool.text}</p>
          </span>
        </header>
        {tool.steps && (
          <ol className="flex flex-col gap-2 text-caption">
            {tool.steps.map((s, i) => (
              <li key={s} className="flex gap-2.5">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-(--color-bg-subtle) text-[11px] font-semibold">{i + 1}</span>
                <span className="pt-px">{s}</span>
              </li>
            ))}
          </ol>
        )}
        {tool.needs &&
          (clip ? (
            <p className="flex items-center gap-2 rounded-lg bg-(--color-bg-subtle) px-3 py-2 text-caption" data-testid="ai-tool-clip">
              <Film className="h-3.5 w-3.5 shrink-0 text-(--color-text-muted)" />
              <span className="min-w-0 flex-1 truncate">
                Working on <b className="font-semibold">{clip.label}</b>
              </span>
            </p>
          ) : choices.length ? (
            <div className="flex flex-col gap-1.5" data-testid="ai-tool-pick">
              <p className="text-caption font-medium">Which clip?</p>
              {choices.slice(0, 6).map((c) => (
                <button key={c.id} type="button" className={`${sideBtn} justify-start`} onClick={() => onPickClip(c.id)}>
                  <Film className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">{c.label}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-2 rounded-lg bg-(--color-bg-subtle) p-3 text-caption">
              <p>{tool.needs === "sound" ? "Add a video or recording with sound first." : tool.needs === "video" ? "Add a video first." : "Add a video or picture first."}</p>
              <button type="button" className={sideBtn} onClick={onAddMedia}>
                Add media
              </button>
            </div>
          ))}
        {ready && children}
      </div>
    );
  }

  const found = query.trim() ? searchAiTools(query).filter(offered) : null;
  const card = (t: AiTool) => <ToolCard key={t.id} tool={t} onOpen={() => onOpen(t.id)} busy={working.has(t.id)} />;
  return (
    <div ref={top} className="flex flex-col gap-5 px-2" data-testid="ai-tools-home">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-(--color-text-faint)" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} type="search" placeholder="What do you want to do?" aria-label="Search AI tools" className="w-full rounded-xl border border-(--color-border) bg-(--color-bg-subtle) py-2.5 pr-3 pl-9 text-body-sm focus:border-primary-500 focus:outline-none" />
      </div>
      {found ? (
        found.length ? (
          <div className="flex flex-col gap-2">{found.map(card)}</div>
        ) : (
          <p className="text-caption text-(--color-text-muted)">No tool matches “{query.trim()}”. Try words like background, noise, captions or shorts.</p>
        )
      ) : (
        AI_TOOL_GROUPS.map((g) => (
          <section key={g.title} className="flex flex-col gap-2">
            <h3 className="text-caption font-semibold text-(--color-text-muted)">{g.title}</h3>
            {g.tools.filter(offered).map(card)}
          </section>
        ))
      )}
      <p className="text-[11px] text-(--color-text-faint)">Tools without “Uses credits” are free and run on your own computer.</p>
    </div>
  );
}

export const aiToolById = (id: AiToolId | null) => AI_TOOLS.find((t) => t.id === id) ?? null;

// ---------------------------------------------------------------------------
// Background tools
// ---------------------------------------------------------------------------

export interface BackgroundToolProps {
  mode: "remove-bg" | "green-screen" | "add-green" | "change-bg";
  locked: boolean;
  isVideo: boolean;
  /** The subject has been cut out by AI. */
  cutOut: boolean;
  removal: BackgroundRemovalState;
  onRemove: () => void;
  onCancel: () => void;
  onRestore: () => void;
  onAddGreen: () => void;
  /** The green-screen settings in use, or null. */
  screen: { hue: number; strength: number; softness: number; spill: number } | null;
  /** Finds the screen's colour and removes it; false when there's no green or blue screen in the picture. */
  onKeyScreen: () => Promise<boolean>;
  onScreen: (params: Record<string, number>) => void;
  onScreenDraft: (params: Record<string, number> | null) => void;
  onClearScreen: () => void;
  onOpen: (id: AiToolId) => void;
  /** Colour, picture and blur choices for behind the subject. */
  swap: ReactNode;
}

function ScreenSlider({ label, hint, value, onDraft, onCommit }: { label: string; hint: string; value: number; onDraft: (v: number) => void; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => v !== value && onCommit(v);
  return (
    <label className="flex flex-col gap-1 text-caption">
      <span className="flex justify-between font-medium">
        {label} <span className="font-normal text-(--color-text-muted) tabular-nums">{Math.round(v * 100)}%</span>
      </span>
      <input type="range" min={0} max={1} step={0.01} value={v} aria-label={label} className="w-full accent-primary-500" onChange={(e) => (setV(Number(e.target.value)), onDraft(Number(e.target.value)))} onPointerUp={commit} onKeyUp={commit} onBlur={commit} />
      <span className="text-[11px] text-(--color-text-faint)">{hint}</span>
    </label>
  );
}

export function BackgroundTool(p: BackgroundToolProps) {
  const [looking, setLooking] = useState(false);
  const [noScreen, setNoScreen] = useState(false);
  const b = p.removal.busy;
  const loading = b?.modelFraction !== undefined && b.modelFraction < 1;
  const fraction = b ? (loading ? b.modelFraction! : b.done / Math.max(1, b.total)) : 0;
  const key = async () => {
    setLooking(true);
    setNoScreen(false);
    try {
      setNoScreen(!(await p.onKeyScreen()));
    } finally {
      setLooking(false);
    }
  };

  const progress = b && (
    <div className="flex flex-col gap-2 rounded-lg bg-primary-500/10 p-3 text-caption" role="status">
      <span className="flex items-center gap-2 font-medium">
        <Loader2 className="h-4 w-4 animate-spin text-primary-500" />
        {loading ? "Getting the AI ready (first time only)" : "Cutting out the subject"}
        <span className="ml-auto tabular-nums">{Math.round(fraction * 100)}%</span>
      </span>
      <span className="h-1.5 overflow-hidden rounded-full bg-(--color-border)">
        <span className="block h-full bg-primary-500" style={{ width: `${fraction * 100}%` }} />
      </span>
      <span className="flex items-center justify-between text-(--color-text-muted)">
        {b.etaSec !== undefined ? `About ${formatEta(b.etaSec)} left` : "Keep this tab open"}
        <button type="button" className="underline" onClick={p.onCancel}>
          Stop
        </button>
      </span>
    </div>
  );
  const error = p.removal.error && (
    <p className="rounded-lg bg-danger-500/10 px-3 py-2 text-caption" role="alert">
      {p.removal.error}
    </p>
  );
  const timing = p.isVideo && <p className="text-[11px] text-(--color-text-faint)">Every frame is cut out one by one, so an 8-second clip can take about 2 minutes. Trim the clip first to save time.</p>;

  if (p.mode === "green-screen") {
    const s = p.screen;
    if (!s)
      return (
        <div className="flex flex-col gap-3">
          <button type="button" className={mainBtn} disabled={p.locked || looking} onClick={() => void key()} data-testid="key-screen">
            {looking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wand2 className="h-4 w-4" />} Remove green screen
          </button>
          {noScreen && (
            <div className="flex flex-col gap-2 rounded-lg bg-warning-500/10 p-3 text-caption" role="alert">
              <p>There doesn't seem to be a green or blue screen in this picture. To cut someone out of an ordinary background, use Remove background.</p>
              <button type="button" className={sideBtn} onClick={() => p.onOpen("remove-bg")}>
                Go to Remove background
              </button>
              <span className="flex items-center justify-center gap-3 text-(--color-text-muted)">
                Use anyway:
                <button type="button" className="underline" onClick={() => p.onScreen({ hue: GREEN_HUE })}>
                  green
                </button>
                <button type="button" className="underline" onClick={() => p.onScreen({ hue: BLUE_HUE })}>
                  blue
                </button>
              </span>
            </div>
          )}
        </div>
      );
    const slider = (key: "strength" | "softness" | "spill", label: string, hint: string) => <ScreenSlider label={label} hint={hint} value={s[key]} onDraft={(v) => p.onScreenDraft({ [key]: v })} onCommit={(v) => (p.onScreenDraft(null), p.onScreen({ [key]: v }))} />;
    return (
      <div className="flex flex-col gap-4" data-testid="screen-settings">
        {slider("strength", "Strength", "Higher removes more of the screen. Lower it if the person starts to vanish.")}
        {slider("softness", "Soft edges", "Higher keeps fine hair and motion blur.")}
        {slider("spill", "Remove color glow", "Takes the green tint off skin and hair.")}
        <button type="button" className={sideBtn} disabled={p.locked} onClick={p.onClearScreen}>
          Bring the green screen back
        </button>
        {p.swap}
      </div>
    );
  }

  const done = p.cutOut || (p.mode === "change-bg" && !!p.screen);
  if (b) return <>{progress}</>;
  if (p.mode === "add-green")
    return (
      <div className="flex flex-col gap-3">
        <button type="button" className={mainBtn} disabled={p.locked} onClick={p.onAddGreen} data-testid="add-green">
          <MonitorPlay className="h-4 w-4" /> Put on a green screen
        </button>
        {error}
        {!p.cutOut && timing}
      </div>
    );
  if (!done)
    return (
      <div className="flex flex-col gap-3">
        <button type="button" className={mainBtn} disabled={p.locked} onClick={p.onRemove} data-testid="ai-remove-bg">
          <UserX className="h-4 w-4" /> {p.mode === "change-bg" ? "Cut out the subject" : "Remove background"}
        </button>
        {error}
        {timing}
        <button type="button" className={sideBtn} onClick={() => p.onOpen("green-screen")}>
          Filmed on a green screen? Use this, it's faster
        </button>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      <p className="flex items-center gap-2 text-caption font-medium" role="status">
        <Blend className="h-4 w-4 text-success-500" /> Background removed. Choose what goes behind:
      </p>
      {p.swap}
      {p.cutOut && (
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className={sideBtn} disabled={p.locked} onClick={p.onRestore}>
            Undo cutout
          </button>
          <button type="button" className={sideBtn} disabled={p.locked} onClick={p.onRemove}>
            Do it again
          </button>
        </div>
      )}
    </div>
  );
}
