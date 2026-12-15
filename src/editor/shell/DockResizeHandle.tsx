import { useRef, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { EditorLayoutLimit } from './editorLayout';

export interface DockResizeHandleProps {
  orientation: 'vertical' | 'horizontal';
  label: string;
  size: number;
  defaultSize: number;
  limit: EditorLayoutLimit;
  /** +1 when dragging right/down grows the dock, -1 when it shrinks it. */
  direction: 1 | -1;
  hideBelow?: 'md' | 'lg';
  onChange: (size: number) => void;
}

const clamp = (value: number, limit: EditorLayoutLimit): number =>
  Math.min(limit.max, Math.max(limit.min, Math.round(value)));

/**
 * Pointer + keyboard resize handle for a dock edge. It owns no layout state;
 * it only reports a clamped size back to the shell.
 */
export const DockResizeHandle = ({
  orientation,
  label,
  size,
  defaultSize,
  limit,
  direction,
  hideBelow = 'md',
  onChange,
}: DockResizeHandleProps) => {
  const dragRef = useRef<{ position: number; size: number } | null>(null);
  const isVertical = orientation === 'vertical';
  const visibilityClass = isVertical ? (hideBelow === 'lg' ? 'hidden lg:block' : 'hidden md:block') : '';

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragRef.current = { position: isVertical ? event.clientX : event.clientY, size };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const position = isVertical ? event.clientX : event.clientY;
    onChange(clamp(drag.size + direction * (position - drag.position), limit));
  };

  const endDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const growKey = isVertical ? 'ArrowRight' : 'ArrowDown';
    const shrinkKey = isVertical ? 'ArrowLeft' : 'ArrowUp';
    if (event.key === 'Home') {
      event.preventDefault();
      onChange(clamp(defaultSize, limit));
      return;
    }
    if (event.key !== growKey && event.key !== shrinkKey) return;
    event.preventDefault();
    const delta = event.key === growKey ? 16 * direction : -16 * direction;
    onChange(clamp(size + delta, limit));
  };

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={isVertical ? 'vertical' : 'horizontal'}
      aria-valuemin={limit.min}
      aria-valuemax={limit.max}
      aria-valuenow={Math.round(size)}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={onKeyDown}
      className={`shrink-0 touch-none bg-[#1a251e] transition-colors hover:bg-[#a8d47b]/50 focus-visible:bg-[#a8d47b]/60 focus-visible:outline-none ${
        isVertical
          ? `w-1.5 cursor-col-resize ${visibilityClass}`
          : 'h-1.5 w-full cursor-row-resize'
      }`}
    />
  );
};
