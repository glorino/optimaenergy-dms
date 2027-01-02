"use client";

import { useState, type ReactNode } from "react";

/**
 * Drag type used to pass the document id from a list row to a folder target.
 * Custom types must be lowercase — browsers silently drop anything else.
 */
export const DOC_DRAG_TYPE = "application/x-optima-doc";

/**
 * Wraps one desktop table row so it can be dragged onto a folder in the
 * folder tree (see folder-browser.tsx). Server-rendered cells pass through
 * as children — only the drag behaviour lives here.
 *
 * The inner links opt out of their native link-drag so the whole row moves.
 */
export default function DraggableRow({
  id,
  className = "",
  children,
}: {
  id: string;
  className?: string;
  children: ReactNode;
}) {
  const [dragging, setDragging] = useState(false);

  return (
    <tr
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(DOC_DRAG_TYPE, id);
        // Firefox refuses to start a drag without plain-text data.
        e.dataTransfer.setData("text/plain", id);
        e.dataTransfer.effectAllowed = "move";
        setDragging(true);
      }}
      onDragEnd={() => setDragging(false)}
      className={`${className} cursor-grab active:cursor-grabbing${
        dragging ? " opacity-50" : ""
      }`}
    >
      {children}
    </tr>
  );
}
