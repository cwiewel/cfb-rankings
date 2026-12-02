import { useId, type CSSProperties } from 'react';

interface Props {
  label: string;
  /** One label per step; the slider picks a start and end index into this list. */
  steps: string[];
  value: [number, number];
  onChange: (value: [number, number]) => void;
}

/**
 * Two-handle slider over discrete steps, made of two overlapping native range
 * inputs (so each handle keeps native keyboard support). The handles stay at
 * least one step apart, which also keeps them from stacking on top of each other.
 */
export function RangeSlider({ label, steps, value, onChange }: Props) {
  const labelId = useId();
  const max = steps.length - 1;
  const [start, end] = value;
  const disabled = max < 1;
  const pct = (i: number) => (max > 0 ? (i / max) * 100 : 0);
  const fill: CSSProperties = { left: `${pct(start)}%`, right: `${100 - pct(end)}%` };

  return (
    <div className="control range">
      <div className="control-label" id={labelId}>
        {label}
        <span className="range-value">
          {steps[start]} – {steps[end]}
        </span>
      </div>
      <div className="range-slider" role="group" aria-labelledby={labelId}>
        <div className="range-track">
          <div className="range-fill" style={fill} />
        </div>
        <input
          type="range"
          min={0}
          max={max}
          step={1}
          value={start}
          disabled={disabled}
          aria-label="Range start"
          aria-valuetext={steps[start]}
          onChange={(e) => onChange([Math.min(Number(e.target.value), end - 1), end])}
        />
        <input
          type="range"
          min={0}
          max={max}
          step={1}
          value={end}
          disabled={disabled}
          aria-label="Range end"
          aria-valuetext={steps[end]}
          onChange={(e) => onChange([start, Math.max(Number(e.target.value), start + 1)])}
        />
      </div>
    </div>
  );
}
