import { BudgetTier, LifestyleType, TransportMode, UserPlannerProfile } from '@/types/planner';
import { NumericDraftOptions } from '@/lib/validation/numeric-draft';

export type ExercisePreference = UserPlannerProfile['exercisePreference'];

export const LIFESTYLE_OPTIONS: ReadonlyArray<{ value: LifestyleType; label: string }> = [
  { value: 'working_professional', label: 'Working Professional' },
  { value: 'student', label: 'Student / Academic' },
  { value: 'work_from_home', label: 'Work From Home (Remote)' },
  { value: 'homemaker', label: 'Homemaker' },
  { value: 'senior', label: 'Senior Citizen' },
  { value: 'other', label: 'Other / Freelance' },
];

export const TRANSPORT_OPTIONS: ReadonlyArray<{ value: TransportMode; label: string }> = [
  { value: 'public_transit', label: 'Public Transit (Metro / Bus)' },
  { value: 'two_wheeler', label: 'Two-Wheeler (Motorcycle / Scooter)' },
  { value: 'car', label: 'Private Car (Solo)' },
  { value: 'carpool', label: 'Carpool / Shared Cab' },
  { value: 'walking', label: 'Walking' },
  { value: 'bicycle', label: 'Bicycle' },
  { value: 'wfh', label: 'No Daily Commute (Remote)' },
];

export const EXERCISE_OPTIONS: ReadonlyArray<{ value: ExercisePreference; label: string }> = [
  {
    value: 'morning_outdoor',
    label: 'Early Morning Outdoor (Jogging / Walking / Cycling)',
  },
  { value: 'morning_indoor', label: 'Morning Indoor (Yoga / Gym)' },
  { value: 'evening_outdoor', label: 'Evening Outdoor Sports' },
  { value: 'evening_indoor', label: 'Evening Indoor Workout' },
  { value: 'none', label: 'Gentle Walking / Low Physical Exertion' },
];

export const BUDGET_TIER_OPTIONS: ReadonlyArray<{
  id: BudgetTier;
  label: string;
  sub: string;
}> = [
  { id: 'no_cost', label: 'No-Cost', sub: 'Behavioral only' },
  { id: 'low_cost', label: 'Low-Cost', sub: 'Masks & sealing' },
  { id: 'moderate_budget', label: 'Moderate', sub: 'Purifiers & filters' },
];

export const COMMUTE_MINUTES_DRAFT_OPTIONS: Readonly<NumericDraftOptions> = {
  min: 0,
  max: 180,
  integer: true,
  unitLabel: 'minutes',
  valueLabel: 'commute duration',
};

/**
 * Validates and narrows a raw `<select>` value into a supported `LifestyleType`.
 */
export function parseLifestyleType(rawValue: string): LifestyleType | null {
  const matched = LIFESTYLE_OPTIONS.find((option) => option.value === rawValue);
  return matched ? matched.value : null;
}

/**
 * Validates and narrows a raw `<select>` value into a supported `TransportMode`.
 */
export function parseTransportMode(rawValue: string): TransportMode | null {
  const matched = TRANSPORT_OPTIONS.find((option) => option.value === rawValue);
  return matched ? matched.value : null;
}

/**
 * Validates and narrows a raw `<select>` value into a supported exercise preference.
 */
export function parseExercisePreference(rawValue: string): ExercisePreference | null {
  const matched = EXERCISE_OPTIONS.find((option) => option.value === rawValue);
  return matched ? matched.value : null;
}
