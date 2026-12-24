export interface NumFieldProps {
  readonly label: string;
  readonly testId: string;
  readonly value: number;
  readonly step: number;
  readonly min: number;
  readonly max: number;
  readonly disabled: boolean;
  readonly onChange: (value: number) => void;
}

export function NumField(p: NumFieldProps) {
  return (
    <label className="studio-insp-field">
      <span>{p.label}</span>
      <input
        type="number"
        step={p.step}
        min={p.min}
        max={p.max}
        disabled={p.disabled}
        value={p.value}
        data-testid={p.testId}
        onChange={(e) => p.onChange(Number(e.target.value))}
      />
    </label>
  );
}
