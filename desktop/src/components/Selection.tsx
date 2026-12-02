import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from './icons';

/**
 * Checkbox used by every selectable row/card. `indeterminate` renders the
 * tri-state used by the "select all" checkbox in table headers.
 */
export function SelectionCheckbox({
  checked,
  indeterminate = false,
  onChange,
  label = 'Select',
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: (event: React.MouseEvent<HTMLInputElement>) => void;
  label?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);

  return (
    <label
      className="checkbox"
      title={label}
      onClick={(event) => event.stopPropagation()}
    >
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={() => undefined}
        onClick={onChange}
      />
      <span />
    </label>
  );
}

/**
 * Contextual toolbar shown while one or more items are selected. The caller
 * supplies actions; the bar owns the counter, "select all matching" shortcut and
 * the cancel-selection control.
 */
export function SelectionBar({
  count,
  total,
  unit = 'item',
  onSelectAll,
  onClear,
  children,
}: {
  count: number;
  total?: number;
  unit?: string;
  onSelectAll?: () => void;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <div className="selection-bar" role="toolbar" aria-label="Bulk actions">
      <div className="selection-count" aria-live="polite">
        <strong>{count}</strong>
        <span className="tiny">{unit}{count === 1 ? '' : 's'} selected</span>
      </div>
      {onSelectAll && total !== undefined && total > count && (
        <button className="btn ghost small" onClick={onSelectAll}>
          Select all {total}
        </button>
      )}
      <div className="spacer" />
      {children}
      <button
        className="btn ghost icon small"
        onClick={onClear}
        title="Deselect all"
        aria-label="Deselect all"
      >
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
