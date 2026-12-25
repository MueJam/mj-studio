export type ClassValue = string | false | null | undefined | readonly ClassValue[];

function appendClass(value: ClassValue, classes: string[]): void {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.length > 0) classes.push(trimmed);
    return;
  }
  if (Array.isArray(value)) {
    for (const nested of value) appendClass(nested, classes);
  }
}

export function cx(...values: ClassValue[]): string {
  const classes: string[] = [];
  for (const value of values) appendClass(value, classes);
  return classes.join(" ");
}
