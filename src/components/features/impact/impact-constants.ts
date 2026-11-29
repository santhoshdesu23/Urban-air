import { TransportImpactCalculationInput } from '@/types/impact';
import { NumericDraftOptions } from '@/lib/validation/numeric-draft';

export type BaselineCommuteMode = TransportImpactCalculationInput['baselineMode'];
export type AlternativeCommuteMode = TransportImpactCalculationInput['alternativeMode'];

export const BASELINE_MODE_OPTIONS: ReadonlyArray<{
  value: BaselineCommuteMode;
  label: string;
}> = [
  { value: 'petrol_car', label: 'Petrol Passenger Car (0.170 kg CO2e/km)' },
  { value: 'diesel_car', label: 'Diesel Passenger Car (0.165 kg CO2e/km)' },
  { value: 'two_wheeler', label: 'Solo Two-Wheeler 125cc (0.045 kg CO2e/km)' },
];

export const ALTERNATIVE_MODE_OPTIONS: ReadonlyArray<{
  value: AlternativeCommuteMode;
  label: string;
}> = [
  { value: 'metro', label: 'Electric Metro Rail (0.018 kg CO2e/pkm)' },
  { value: 'bus', label: 'Public City Bus (0.035 kg CO2e/pkm)' },
  { value: 'carpool_2p', label: '2-Person Carpooling (0.085 kg CO2e/km)' },
  { value: 'bicycle', label: 'Bicycle (0.000 kg CO2e/km)' },
  { value: 'walking', label: 'Walking (0.000 kg CO2e/km)' },
  { value: 'wfh', label: 'Work / Study from Home (0.000 kg CO2e/km)' },
];

export const DISTANCE_DRAFT_OPTIONS: Readonly<NumericDraftOptions> = {
  min: 1,
  max: 150,
  unitLabel: 'km',
};

export const TRIPS_DRAFT_OPTIONS: Readonly<NumericDraftOptions> = {
  min: 1,
  max: 100,
  integer: true,
  unitLabel: 'trips',
};

/**
 * Parses a baseline commute mode value against allowed impact-calculator options.
 */
export function parseBaselineMode(rawValue: string): BaselineCommuteMode | null {
  const matched = BASELINE_MODE_OPTIONS.find((option) => option.value === rawValue);
  return matched ? matched.value : null;
}

/**
 * Parses an alternative commute mode value against allowed impact-calculator options.
 */
export function parseAlternativeMode(rawValue: string): AlternativeCommuteMode | null {
  const matched = ALTERNATIVE_MODE_OPTIONS.find((option) => option.value === rawValue);
  return matched ? matched.value : null;
}
