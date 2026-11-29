export interface NumericDraftOptions {
  min: number;
  max: number;
  integer?: boolean;
  unitLabel: string;
  valueLabel?: string;
}

/**
 * Validates and parses a user-entered numeric draft string within `[min, max]`.
 */
export function parseNumericDraft(
  rawValue: string,
  options: Readonly<NumericDraftOptions>
): { valid: boolean; value: number; error: string | null } {
  const trimmed = rawValue.trim();
  const valueLabel = options.valueLabel ?? 'value';
  const rangeText = `between ${options.min} and ${options.max} ${options.unitLabel}`;
  if (!trimmed) {
    return { valid: false, value: options.min, error: `Enter a ${valueLabel} ${rangeText}.` };
  }

  const pattern = options.integer ? /^\d+$/ : /^\d+(?:\.\d+)?$/;
  if (!pattern.test(trimmed)) {
    const noun = options.integer ? 'whole numbers' : 'numbers';
    return { valid: false, value: options.min, error: `Use ${noun} ${rangeText}.` };
  }

  const parsed = options.integer ? Number.parseInt(trimmed, 10) : Number.parseFloat(trimmed);
  if (!Number.isFinite(parsed) || parsed < options.min || parsed > options.max) {
    return { valid: false, value: options.min, error: `Value must be ${rangeText}.` };
  }

  return { valid: true, value: parsed, error: null };
}
