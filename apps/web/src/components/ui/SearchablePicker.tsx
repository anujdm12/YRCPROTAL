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
  const pickerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeOptionRef = useRef<HTMLButtonElement>(null);
  const selected = options.find((option) => option.id === value && !option.disabled);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return options;
    return options.filter((option) => `${option.label} ${option.detail ?? ''} ${option.keywords ?? ''}`.toLocaleLowerCase().includes(needle));
  }, [options, query]);
  const activeOption = open && activeIndex >= 0 ? filtered[activeIndex] : undefined;
  const optionDomId = (optionId: string) => `${listId}-option-${encodeURIComponent(optionId)}`;

  useEffect(() => {
    inputRef.current?.setCustomValidity(value && selected ? '' : required ? 'Choose an available option from the list.' : '');
  }, [required, selected, value]);

  useEffect(() => {
    if (activeOption) activeOptionRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeOption]);

  const selectOption = (option: SearchableOption) => {
    if (option.disabled) return;
    onChange(option.id);
    setQuery('');
    setOpen(false);
    setActiveIndex(-1);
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
      setActiveIndex(-1);
    }
  };

  return (
    <div
      ref={pickerRef}
      className="relative"
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setOpen(false);
        setActiveIndex(-1);
      }}
    >
      <Search className="pointer-events-none absolute left-3.5 top-3.5 z-10 h-4 w-4 text-zinc-500" aria-hidden="true" />
      <input
        ref={inputRef}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeOption ? optionDomId(activeOption.id) : undefined}
        aria-required={required}
        autoComplete="off"
        required={required && !selected}
        disabled={disabled}
        value={open ? query : selected?.label ?? ''}
        onFocus={(event) => {
          if (!open) {
            setQuery('');
            setActiveIndex(-1);
            event.currentTarget.select();
          }
        }}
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
          if (open) {
            setOpen(false);
            setActiveIndex(-1);
          } else {
            setQuery('');
            setActiveIndex(-1);
            setOpen(true);
          }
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
            <li id={optionDomId(option.id)} key={option.id} role="option" aria-selected={option.id === value} aria-disabled={option.disabled}>
              <button
                type="button"
                ref={index === activeIndex ? activeOptionRef : undefined}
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
