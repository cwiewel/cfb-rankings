import { useId } from 'react';

export interface SegmentOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** Explains a disabled option on hover. */
  title?: string;
}

interface Props {
  label: string;
  options: SegmentOption[];
  value: string;
  onChange: (value: string) => void;
}

/** A row of mutually exclusive buttons, built on native radio inputs for keyboard and screen-reader support. */
export function SegmentedControl({ label, options, value, onChange }: Props) {
  const id = useId();
  return (
    <div className="control segmented">
      <span className="control-label" id={`${id}-label`}>
        {label}
      </span>
      <div className="segmented-options" role="radiogroup" aria-labelledby={`${id}-label`}>
        {options.map((o) => (
          <label key={o.value} title={o.title}>
            <input
              type="radio"
              name={id}
              value={o.value}
              checked={o.value === value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </div>
  );
}
