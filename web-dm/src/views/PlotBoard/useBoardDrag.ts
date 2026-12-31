import React from "react";

export type BoardDrag = { kind: "card" | "column"; id: string; label: string; x: number; y: number };
export type BoardDrop = { columnId: string | null; beforeId: string | null };

const START_DISTANCE = 6;
const EDGE = 60;

/** Where something dropped at this point would land, read from what is on screen. */
function findDrop(board: HTMLElement, drag: BoardDrag): BoardDrop | null {
  const columns = Array.from(board.querySelectorAll<HTMLElement>("[data-board-column]"));
  if (drag.kind === "column") {
    const next = columns.find((column) => {
      if (column.dataset.fixed || column.dataset.boardColumn === drag.id) return false;
      const box = column.getBoundingClientRect();
      return drag.x < box.left + box.width / 2;
    });
    return { columnId: null, beforeId: next?.dataset.boardColumn ?? null };
  }
  const column = columns.find((entry) => {
    const box = entry.getBoundingClientRect();
    return drag.x >= box.left && drag.x <= box.right;
  });
  if (!column) return null;
  const next = Array.from(column.querySelectorAll<HTMLElement>("[data-board-card]")).find((card) => {
    if (card.dataset.boardCard === drag.id) return false;
    const box = card.getBoundingClientRect();
    return drag.y < box.top + box.height / 2;
  });
  return { columnId: column.dataset.boardColumn!, beforeId: next?.dataset.boardCard ?? null };
}

/** Nudges whatever is under the pointer along when a drag reaches its edge. */
function scrollAtEdges(board: HTMLElement, drag: BoardDrag) {
  const push = (at: number, start: number, end: number) => (at < start + EDGE ? -12 : at > end - EDGE ? 12 : 0);
  const box = board.getBoundingClientRect();
  board.scrollLeft += push(drag.x, box.left, box.right);
  if (drag.kind !== "card") return;
  for (const list of board.querySelectorAll<HTMLElement>("[data-board-list]")) {
    const area = list.getBoundingClientRect();
    if (drag.x >= area.left && drag.x <= area.right) list.scrollTop += push(drag.y, area.top, area.bottom);
  }
}

/** Dragging cards between columns, and columns past each other, with a mouse or pen. Touch is left
 * alone so a finger still scrolls; there, a card is moved from its editor. */
export function useBoardDrag(
  boardRef: React.RefObject<HTMLElement | null>,
  onDrop: (drag: BoardDrag, drop: BoardDrop) => void,
) {
  const [state, setState] = React.useState<{ drag: BoardDrag; drop: BoardDrop | null } | null>(null);
  const latestDrop = React.useRef(onDrop);
  React.useEffect(() => { latestDrop.current = onDrop; });
  const cancel = React.useRef<() => void>(() => {});
  React.useEffect(() => () => cancel.current(), []);

  const start = React.useCallback((event: React.PointerEvent, kind: BoardDrag["kind"], id: string, label: string) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    // Controls keep their own clicks, except the ones that also serve as the handle.
    const control = (event.target as Element).closest("a,button,input,label,[role=checkbox]");
    if (control && !control.hasAttribute("data-board-handle")) return;
    cancel.current();
    const origin = { x: event.clientX, y: event.clientY };
    let drag: BoardDrag | null = null;
    let frame = 0;

    const update = () => {
      const board = boardRef.current;
      if (drag && board) setState({ drag, drop: findDrop(board, drag) });
    };
    const keepScrolling = () => {
      if (!drag || !boardRef.current) return;
      scrollAtEdges(boardRef.current, drag);
      update();
      frame = requestAnimationFrame(keepScrolling);
    };
    const move = (next: PointerEvent) => {
      if (!drag && Math.hypot(next.clientX - origin.x, next.clientY - origin.y) < START_DISTANCE) return;
      next.preventDefault();
      const first = !drag;
      drag = { kind, id, label, x: next.clientX, y: next.clientY };
      if (first) keepScrolling();
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("keydown", escape, true);
      drag = null;
      setState(null);
    };
    const finish = (last: PointerEvent) => {
      const board = boardRef.current;
      const dropped = drag && { ...drag, x: last.clientX, y: last.clientY };
      const drop = dropped && board ? findDrop(board, dropped) : null;
      stop();
      if (!dropped) return;
      // Letting go also counts as a click on the card, which would open it.
      const swallow = (click: MouseEvent) => { click.stopPropagation(); click.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, true), 0);
      if (drop) latestDrop.current(dropped, drop);
    };
    const escape = (key: KeyboardEvent) => {
      if (key.key !== "Escape" || !drag) return;
      key.stopPropagation();
      stop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("keydown", escape, true);
    cancel.current = stop;
  }, [boardRef]);

  return { drag: state?.drag ?? null, drop: state?.drop ?? null, start };
}
