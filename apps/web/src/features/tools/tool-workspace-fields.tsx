import { Field, Select, TextInput } from "@muejam/ui";
import type { ToolFieldSpec } from "./tools-api";

export interface ToolWorkspaceFieldsProps {
  readonly fields: readonly ToolFieldSpec[];
  readonly values: Readonly<Record<string, string>>;
  readonly isAr: boolean;
  readonly onChange: (name: string, value: string) => void;
}

function ToolFieldRow({
  field,
  value,
  isAr,
  onChange,
}: {
  readonly field: ToolFieldSpec;
  readonly value: string;
  readonly isAr: boolean;
  readonly onChange: (name: string, value: string) => void;
}) {
  const id = `tool-field-${field.name}`;
  const label = isAr ? field.labelAr : field.labelEn;
  const placeholder = isAr ? field.placeholderAr : field.placeholderEn;

  if (field.kind === "textarea") {
    return (
      <Field label={label} htmlFor={id}>
        <textarea
          id={id}
          name={field.name}
          className="mj-input"
          rows={4}
          required={field.required}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(field.name, event.target.value)}
        />
      </Field>
    );
  }
  if (field.kind === "select") {
    return (
      <Field label={label} htmlFor={id}>
        <Select
          id={id}
          name={field.name}
          value={value}
          onChange={(event) => onChange(field.name, event.target.value)}
        >
          {(field.options ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {isAr ? opt.labelAr : opt.labelEn}
            </option>
          ))}
        </Select>
      </Field>
    );
  }
  return (
    <Field label={label} htmlFor={id}>
      <TextInput
        id={id}
        name={field.name}
        type={field.kind === "number" ? "number" : "text"}
        required={field.required}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(field.name, event.target.value)}
      />
    </Field>
  );
}

export function ToolWorkspaceFields({ fields, values, isAr, onChange }: ToolWorkspaceFieldsProps) {
  return (
    <>
      {fields.map((field) => (
        <ToolFieldRow
          key={field.name}
          field={field}
          value={values[field.name] ?? field.defaultValue}
          isAr={isAr}
          onChange={onChange}
        />
      ))}
    </>
  );
}

export default ToolWorkspaceFields;
