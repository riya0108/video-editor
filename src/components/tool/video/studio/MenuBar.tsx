import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, Menu as MenuIcon, Search } from "lucide-react";
import { flattenMenus, keyLabel, searchCommands, type Command, type Menu, type MenuEntry } from "./commands";

/** MENU BAR, right-click menus and the command search — three views of the same command list (commands.ts). */

const row = "flex w-full items-center gap-2 rounded-[4px] px-2 py-[5px] text-left text-[12px] leading-4 outline-none";

function Item({ cmd, onDone, onSub, subOpen }: { cmd: Command; onDone: () => void; onSub: (id: string | null) => void; subOpen: boolean }) {
  const body = (
    <>
      <span className="grid w-3.5 shrink-0 place-items-center">{cmd.checked ? <Check className="h-3.5 w-3.5" /> : cmd.icon ? <cmd.icon className="h-3.5 w-3.5 opacity-70" /> : null}</span>
      <span className="min-w-0 flex-1 truncate">{cmd.label}</span>
      {cmd.keys && <span className="pl-5 text-[11.5px] tracking-wide opacity-55">{keyLabel(cmd.keys)}</span>}
      {cmd.items && <ChevronRight className="h-3.5 w-3.5 opacity-60" />}
    </>
  );
  const cls = `${row} ${cmd.disabled ? "opacity-35" : "hover:bg-primary-600 hover:text-white focus:bg-primary-600 focus:text-white"} ${subOpen ? "bg-primary-600 text-white" : ""}`;
  if (cmd.href)
    return (
      <a role="menuitem" tabIndex={-1} href={cmd.href} className={cls} onMouseEnter={() => onSub(null)} onClick={onDone}>
        {body}
      </a>
    );
  return (
    <button
      type="button"
      role={cmd.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={cmd.checked}
      aria-haspopup={cmd.items ? "menu" : undefined}
      aria-expanded={cmd.items ? subOpen : undefined}
      aria-disabled={cmd.disabled || undefined}
      tabIndex={-1}
      data-command={cmd.id}
      className={cls}
      onMouseEnter={() => onSub(cmd.items && !cmd.disabled ? cmd.id : null)}
      onClick={() => {
        if (cmd.disabled) return;
        if (cmd.items) return onSub(subOpen ? null : cmd.id);
        onDone();
        cmd.run?.();
      }}
    >
      {body}
    </button>
  );
}

/** One open menu. Arrow keys move, → opens a submenu, ← closes it, Escape closes everything. */
export function MenuList({ items, onDone, onLeft, onRight, autoFocus, label }: { items: MenuEntry[]; onDone: () => void; onLeft?: () => void; onRight?: () => void; autoFocus?: boolean; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<string | null>(null);
  const [subFocus, setSubFocus] = useState(false);
  const [flip, setFlip] = useState(false);
  const options = () => [...(ref.current?.querySelectorAll<HTMLElement>(":scope > [data-row] > [role^=menuitem]") ?? [])];
  useEffect(() => {
    if (autoFocus) options()[0]?.focus();
  }, [autoFocus]);
  // Near the right edge submenus open to the left; a long menu scrolls inside the window.
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setFlip(r.right + 230 > window.innerWidth);
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className="studio-pop min-w-56 p-1 text-(--color-text)"
      onKeyDown={(e) => {
        const all = options();
        const i = all.indexOf(document.activeElement as HTMLElement);
        const openItem = i >= 0 && all[i].getAttribute("aria-haspopup") ? all[i].dataset.command! : null;
        if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus();
        else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus();
        else if (e.key === "Home") all[0]?.focus();
        else if (e.key === "End") all[all.length - 1]?.focus();
        else if ((e.key === "ArrowRight" || e.key === "Enter" || e.key === " ") && openItem) {
          setSubFocus(true);
          setSub(openItem);
        } else if (e.key === "ArrowRight") onRight?.();
        else if (e.key === "ArrowLeft") onLeft?.();
        else if (e.key === "Escape") onDone();
        else if (e.key !== "Enter" && e.key !== " " && e.key !== "Tab") {
          const hit = all.find((el) => el.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()));
          if (e.key.length === 1 && hit) hit.focus();
          e.stopPropagation();
          return;
        } else {
          e.stopPropagation();
          if (e.key === "Tab") onDone();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {items.map((it, i) =>
        it === "-" ? (
          <div key={`sep-${i}`} role="separator" className="mx-2 my-1 h-px bg-(--color-border)" />
        ) : (
          <div key={it.id} data-row className="relative">
            <Item cmd={it} onDone={onDone} subOpen={sub === it.id} onSub={(id) => (setSubFocus(false), setSub(id))} />
            {it.items && sub === it.id && (
              <div className={`absolute -top-1 z-10 ${flip ? "right-full" : "left-full"}`}>
                <MenuList
                  items={it.items}
                  label={it.label}
                  onDone={onDone}
                  autoFocus={subFocus}
                  onLeft={() => {
                    setSub(null);
                    ref.current?.querySelector<HTMLElement>(`[data-command="${it.id}"]`)?.focus();
                  }}
                />
              </div>
            )}
          </div>
        ),
      )}
    </div>
  );
}

export function MenuBar({ menus }: { menus: Menu[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [byKey, setByKey] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(null), []);
  const step = (d: number) => {
    const i = menus.findIndex((m) => m.id === open);
    setByKey(true);
    setOpen(menus[(i + d + menus.length) % menus.length].id);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !bar.current?.contains(e.target as Node) && close();
    window.addEventListener("pointerdown", away, true);
    return () => window.removeEventListener("pointerdown", away, true);
  }, [open, close]);
  return (
    <>
      <div ref={bar} role="menubar" aria-label="Main menu" className="hidden items-center lg:flex" data-testid="menu-bar">
        {menus.map((m) => (
          <div key={m.id} className="relative">
            <button
              type="button"
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={open === m.id}
              data-menu={m.id}
              onClick={() => {
                setByKey(false);
                setOpen(open === m.id ? null : m.id);
              }}
              onMouseEnter={() => open && open !== m.id && (setByKey(false), setOpen(m.id))}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setByKey(true);
                  setOpen(m.id);
                }
              }}
              className={`rounded-[4px] px-2 py-1 text-[12px] ${open === m.id ? "bg-(--studio-hover) text-(--color-text)" : "text-(--color-text-muted) hover:bg-(--studio-hover) hover:text-(--color-text)"}`}
            >
              {m.label}
            </button>
            {open === m.id && (
              <div className="absolute top-full left-0 z-50 mt-1">
                <MenuList key={`${m.id}-${byKey}`} items={m.items} label={m.label} onDone={close} autoFocus={byKey} onLeft={() => step(-1)} onRight={() => step(1)} />
              </div>
            )}
          </div>
        ))}
      </div>
      {/* Narrow windows: the same menus behind one button. */}
      <div className="relative lg:hidden">
        <button type="button" onClick={() => setOpen(open ? null : "all")} aria-expanded={!!open} aria-label="Menu" className="studio-icon">
          <MenuIcon className="h-4 w-4" />
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-40" onClick={close} aria-hidden="true" />
            <div className="studio-pop studio-scroll absolute top-full left-0 z-50 mt-1 max-h-[75vh] w-64 overflow-y-auto p-1">
              {menus.map((m) => (
                <details key={m.id} className="group">
                  <summary className={`${row} cursor-pointer list-none font-medium hover:bg-(--studio-hover)`}>
                    <ChevronRight className="h-3.5 w-3.5 transition-transform group-open:rotate-90" /> {m.label}
                  </summary>
                  {flattenMenus([m]).map(({ command: c }) => (
                    <Item key={c.id} cmd={c} onDone={close} onSub={() => {}} subOpen={false} />
                  ))}
                </details>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

export function ContextMenu({ at, items, onClose }: { at: { x: number; y: number }; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (r) setPos({ x: Math.max(4, Math.min(at.x, window.innerWidth - r.width - 4)), y: Math.max(4, Math.min(at.y, window.innerHeight - r.height - 4)) });
  }, [at]);
  return (
    <div
      className="fixed inset-0 z-50"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onContextMenu={(e) => {
        e.preventDefault();
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={ref} className="absolute" style={{ left: pos.x, top: pos.y }} data-testid="context-menu">
        <MenuList items={items} label="Actions" onDone={onClose} autoFocus />
      </div>
    </div>
  );
}

/** ⌘K — type what you want to do. Lists every command, and shows the shortcut so the next time is faster. */
export function CommandSearch({ menus, onClose }: { menus: Menu[]; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const all = useMemo(() => flattenMenus(menus), [menus]);
  const hits = useMemo(() => searchCommands(all, q).slice(0, 60), [all, q]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise from scrollIntoView, which React would take for a clean-up function.
    list.current?.children[at]?.scrollIntoView({ block: "nearest" });
  }, [at]);
  const run = (c: Command | undefined) => {
    if (!c || c.disabled) return;
    onClose();
    if (c.href) window.location.href = c.href;
    else c.run?.();
  };
  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/45 px-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()} data-testid="command-search">
      <div role="dialog" aria-modal="true" aria-label="Search every tool and command" className="studio-pop flex h-fit max-h-[62vh] w-full max-w-xl flex-col overflow-hidden">
        <label className="flex items-center gap-2.5 border-b border-(--color-border) px-3.5 py-3">
          <Search className="h-4 w-4 text-(--color-text-muted)" />
          <input
            autoFocus
            value={q}
            onChange={(e) => (setQ(e.target.value), setAt(0))}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setAt((i) => Math.min(hits.length - 1, i + 1));
              else if (e.key === "ArrowUp") setAt((i) => Math.max(0, i - 1));
              else if (e.key === "Enter") run(hits[at]?.command);
              else if (e.key === "Escape") onClose();
              else return;
              e.preventDefault();
            }}
            placeholder="What do you want to do? Try “blur”, “captions” or “split”"
            aria-label="Search commands"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-hits"
            aria-activedescendant={hits[at] ? `cmd-${hits[at].command.id}` : undefined}
            className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-(--color-text-faint)"
          />
        </label>
        <ul ref={list} id="command-hits" role="listbox" className="studio-scroll min-h-0 overflow-y-auto p-1">
          {hits.map(({ command: c, path }, i) => (
            <li key={`${path}-${c.id}`} id={`cmd-${c.id}`} role="option" aria-selected={i === at} aria-disabled={c.disabled} onMouseMove={() => setAt(i)} onClick={() => run(c)} className={`flex cursor-pointer items-center gap-3 rounded-[4px] px-2.5 py-1.5 text-[13px] ${i === at ? "bg-primary-600 text-white" : ""} ${c.disabled ? "opacity-40" : ""}`}>
              <span className="min-w-0 flex-1 truncate">{c.label}</span>
              <span className="truncate text-[11px] opacity-60">{path}</span>
              {c.keys && <span className="text-[12px] tracking-wide opacity-75">{keyLabel(c.keys)}</span>}
            </li>
          ))}
          {hits.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-(--color-text-muted)">Nothing matches “{q}”. Try another word.</li>}
        </ul>
      </div>
    </div>
  );
}
