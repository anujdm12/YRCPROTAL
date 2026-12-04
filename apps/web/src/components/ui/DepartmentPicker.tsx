import React, { useEffect, useId, useRef, useState } from 'react';
import { inputCls } from './GlassUI';

export interface DepartmentOption {
  id: string;
  name: string;
  code?: string;
}

export function DepartmentPicker({
  options,
  value,
  onChange,
  placeholder = 'Type to search departments',
  required = true,
  disabled = false,
  className = '',
  ariaLabel = 'Department',
}: {
  options: DepartmentOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.id === value);
  const selectedLabel = selected ? `${selected.name}${selected.code ? ` (${selected.code})` : ''}` : '';
  const [query, setQuery] = useState(selectedLabel);
  const lastSync = useRef({ value, label: selectedLabel });

  useEffect(() => {
    const valueChanged = lastSync.current.value !== value;
    const optionsJustLoaded = lastSync.current.value === value && !lastSync.current.label && Boolean(selectedLabel);
    if (valueChanged || optionsJustLoaded) setQuery(selectedLabel);
    lastSync.current = { value, label: selectedLabel };
  }, [value, selectedLabel]);

  useEffect(() => {
    inputRef.current?.setCustomValidity(query && !selected ? 'Choose a department from the suggestions.' : '');
  }, [query, selected]);

  const handleChange = (nextValue: string) => {
    setQuery(nextValue);
    const normalized = nextValue.trim().toLocaleLowerCase();
    const match = options.find((option) => {
      const fullLabel = `${option.name}${option.code ? ` (${option.code})` : ''}`.toLocaleLowerCase();
      return normalized === option.name.toLocaleLowerCase() || normalized === fullLabel || Boolean(option.code && normalized === option.code.toLocaleLowerCase());
    });
    lastSync.current = { value: match?.id ?? '', label: match ? `${match.name}${match.code ? ` (${match.code})` : ''}` : '' };
    onChange(match?.id ?? '');
  };

  return (
    <>
      <input
        ref={inputRef}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={false}
        aria-controls={listId}
        list={listId}
        autoComplete="off"
        required={required}
        disabled={disabled}
        value={query}
        onChange={(event) => handleChange(event.target.value)}
        placeholder={placeholder}
        className={`${inputCls} ${className}`}
      />
      <datalist id={listId}>
        {options.map((option) => <option key={option.id} value={`${option.name}${option.code ? ` (${option.code})` : ''}`} />)}
      </datalist>
    </>
  );
}
