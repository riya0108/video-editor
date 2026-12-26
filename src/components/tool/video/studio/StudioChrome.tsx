import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

/**
 * STUDIO CHROME — the editor shell's building blocks: the left tool rail, the library drawer, panel tabs,
 * the resizable lines between panels, modal dialogs and the toast stack. Presentation only; the editor owns all state.
 */

/** Panels from the composition engine render as bordered cards; inside the shell's drawers they sit flat. */
export const FLAT_PANELS = "[&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent [&>section]:shadow-none";

export function RailButton({ icon: Icon, label, active, onClick, badge }: { icon: LucideIcon; label: string; active: boolean; onClick: () => void; badge?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      title={label}
      className={`relative flex w-full flex-col items-center gap-1 rounded-[4px] py-[7px] text-[10.5px] ${active ? "bg-(--studio-hover) text-(--color-text)" : "text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text)"}`}
    >
      {active && <span className="absolute top-1.5 bottom-1.5 left-0 w-[2px] rounded-full bg-primary-500" aria-hidden="true" />}
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.6} />
      <span className="leading-none">{label}</span>
      {badge && <span className="absolute top-1.5 right-3 h-1.5 w-1.5 rounded-full bg-accent-400" aria-hidden="true" />}
    </button>
  );
}

export function Drawer({ title, subtitle, width, onClose, children }: { title: string; subtitle?: string; width: number; onClose: () => void; children: ReactNode }) {
  return (
    <aside style={{ width }} className="absolute inset-y-0 left-[64px] z-20 flex max-w-[calc(100vw-64px)] shrink-0 flex-col bg-(--color-surface) shadow-xl md:static md:max-w-none md:shadow-none" aria-label={title} data-testid="studio-drawer">
      <header className="flex h-8 shrink-0 items-center justify-between border-b border-(--color-border) pr-1 pl-3">
        <h2 className="text-[12px] font-semibold">{title}</h2>
        <button type="button" onClick={onClose} className="studio-icon !h-6 !min-w-6" aria-label="Close panel">
          <X className="h-3.5 w-3.5" />
        </button>
      </header>
      <div className={`studio-scroll min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-4 ${FLAT_PANELS}`}>
        {subtitle && <p className="px-2 pb-3 text-[12px] text-(--color-text-muted)">{subtitle}</p>}
        {children}
      </div>
    </aside>
  );
}

export interface InspectorTab {
  id: string;
  label: string;
}

/** Panel tabs: the open one is underlined and joins the panel below it. */
export function Tabs({ tabs, active, onChange, actions }: { tabs: InspectorTab[]; active: string; onChange: (id: string) => void; actions?: ReactNode }) {
  return (
    <div className="flex h-8 shrink-0 items-stretch border-b border-(--color-border) px-1" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          role="tab"
          aria-selected={t.id === active}
          onClick={() => onChange(t.id)}
          className={`relative px-2 text-[12px] whitespace-nowrap ${t.id === active ? "font-medium text-(--color-text) after:absolute after:inset-x-2 after:-bottom-px after:h-[2px] after:bg-primary-500" : "text-(--color-text-muted) hover:text-(--color-text)"}`}
        >
          {t.label}
        </button>
      ))}
      <span className="flex-1" />
      {actions}
    </div>
  );
}

/** The line between two panels: drag to resize, double-click for the usual size, arrow keys when focused. */
export function Splitter({ axis, value, min, max, grows, initial, label, onChange }: { axis: "x" | "y"; value: number; min: number; max: () => number; grows: 1 | -1; initial: number; label: string; onChange: (v: number) => void }) {
  const clamp = (v: number) => Math.round(Math.max(min, Math.min(max(), v)));
  return (
    <div
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      aria-valuenow={value}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onDoubleClick={() => onChange(initial)}
      onKeyDown={(e) => {
        const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        onChange(clamp(value + d * grows * 16));
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const from = axis === "x" ? e.clientX : e.clientY;
        const move = (ev: PointerEvent) => onChange(clamp(value + ((axis === "x" ? ev.clientX : ev.clientY) - from) * grows));
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          window.removeEventListener("pointercancel", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
        window.addEventListener("pointercancel", up);
      }}
      className={`relative z-10 shrink-0 outline-none after:absolute hover:bg-primary-500 focus-visible:bg-primary-500 ${axis === "x" ? "hidden w-[3px] cursor-col-resize after:inset-y-0 after:-inset-x-1 md:block" : "h-[3px] cursor-row-resize after:inset-x-0 after:-inset-y-1"}`}
    />
  );
}

/**
 * A centered dialog. `keepMounted` hides instead of unmounting, so work running inside it (an export) carries on
 * while it's closed.
 */
export function Modal({ open, title, onClose, children, wide, keepMounted, testId }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean; keepMounted?: boolean; testId?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    ref.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open && !keepMounted) return null;
  return (
    <div className={`fixed inset-0 z-50 items-start justify-center overflow-y-auto bg-black/55 p-4 sm:pt-[8vh] ${open ? "flex" : "hidden"}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid={testId}>
      <div
        ref={ref}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`w-full ${wide ? "max-w-3xl" : "max-w-lg"} rounded-lg border border-(--color-border-strong) bg-(--color-surface) shadow-2xl outline-none`}
      >
        <header className="flex items-center justify-between border-b border-(--color-border) h-10 px-4">
          <h2 className="text-body font-semibold tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-(--color-text-muted) hover:bg-(--color-bg-subtle) hover:text-(--color-text)" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export interface Toast {
  id: number;
  kind: "info" | "warning" | "error";
  text: ReactNode;
}

export function ToastStack({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[88px] z-40 flex flex-col items-center gap-2 px-4" aria-live="polite">
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.kind === "error" ? "alert" : "status"}
          className={`pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border px-4 py-2.5 text-caption shadow-lg backdrop-blur-md animate-fade-in ${
            t.kind === "error"
              ? "border-danger-500/40 bg-danger-500/15 text-(--color-text)"
              : t.kind === "warning"
                ? "border-warning-500/40 bg-warning-500/15 text-(--color-text)"
                : "border-(--color-border) bg-(--color-surface-raised)/95 text-(--color-text)"
          }`}
        >
          <div className="flex-1">{t.text}</div>
          <button type="button" onClick={() => onDismiss(t.id)} className="-mr-1 rounded p-0.5 text-(--color-text-muted) hover:text-(--color-text)" aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border border-(--color-border-strong) bg-(--color-bg-subtle) px-1.5 py-0.5 font-sans text-[11.5px] tracking-wide whitespace-nowrap text-(--color-text-muted)">{children}</kbd>;
}
