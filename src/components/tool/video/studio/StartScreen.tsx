import { useState } from "react";
import { Clapperboard, FilePlus2, FolderOpen, LifeBuoy, PlayCircle, Upload, Wrench } from "lucide-react";
import type { ProjectMeta } from "../../../../lib/project/storage";
import type { Recoverable } from "../../../../lib/project/recovery";
import { dragHasFiles, filesFromDataTransfer } from "../../../../lib/composition/media-import";
import { ASPECTS, AspectGlyph } from "./LibraryDrawers";
import { CloudAccountButton, useCloud } from "./CloudAccount";
import { AI_TOOLS, type AiToolId } from "./ai-tools-catalog";
import { CAPTION_PRESETS } from "../../../../lib/captions/caption-model";
import { AI_TOOL_SHOW, FEATURED_STYLES, FEATURED_TOOLS } from "../../../../lib/site/showcase";
import ShowClip from "../../../site/ShowClip";
import StyleClip from "../../../site/StyleClip";

/**
 * START SCREEN — the editor's front door: pick a canvas, start from footage (the canvas then matches the first
 * video), reopen recent or crashed work, open a .clipbench file, or explore the sample project. It overlays an
 * already-running empty editor, so project storage and crash recovery are live before anything is chosen.
 */

function ago(t: number): string {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

export default function StartScreen({
  recent,
  recoverable,
  onBlank,
  onFiles,
  onOpenProject,
  onOpenRecent,
  onRecover,
  onDemo,
  onTool,
  onStyle,
  onClose,
}: {
  recent: ProjectMeta[];
  recoverable: Recoverable[];
  onBlank: (width: number, height: number) => void;
  onFiles: (files: File[]) => void;
  onOpenProject: () => void;
  onOpenRecent: (meta: ProjectMeta) => void;
  onRecover: (r: Recoverable) => void;
  onDemo: () => void;
  /** Opens the editor on an AI tool. */
  onTool: (id: AiToolId) => void;
  /** Opens the editor on the captions, with this style picked. */
  onStyle: (presetId: string) => void;
  onClose: () => void;
}) {
  const [over, setOver] = useState(false);
  const cloud = useCloud();
  const tools = FEATURED_TOOLS.map((id) => AI_TOOLS.find((t) => t.id === id)!).filter((t) => !t.credits || cloud?.me?.configured);
  const shown = recent.filter((m) => m.headRevision > 0).slice(0, 6);
  const recentList = (
    <section aria-label="Recent projects">
      <h2 className="studio-heading !text-[13px]">Recent projects</h2>
      {shown.length === 0 ? (
        <p className="border-t border-(--color-border) pt-3 text-[13px] text-(--color-text-muted)">Projects you work on show up here. They're saved in this browser as you edit.</p>
      ) : (
        <ul className="border-t border-(--color-border)" data-testid="start-recent">
          {shown.map((m) => (
            <li key={m.id} className="border-b border-(--color-border)">
              <button type="button" onClick={() => onOpenRecent(m)} className="flex w-full items-center gap-3 px-2 py-2.5 text-left text-[13px] hover:bg-(--studio-hover)">
                <Clapperboard className="h-4 w-4 shrink-0 text-(--color-text-faint)" />
                <span className="min-w-0 flex-1 truncate font-medium">{m.name}</span>
                {m.fileName && <span className="hidden truncate text-(--color-text-muted) sm:block">{m.fileName}</span>}
                <span className="shrink-0 text-(--color-text-muted)">{ago(m.updatedAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
  return (
    <div
      className="studio-scroll absolute inset-0 z-50 overflow-y-auto bg-(--studio-lane)"
      onDragOver={(e) => {
        if (!dragHasFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.stopPropagation();
        setOver(true);
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setOver(false)}
      onDrop={(e) => {
        const files = filesFromDataTransfer(e.dataTransfer);
        setOver(false);
        if (!files.length) return;
        e.preventDefault();
        e.stopPropagation();
        onFiles(files);
      }}
      data-testid="start-screen"
    >
      <div className="flex min-h-full flex-col md:flex-row">
        <nav className="flex shrink-0 flex-col gap-0.5 bg-(--color-surface) p-3 md:w-60 md:p-4" aria-label="Start">
          <a href="/" className="mb-3 flex items-center gap-2.5 px-2 py-1 text-[14px] font-semibold md:mb-6">
            <span className="grid h-7 w-7 place-items-center rounded-[5px] bg-primary-600 text-white">
              <Clapperboard className="h-4 w-4" />
            </span>
            Clipbench Studio
          </a>
          {(
            [
              [FilePlus2, "Empty editor", onClose, undefined],
              [FolderOpen, "Open project file", onOpenProject, undefined],
              [PlayCircle, "Sample project", onDemo, "start-demo"],
            ] as const
          ).map(([Icon, label, run, id]) => (
            <button key={label} type="button" onClick={run} data-testid={id} className="flex items-center gap-2.5 rounded-[4px] px-2 py-2 text-left text-[13px] text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text)">
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
          <a href="/tools" className="flex items-center gap-2.5 rounded-[4px] px-2 py-2 text-[13px] text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text)">
            <Wrench className="h-4 w-4" /> Quick tools
          </a>
          <p className="mt-auto hidden px-2 text-[12px] leading-relaxed text-(--color-text-muted) md:block">Your files stay on this device while you edit. Exports have no watermark.</p>
        </nav>

        <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-9 px-5 py-6 md:px-10 md:py-8">
          <div className="flex items-center justify-between gap-4">
            <h1 className="text-[22px] font-semibold tracking-tight">New project</h1>
            <CloudAccountButton />
          </div>

          {recoverable.length > 0 && (
            <div className="flex flex-col gap-2" data-testid="start-recovery">
              {recoverable.map((r) => (
                <div key={r.sessionId} className="flex flex-wrap items-center gap-3 rounded-md border border-warning-500/40 bg-warning-500/10 px-4 py-3 text-[13px]">
                  <LifeBuoy className="h-4 w-4 text-warning-600" />
                  <span className="flex-1">
                    <b>{r.name}</b> wasn't closed properly. Your unsaved work from {new Date(r.version.savedAt).toLocaleTimeString()} is safe.
                  </span>
                  <button type="button" onClick={() => onRecover(r)} className="rounded-[4px] bg-(--color-text) px-3 py-1.5 text-[12px] font-semibold text-(--color-bg)">
                    Recover it
                  </button>
                </div>
              ))}
            </div>
          )}

          <label className={`flex cursor-pointer items-center gap-5 rounded-lg border border-dashed px-6 py-8 focus-within:border-primary-500 ${over ? "border-primary-400 bg-primary-500/15" : "border-(--color-border-strong) bg-(--color-surface) hover:border-primary-400"}`} data-testid="start-upload">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-primary-600 text-white">
              <Upload className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-[16px] font-semibold">Start from your footage</span>
              <span className="mt-0.5 block text-[13px] text-(--color-text-muted)">Drop videos, photos or music here, or click to choose. The canvas takes the size of your first video.</span>
            </span>
            <input
              type="file"
              multiple
              accept="image/*,video/*,.mov,.heic,.heif,audio/*,.svg"
              className="sr-only"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (files.length) onFiles(files);
              }}
            />
          </label>

          {shown.length > 0 && recentList}

          <section aria-label="What do you want to do?">
            <h2 className="studio-heading !text-[13px]">What do you want to do?</h2>
            <ul className="start-row">
              {tools.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => onTool(t.id)} className="group block w-full text-left" data-testid={`start-tool-${t.id}`}>
                    <ShowClip show={AI_TOOL_SHOW[t.id]} className="rounded-md ring-primary-400 group-hover:ring-2" />
                    <span className="mt-2 block text-[13px] leading-snug font-medium">{t.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section aria-label="Caption styles">
            <h2 className="studio-heading !text-[13px]">Caption styles</h2>
            <ul className="start-row">
              {FEATURED_STYLES.map((id) => CAPTION_PRESETS.find((p) => p.id === id)!).map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => onStyle(p.id)} className="group block w-full text-left" data-testid={`start-style-${p.id}`}>
                    <span className="block overflow-hidden rounded-md ring-primary-400 group-hover:ring-2"><StyleClip preset={p} /></span>
                    <span className="mt-2 block text-[13px] font-medium">{p.label}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[12px] text-(--color-text-muted)">The people and places in these clips were made with AI.</p>
          </section>

          <section aria-label="Start with a blank canvas">
            <h2 className="studio-heading !text-[13px]">Or pick a canvas</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {ASPECTS.map((a) => (
                <button key={a.id} type="button" onClick={() => onBlank(a.width, a.height)} className="group flex flex-col rounded-md border border-(--color-border) bg-(--color-surface) p-3 text-left hover:border-primary-400" data-testid={`start-aspect-${a.id}`}>
                  <span className="mb-3 flex h-20 items-center justify-center rounded-[4px] bg-(--studio-well) text-(--color-text-faint) group-hover:text-primary-400">
                    <AspectGlyph width={a.width} height={a.height} size={52} />
                  </span>
                  <span className="text-[13px] font-medium">{a.label}</span>
                  <span className="mt-0.5 font-mono text-[11px] text-(--color-text-muted)">
                    {a.width}×{a.height}
                  </span>
                  <span className="mt-0.5 text-[11px] text-(--color-text-muted)">{a.hint}</span>
                </button>
              ))}
            </div>
          </section>

          {shown.length === 0 && recentList}
        </div>
      </div>
    </div>
  );
}
