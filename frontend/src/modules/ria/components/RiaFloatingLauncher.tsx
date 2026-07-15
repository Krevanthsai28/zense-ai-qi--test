"use client";

import { useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSector, SECTORS } from "@/modules/sector";
import { useRia } from "../store/ria-context";
import { RiaIcon } from "./RiaIcon";

/**
 * Floating ZenRia launcher.
 *
 *  - Floats above page content; never participates in layout, so it
 *    works on every screen including chat-heavy ones.
 *  - **Drag to reposition** anywhere within the viewport. The drag
 *    is session-transient: on a page navigation or full refresh the
 *    launcher snaps back to the bottom-right so it can't be lost
 *    off-screen or trapped behind a new page's UI.
 *  - Conic-gradient AI ring + breathing halo + shimmer keep the
 *    modern AI-assistant vibe.
 */

const DRAG_THRESHOLD = 6; // px before we treat as drag vs. click
const EDGE_MARGIN = 8;    // keep launcher this many px inside viewport

// Estimated launcher dimensions for clamp math pre-mount.
const APPROX_W = 200;
const APPROX_H = 56;

interface Position {
  x: number;
  y: number;
}

function clampToViewport(x: number, y: number, w: number, h: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), vw - w - EDGE_MARGIN),
    y: Math.min(Math.max(EDGE_MARGIN, y), vh - h - EDGE_MARGIN),
  };
}

export function RiaFloatingLauncher() {
  const isClient = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const { sector } = useSector();
  const sectorCfg = sector ? SECTORS[sector] : null;
  const { isOpen, setIsOpen, hasSuggestion } = useRia();
  usePathname();

  const [position, setPosition] = useState<Position | null>(null);
  const [dragging, setDragging] = useState(false);
  // Live pixel offset during drag; resolved back to percentages on release.
  const [dragXY, setDragXY] = useState<{ x: number; y: number } | null>(null);
  const nodeRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<{
    px: number; py: number;   // pointer start
    ox: number; oy: number;   // launcher origin at drag-start
    moved: boolean;
  } | null>(null);

  const onPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = nodeRef.current?.getBoundingClientRect();
    const origin = position ?? {
      x: rect?.left ?? EDGE_MARGIN,
      y: rect?.top ?? EDGE_MARGIN,
    };
    startRef.current = {
      px: e.clientX,
      py: e.clientY,
      ox: origin.x,
      oy: origin.y,
      moved: false,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.px;
    const dy = e.clientY - startRef.current.py;
    if (!startRef.current.moved && Math.hypot(dx, dy) > DRAG_THRESHOLD) {
      startRef.current.moved = true;
      setDragging(true);
    }
    if (startRef.current.moved) {
      const w = nodeRef.current?.offsetWidth ?? APPROX_W;
      const h = nodeRef.current?.offsetHeight ?? APPROX_H;
      const next = clampToViewport(
        startRef.current.ox + dx,
        startRef.current.oy + dy,
        w,
        h,
      );
      setDragXY(next);
    }
  };

  const onPointerUp = () => {
    if (!startRef.current) return;
    const wasDragging = startRef.current.moved;
    const finalXY = dragXY;
    startRef.current = null;
    setDragging(false);
    setDragXY(null);

    if (wasDragging && finalXY) {
      setPosition(finalXY);
    } else {
      // Treat as click — open the chat overlay
      setIsOpen(!isOpen);
    }
  };

  // Hide while open — the slide-in panel becomes the visible affordance.
  if (!isClient || !sectorCfg || isOpen) return null;

  const xy = dragXY ?? position;
  const positionStyle: React.CSSProperties = xy
    ? { left: xy.x, top: xy.y }
    : { right: EDGE_MARGIN, bottom: EDGE_MARGIN };

  return (
    <div
      ref={nodeRef}
      className="fixed z-40 select-none"
      style={positionStyle}
    >
      <button
        type="button"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        title="Click to open · drag to move"
        className={cn(
          "ria-ai-ring group relative flex items-center gap-2.5 h-12 pl-1.5 pr-3 rounded-full",
          "bg-background/85 backdrop-blur-md",
          "shadow-[0_8px_30px_-4px_rgba(99,102,241,0.45)]",
          "hover:shadow-[0_12px_40px_-4px_rgba(139,92,246,0.6)]",
          "transition-shadow duration-300",
          dragging ? "cursor-grabbing scale-95 opacity-90" : "cursor-grab hover:scale-[1.03]",
          "touch-none",
        )}
      >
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
