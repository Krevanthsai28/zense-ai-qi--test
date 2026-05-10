'use client';

import { useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';

interface KnowledgePopoverProps {
  /** Whether the popover is open */
  open: boolean;
  /** Called when the popover should close (click outside) */
  onClose: () => void;
  /** Ref to the trigger element (used for positioning + click-outside) */
  anchorRef: React.RefObject<HTMLElement | null>;
  /** Content rendered inside the popover */
  children: React.ReactNode;
}

/**
 * Portal-based popover that escapes overflow-hidden ancestors.
 * Positions itself below the anchor element with viewport-aware clamping.
 */
export function KnowledgePopover({ open, onClose, anchorRef, children }: KnowledgePopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);

  // Position the popover relative to the anchor
  const updatePosition = useCallback(() => {
    if (!open || !anchorRef.current || !popoverRef.current) return;
    const rect = anchorRef.current.getBoundingClientRect();
    const el = popoverRef.current;
    const popoverWidth = 420;
    const gap = 8;
    const pad = 12;

    // Horizontal: align to anchor left, clamp to viewport
    let left = rect.left;
    if (left + popoverWidth > window.innerWidth - pad) {
      left = window.innerWidth - popoverWidth - pad;
    }
    if (left < pad) left = pad;

    // Vertical: place below anchor, clamp max-height to available space
    const top = rect.bottom + gap;
    const maxH = Math.max(200, window.innerHeight - top - pad);

    el.style.position = 'fixed';
    el.style.top = `${top}px`;
    el.style.left = `${left}px`;
    el.style.width = `${popoverWidth}px`;
    el.style.maxHeight = `${maxH}px`;
    el.style.overflowY = 'auto';
    el.style.zIndex = '9999';
  }, [open, anchorRef]);

  // Reposition on open, resize, and ancestor scroll
  useEffect(() => {
    if (!open) return;
    // Initial positioning after render
    requestAnimationFrame(updatePosition);

    window.addEventListener('resize', updatePosition);
    const main = anchorRef.current?.closest('main');
    main?.addEventListener('scroll', updatePosition);
    return () => {
      window.removeEventListener('resize', updatePosition);
      main?.removeEventListener('scroll', updatePosition);
    };
  }, [open, updatePosition, anchorRef]);

  // Click-outside: close if click is outside both anchor and popover
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        anchorRef.current && !anchorRef.current.contains(target) &&
        popoverRef.current && !popoverRef.current.contains(target)
      ) {
        onClose();
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  return createPortal(
    <div
      ref={popoverRef}
      className="rounded-xl border border-border bg-card shadow-lg p-4 space-y-3"
    >
      {children}
    </div>,
    document.body,
  );
}
