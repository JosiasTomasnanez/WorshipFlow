/** Para revisar algo que vino de afuera, pieza por pieza, antes de confiar en que es lo que dice ser. */
export type Check = (value: unknown) => boolean;

export const text =
  (longest: number): Check =>
  (value) =>
    typeof value === "string" && value.length <= longest;

export const number =
  (from: number, to: number): Check =>
  (value) =>
    typeof value === "number" && value >= from && value <= to;

export const whole =
  (from: number, to: number): Check =>
  (value) =>
    Number.isInteger(value) && number(from, to)(value);

export const flag: Check = (value) => typeof value === "boolean";

export const oneOf =
  (...values: readonly unknown[]): Check =>
  (value) =>
    values.includes(value);

export const maybe =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);

export const either =
  (...checks: readonly Check[]): Check =>
  (value) =>
    checks.some((check) => check(value));

export const list =
  (check: Check, most: number, least = 0): Check =>
  (value) =>
    Array.isArray(value) && value.length >= least && value.length <= most && value.every(check);

/** Con el tipo adelante, si un día se le suma algo, no compila hasta decir cómo se lo revisa. */
export const shape =
  <T extends object>(fields: { [Key in keyof Required<T>]: Check }) =>
  (value: unknown): value is T =>
    typeof value === "object" &&
    value !== null &&
    Object.entries<Check>(fields).every(([key, check]) =>
      check((value as Record<string, unknown>)[key]),
    );
