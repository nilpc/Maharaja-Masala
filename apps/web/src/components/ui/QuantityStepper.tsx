"use client";

export function QuantityStepper({
  value,
  label,
  min = 1,
  max = 999,
  onChange,
}: {
  value: number;
  label: string;
  min?: number;
  max?: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="step">
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        −
      </button>
      <b>{value}</b>
      <button
        type="button"
        aria-label={`Increase ${label}`}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        +
      </button>
    </div>
  );
}
