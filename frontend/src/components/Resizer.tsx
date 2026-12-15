import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";

interface ResizerProps {
  label: string;
  controls: string;
  value: number;
  min: number;
  max: number;
  edge: "start" | "end";
  onResize: (width: number) => void;
  onReset: () => void;
}

const STEP = 16;
const LARGE_STEP = 48;

export default function Resizer({ label, controls, value, min, max, edge, onResize, onReset }: ResizerProps) {
  const drag = useRef<{ x: number; value: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const sign = edge === "start" ? 1 : -1;

  const resize = (next: number) => {
    const width = Math.round(Math.min(max, Math.max(min, next)));
    if (width !== value) onResize(width);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.focus();
    drag.current = { x: event.clientX, value };
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current) resize(drag.current.value + sign * (event.clientX - drag.current.x));
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const endDrag = () => {
    drag.current = null;
    setDragging(false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? LARGE_STEP : STEP;
    if (event.key === "ArrowLeft") resize(value - sign * step);
    else if (event.key === "ArrowRight") resize(value + sign * step);
    else if (event.key === "Home") resize(min);
    else if (event.key === "End") resize(max);
    else return;
    event.preventDefault();
  };

  return (
    <div
      className={dragging ? "resizer is-dragging" : "resizer"}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      title="Drag to resize, double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={endDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
    />
  );
}
