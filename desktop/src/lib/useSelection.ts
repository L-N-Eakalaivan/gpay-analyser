import { useCallback, useMemo, useRef, useState } from 'react';

export interface ToggleEvent {
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
}

/** Inclusive slice of `ordered` between the anchor and the clicked item. */
export function rangeIds(ordered: string[], anchor: string, target: string): string[] {
  const from = ordered.indexOf(anchor);
  const to = ordered.indexOf(target);
  if (from < 0 || to < 0) return [];
  const [start, end] = from <= to ? [from, to] : [to, from];
  return ordered.slice(start, end + 1);
}

/**
 * Selection state for lists and tables.
 *
 * `toggle` understands Shift+Click the way Windows Explorer does: the anchor is
 * the last item clicked without Shift, and Shift extends the selection from the
 * anchor to the clicked item *within the supplied visible order*. Because the
 * order is passed in per call, range selection keeps working after filtering,
 * sorting or paging — and the ids themselves stay authoritative, so bulk actions
 * never depend on what happens to be rendered.
 */
export function useSelection(initial: string[] = []) {
  const [ids, setIds] = useState<string[]>(() => [...new Set(initial)]);
  const anchor = useRef<string | null>(null);
  const set = useMemo(() => new Set(ids), [ids]);

  const has = useCallback((id: string) => set.has(id), [set]);

  const toggle = useCallback((id: string, ordered: string[] = [], event?: ToggleEvent) => {
    if (event?.shiftKey && anchor.current) {
      const range = rangeIds(ordered, anchor.current, id);
      if (range.length > 0) {
        setIds((current) => [...new Set([...current, ...range])]);
        return;
      }
    }
    if (!event?.shiftKey) anchor.current = id;
    setIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  }, []);

  const select = useCallback((id: string) => {
    setIds((current) => (current.includes(id) ? current : [...current, id]));
  }, []);

  const deselect = useCallback((id: string) => {
    setIds((current) => current.filter((value) => value !== id));
  }, []);

  const selectAll = useCallback((ordered: string[]) => {
    setIds((current) => [...new Set([...current, ...ordered])]);
  }, []);

  const setSelection = useCallback((next: string[]) => {
    setIds([...new Set(next)]);
  }, []);

  const clear = useCallback(() => {
    anchor.current = null;
    setIds([]);
  }, []);

  return { ids, set, count: ids.length, has, toggle, select, deselect, selectAll, setSelection, clear };
}
