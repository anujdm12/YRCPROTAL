import { useMemo } from 'react';
import { departmentKey, UNIVERSITY_DEPARTMENTS } from '../../data/universityDepartments';
import { SearchablePicker } from './SearchablePicker';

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
  includeUniversityDirectory = false,
}: {
  options: DepartmentOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
  includeUniversityDirectory?: boolean;
}) {
  const pickerOptions = useMemo(() => {
    if (!includeUniversityDirectory) {
      return options.map((option) => ({
        id: option.id,
        label: option.name,
        detail: option.code,
        keywords: option.code,
      }));
    }

    const officialOptions = UNIVERSITY_DEPARTMENTS.map((name, index) => {
      const match = options.find((option) => departmentKey(option.name) === departmentKey(name));
      return {
        id: match?.id ?? `unconfigured-${index}`,
        label: name,
        detail: match?.code ?? 'Not configured in YRC',
        keywords: match ? `${match.name} ${match.code ?? ''}` : undefined,
        disabled: !match,
      };
    });
    const additionalOptions = options
      .filter((option) => !UNIVERSITY_DEPARTMENTS.some((name) => departmentKey(option.name) === departmentKey(name)))
      .map((option) => ({ id: option.id, label: option.name, detail: option.code, keywords: option.code }));
    return [...officialOptions, ...additionalOptions];
  }, [includeUniversityDirectory, options]);

  return (
    <div className={disabled ? 'pointer-events-none opacity-50' : ''}>
      <SearchablePicker
        options={pickerOptions}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        required={required}
        disabled={disabled}
        className={className}
        ariaLabel={ariaLabel}
      />
    </div>
  );
}
