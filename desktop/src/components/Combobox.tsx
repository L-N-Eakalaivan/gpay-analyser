import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';

/**
 * Input with a real dropdown list.
 *
 * Unlike `<input list>` + `<datalist>` (which renders no popup in some webviews),
 * this always opens on the arrow/focus, filters as you type, supports the
 * keyboard, and keeps whatever the user typed when it is not one of the
 * suggestions — that is how a new custom name gets created.
 */
export function Combobox({
  id,
  value,
  options,
  onChange,
  placeholder,
  ariaLabel,
}: {
  id: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = `${id}-listbox`;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter((option) => option.toLowerCase().includes(needle));
  }, [options, query]);

  const typed = query.trim();
  const offersCustom =
    typed.length > 0 &&
    !options.some((option) => option.toLowerCase() === typed.toLowerCase());

  useEffect(() => {
    if (!open) return;
    const handler = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query, open]);

  const choose = (option: string) => {
    onChange(option);
    setOpen(false);
    setQuery('');
  };

  const show = () => {
    setQuery('');
    setOpen(true);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) show();
      else if (filtered.length) setActive((index) => (index + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (open && filtered.length) {
        setActive((index) => (index - 1 + filtered.length) % filtered.length);
      }
    } else if (event.key === 'Enter') {
      if (open && filtered[active]) {
        event.preventDefault();
        choose(filtered[active]);
      } else if (open && offersCustom) {
        event.preventDefault();
        choose(typed);
      }
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setQuery('');
    } else if (event.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className="combo" ref={rootRef}>
      <input
        id={id}
        className="input combo-input"
        value={value}
        placeholder={placeholder}
        maxLength={40}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        onChange={(event) => {
          onChange(event.target.value);
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={show}
        onKeyDown={onKeyDown}
      />
      <button
        type="button"
        className="combo-toggle"
        tabIndex={-1}
        aria-label="Show suggestions"
        onClick={() => (open ? setOpen(false) : show())}
      >
        <Icon name="chevronDown" size={14} />
      </button>

      {open && (
        <ul className="combo-list" id={listId} role="listbox">
          {offersCustom && (
            <li>
              <button
                type="button"
                className="combo-option combo-custom"
                role="option"
                aria-selected={value.trim() === typed}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(typed)}
              >
                <Icon name="plus" size={12} />
                Use new “{typed}”
              </button>
            </li>
          )}
          {filtered.map((option, index) => (
            <li key={option}>
              <button
                type="button"
                className={`combo-option ${index === active ? 'active' : ''} ${
                  option === value ? 'selected' : ''
                }`}
                role="option"
                aria-selected={option === value}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(option)}
              >
                {option}
                {option === value && <Icon name="check" size={12} />}
              </button>
            </li>
          ))}
          {filtered.length === 0 && !offersCustom && (
            <li className="combo-empty tiny muted">Type a name to create a new value</li>
          )}
        </ul>
      )}
    </div>
  );
}
