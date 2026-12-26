"use client";

import { LoaderCircle, Maximize2, Minimize2, Minus, Plus } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { share, type Model3D } from "@/lib/charts/model3d";
import type { Scene3D, View3D } from "@/lib/charts/scene3d";

const VIEWS: { id: View3D; label: string }[] = [
  { id: "angle", label: "Reset view" },
  { id: "front", label: "Front" },
  { id: "top", label: "Top" },
];

/** Interactive 3D bars, or a ring for pie charts: drag to turn, zoom, and point at a bar to read its number. */
export function Chart3D({ model, onError }: { model: Model3D; onError: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene3D | null>(null);
  const fail = useRef(onError);
  const isExpanded = useRef(false);
  const [ready, setReady] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);

  useEffect(() => {
    fail.current = onError;
  }, [onError]);

  useEffect(() => {
    let live = true;
    import("@/lib/charts/scene3d")
      .then(({ createScene3D }) => {
        if (!live || !host.current) return;
        scene.current = createScene3D(host.current, model, () => live && fail.current());
        scene.current.setExpanded(isExpanded.current);
        setFocus(null); // New data starts with every row showing.
        setReady(true);
      })
      .catch((e) => {
        console.warn("3D chart unavailable", e);
        if (live) fail.current();
      });
    return () => {
      live = false;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [model]);

  useEffect(() => {
    isExpanded.current = expanded;
    scene.current?.setExpanded(expanded);
    if (!expanded) return;
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const close = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setExpanded(false);
    window.addEventListener("keydown", close);
    return () => {
      document.body.style.overflow = before;
      window.removeEventListener("keydown", close);
    };
  }, [expanded]);

  function onKey(e: KeyboardEvent) {
    const s = scene.current;
    if (!s) return;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => s.step(-1, 0),
      ArrowRight: () => s.step(1, 0),
      ArrowUp: () => s.step(0, -1),
      ArrowDown: () => s.step(0, 1),
      "+": () => s.zoom(0.8),
      "=": () => s.zoom(0.8),
      "-": () => s.zoom(1.25),
    };
    if (!moves[e.key]) return;
    e.preventDefault();
    moves[e.key]();
  }

  const total = model.total;
  // A ring seen from the front is only its edge, so that view is for bars.
  const views = total === null ? VIEWS : VIEWS.filter((v) => v.id !== "front");
  /** Each slice's share, always in view below the ring, because tilt can make slices look bigger or smaller. */
  const shareOf = (z: number) => total !== null && share(model.bars.find((b) => b.z === z)?.value ?? 0, total);
  const piece = total === null ? "row" : "slice";
  const rows = model.zColors && model.zLabels.length > 1 ? model.zLabels : [];
  const round =
    "grid place-items-center size-9 rounded-full bg-white/90 text-zinc-700 ring-1 ring-black/5 shadow-sm hover:bg-zinc-100";
  const across = model.zName ? `${model.xName} × ${model.zName}` : model.xName;

  return (
    <div
      className={
        expanded
          ? "fixed inset-0 z-50 flex flex-col gap-3 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:p-6"
          : "flex flex-col gap-3"
      }
      role={expanded ? "dialog" : undefined}
      aria-modal={expanded || undefined}
      aria-label={expanded ? "3D chart, full screen" : undefined}
    >
      <p className="text-xs text-zinc-500">
        {model.valueName && <span className="font-medium text-zinc-700">{model.valueName}</span>}
        {model.valueName ? " by " : ""}
        {across}
      </p>

      <div className={`relative overflow-hidden rounded-2xl ${expanded ? "flex-1 min-h-0" : "h-96"}`}>
        <div
          ref={host}
          tabIndex={0}
          role="group"
          aria-label={`3D ${total === null ? "bar" : "ring"} chart of ${model.valueName ?? model.zLabels.join(", ")} by ${across}. Use the arrow keys to read each ${total === null ? "bar" : "slice"}, or the Table button for all numbers.`}
          onKeyDown={onKey}
          onBlur={() => scene.current?.clearSelection()}
          className="absolute inset-0 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400"
        />
        {!ready && (
          <p className="absolute inset-0 grid place-items-center text-sm text-zinc-500">
            <span className="flex items-center gap-2">
              <LoaderCircle className="size-4 animate-spin" /> Building the 3D chart…
            </span>
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1" role="group" aria-label="Camera view">
          {views.map((v) => (
            <button
              key={v.id}
              onClick={() => scene.current?.setView(v.id)}
              className="h-9 rounded-full bg-zinc-100 px-3.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200"
            >
              {v.label}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5">
          <button className={round} onClick={() => scene.current?.zoom(1.25)} title="Zoom out" aria-label="Zoom out">
            <Minus className="size-4" />
          </button>
          <button className={round} onClick={() => scene.current?.zoom(0.8)} title="Zoom in" aria-label="Zoom in">
            <Plus className="size-4" />
          </button>
          <button
            className={round}
            onClick={() => setExpanded((x) => !x)}
            title={expanded ? "Exit full screen" : "Full screen"}
            aria-label={expanded ? "Exit full screen" : "Full screen"}
          >
            {expanded ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
        </div>
      </div>

      {rows.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Show one ${piece} at a time`}>
          {rows.map((name, z) => (
            <button
              key={z}
              aria-pressed={focus === z}
              onClick={() => {
                const next = focus === z ? null : z;
                setFocus(next);
                scene.current?.focusRow(next);
              }}
              title={focus === z ? "Show all" : `Show only ${name}`}
              className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs ring-1 ${
                focus === z ? "bg-zinc-900 text-white ring-zinc-900" : "bg-white text-zinc-700 ring-zinc-200 hover:bg-zinc-50"
              } ${focus !== null && focus !== z ? "opacity-50" : ""}`}
            >
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: model.zColors![z] }} />
              <span className="truncate">{name}</span>
              {total !== null && <span className="font-semibold tabular-nums">{shareOf(z)}</span>}
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-zinc-500">
        Drag to turn. Point at or tap a {total === null ? "bar" : "slice"} for its number.
        {rows.length > 0 && ` Press a name to see only that ${piece}.`}
      </p>
    </div>
  );
}
