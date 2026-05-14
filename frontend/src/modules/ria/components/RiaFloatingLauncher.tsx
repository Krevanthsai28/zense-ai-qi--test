"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSector, SECTORS } from "@/modules/sector";
import { useRia } from "../store/ria-context";
import { RiaIcon } from "./RiaIcon";

/**
 * Floating ZenRia launcher.
 *
 *  - Floats above page content, never participates in layout, so it
 *    works on every agent screen including the chat-heavy ones.
 *  - Compact pill (smaller than the legacy 64px FAB) → minimises
 *    overlap with page buttons.
 *  - **Drag-to-reposition** anywhere on the viewport edges; the
 *    position snaps to the nearest corner and is persisted in
 *    localStorage (`zenseai_ria_fab_corner`).
 *  - Conic-gradient AI ring + breathing halo + shimmer keep the
 *    modern AI-assistant vibe from the topbar design.
 */

type Corner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

const STORAGE_KEY = "zenseai_ria_fab_corner";
const DRAG_THRESHOLD = 6; // px before we treat as drag vs. click

function loadCorner(): Corner {
  if (typeof window === "undefined") return "bottom-right";
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "bottom-left" || saved === "top-right" || saved === "top-left" || saved === "bottom-right") {
    return saved;
  }
  return "bottom-right";
}

function cornerClasses(c: Corner): string {
  switch (c) {
    case "bottom-right": return "bottom-5 right-5";
    case "bottom-left":  return "bottom-5 left-5";
    case "top-right":    return "top-20 right-5"; // below TopNav
    case "top-left":     return "top-20 left-5";
  }
}

export function RiaFloatingLauncher() {
  const { sector } = useSector();
  const sectorCfg = sector ? SECTORS[sector] : null;
  const { isOpen, setIsOpen, hasSuggestion } = useRia();

  const [corner, setCorner] = useState<Corner>("bottom-right");
  const [dragging, setDragging] = useState(false);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);
  const startRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  // Hydrate position from localStorage
  useEffect(() => {
    setCorner(loadCorner());
  }, []);

  const persist = useCallback((c: Corner) => {
    try { localStorage.setItem(STORAGE_KEY, c); } catch { /* ignore */ }
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    startRef.current = { x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (!startRef.current.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      startRef.current.moved = true;
      setDragging(true);
    }
    if (startRef.current.moved) {
      setDragPos({ x: e.clientX, y: e.clientY });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!startRef.current) return;
    const wasDragging = startRef.current.moved;
    startRef.current = null;

    if (wasDragging) {
      // Snap to nearest corner based on release position
      const x = e.clientX;
      const y = e.clientY;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const next: Corner = (y < h / 2)
        ? (x < w / 2 ? "top-left" : "top-right")
        : (x < w / 2 ? "bottom-left" : "bottom-right");
      setCorner(next);
      persist(next);
      setDragging(false);
      setDragPos(null);
    } else {
      // Treat as click — open ZenRia
      setIsOpen(!isOpen);
    }
  };

  // Hide while open — the slide-in panel becomes the visible affordance
  if (!sectorCfg || isOpen) return null;

  const positionStyle: React.CSSProperties | undefined =
    dragging && dragPos
      ? {
          left: dragPos.x,
          top: dragPos.y,
          right: "auto",
          bottom: "auto",
          transform: "translate(-50%, -50%)",
        }
      : undefined;

  return (
    <div
      className={cn(
        "fixed z-40 select-none",
        !dragging && cornerClasses(corner),
        dragging && "pointer-events-none",
      )}
      style={positionStyle}
    >
      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title="Ask ZenRia (⌘⇧K) · drag to move"
        className={cn(
          "ria-ai-ring group relative flex items-center gap-2.5 h-12 pl-1.5 pr-3 rounded-full",
          "bg-background/85 backdrop-blur-md",
          "shadow-[0_8px_30px_-4px_rgba(99,102,241,0.45)]",
          "hover:shadow-[0_12px_40px_-4px_rgba(139,92,246,0.6)]",
          "transition-all duration-300",
          dragging ? "cursor-grabbing scale-95 opacity-90" : "cursor-pointer hover:scale-[1.03]",
          "pointer-events-auto touch-none",
        )}
      >
        {/* Avatar + breathing halo */}
        <span className="relative flex items-center justify-center w-9 h-9">
          <span
            className={cn(
              "absolute inset-0 rounded-full bg-gradient-to-br blur-md ria-breathe",
              sectorCfg.gradient,
            )}
          />
          <span
            className={cn(
              "relative w-9 h-9 rounded-full bg-gradient-to-br flex items-center justify-center ring-1 ring-white/40 shadow-md",
              sectorCfg.gradient,
            )}
          >
            <RiaIcon size={20} />
          </span>
          {hasSuggestion && (
            <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center">
              <span className="absolute w-3.5 h-3.5 bg-amber-400 rounded-full animate-ping opacity-70" />
              <span className="relative w-2.5 h-2.5 bg-amber-400 rounded-full border-2 border-background" />
            </span>
          )}
        </span>

        <span className="flex flex-col items-start leading-none pr-1">
          <span className="text-[10px] uppercase tracking-wider text-muted-foreground/80 font-medium">
            AI Assistant
          </span>
          <span className="ria-shimmer-text text-sm font-semibold">
            Ask ZenRia
          </span>
        </span>

        <Sparkles className="w-4 h-4 text-violet-500 group-hover:rotate-12 transition-transform" />
      </button>
    </div>
  );
}
