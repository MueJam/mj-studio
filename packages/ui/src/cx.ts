export type ClassValue =
  | string
  | number
  | null
  | undefined
  | false
  | ClassValue[]
  | Record<string, boolean | null | undefined>;

function addValue(value: ClassValue, target: string[]): void {
  if (!value) return;
  if (typeof value === "string" || typeof value === "number") {
    target.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) addValue(item, target);
    return;
  }
  for (const [key, active] of Object.entries(value)) {
    if (active) target.push(key);
  }
}

export function cx(...values: ClassValue[]): string {
  const classes: string[] = [];
  for (const value of values) addValue(value, classes);
  return classes.join(" ");
}
