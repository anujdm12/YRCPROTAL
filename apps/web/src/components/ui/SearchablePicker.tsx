import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { inputCls } from './GlassUI';

export interface SearchableOption {
  id: string;
  label: string;
  detail?: string;
  keywords?: string;
  disabled?: boolean;
}

export function SearchablePicker({
  options,
  value,
  onChange,
  placeholder,
  ariaLabel,
  required = true,
  disabled = false,
  className = '',
}: {
  options: SearchableOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  ariaLabel: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const lastValue = useRef(value);
  const selected = options.find((option) => option.id === value && !option.disabled);
  const [query, setQuery] = useState(selected?.label ?? '');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return options;
    return options.filter((option) => `${option.label} ${option.detail ?? ''} ${option.keywords ?? ''}`.toLocaleLowerCase().includes(needle));
  }, [options, query]);

  useEffect(() => {
    if (lastValue.current !== value) {
      if (value || !open) setQuery(selected?.label ?? '');
      lastValue.current = value;
    } else if (value && query !== selected?.label) {
      setQuery(selected?.label ?? '');
    }
  }, [open, query, selected?.label, value]);

  useEffect(() => {
    inputRef.current?.setCustomValidity(value && selected ? '' : required ? 'Choose an available option from the list.' : '');
  }, [required, selected, value]);

  const selectOption = (option: SearchableOption) => {
    if (option.disabled) return;
    onChange(option.id);
    setQuery(option.label);
    setOpen(false);
    inputRef.current?.setCustomValidity('');
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex((current) => Math.min(current + 1, filtered.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => Math.max(current - 1, 0));
    } else if (event.key === 'Enter' && open && filtered[activeIndex]) {
      event.preventDefault();
      selectOption(filtered[activeIndex]);
    } else if (event.key === 'Escape') {
      setOpen(false);
    }
  };

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3.5 top-3.5 z-10 h-4 w-4 text-zinc-500" aria-hidden="true" />
      <input
        ref={inputRef}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-required={required}
        autoComplete="off"
        required={required}
        disabled={disabled}
        value={query}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(event) => {
          setQuery(event.target.value);
      setActiveIndex(-1);
          setOpen(true);
          if (value) onChange('');
        }}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className={`${inputCls} pr-11 pl-10 ${className}`}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label={`Show ${ariaLabel.toLocaleLowerCase()} options`}
        aria-expanded={open}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setOpen((current) => !current);
          inputRef.current?.focus();
        }}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-zinc-400 transition hover:bg-white/[.06] hover:text-white"
      >
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul id={listId} role="listbox" aria-label={`${ariaLabel} suggestions`} className="absolute z-30 mt-2 max-h-64 w-full overflow-auto rounded-xl border border-white/10 bg-[#101015]/95 p-1.5 shadow-2xl shadow-black/50 backdrop-blur-xl">
          {filtered.length === 0 ? (
            <li className="px-3 py-2.5 text-xs text-zinc-500">No matching options</li>
          ) : filtered.map((option, index) => (
            <li key={option.id} role="option" aria-selected={option.id === value} aria-disabled={option.disabled}>
              <button
                type="button"
                disabled={option.disabled}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => selectOption(option)}
                onMouseEnter={() => setActiveIndex(index)}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition ${
                  option.disabled
                    ? 'cursor-not-allowed text-zinc-600'
                    : index === activeIndex || option.id === value
                      ? 'bg-[#C8102E]/20 text-white'
                      : 'text-zinc-300 hover:bg-white/[.06] hover:text-white'
                }`}
              >
                <span className="min-w-0 truncate">{option.label}</span>
                {option.detail && <span className="shrink-0 text-[10px] text-zinc-500">{option.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
