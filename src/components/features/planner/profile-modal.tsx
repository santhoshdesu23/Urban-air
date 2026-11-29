'use client';

import React, { useRef, useState } from 'react';
import { X, Sliders, Check, User, Home, DollarSign } from 'lucide-react';
import { usePlanner } from '@/lib/context/app-context';
import { UserPlannerProfile } from '@/types/planner';
import { useAccessibleDialog } from '@/hooks/use-accessible-dialog';
import { ClientPortal } from '@/components/ui/client-portal';
import { parseNumericDraft } from '@/lib/validation/numeric-draft';
import {
  BUDGET_TIER_OPTIONS,
  COMMUTE_MINUTES_DRAFT_OPTIONS,
  EXERCISE_OPTIONS,
  LIFESTYLE_OPTIONS,
  TRANSPORT_OPTIONS,
  parseExercisePreference,
  parseLifestyleType,
  parseTransportMode,
} from '@/components/features/planner/profile-constants';

const HOUSEHOLD_MEMBER_CHECKS: ReadonlyArray<{
  key: 'hasChildren' | 'hasSeniors' | 'hasSensitiveMembers';
  label: string;
}> = [
  { key: 'hasChildren', label: 'Children at Home' },
  { key: 'hasSeniors', label: 'Older Adults (65+)' },
  { key: 'hasSensitiveMembers', label: 'Pollution Sensitive (Allergies)' },
];

const HOME_FACILITY_CHECKS: ReadonlyArray<{
  key: 'hasAirPurifier' | 'hasKitchenExhaust';
  label: string;
}> = [
  { key: 'hasAirPurifier', label: 'Air Purifier Available' },
  { key: 'hasKitchenExhaust', label: 'Kitchen Exhaust Fan Available' },
];

function HouseholdFacilitiesFieldset({
  formData,
  setFormData,
}: Readonly<{
  formData: UserPlannerProfile;
  setFormData: React.Dispatch<React.SetStateAction<UserPlannerProfile>>;
}>) {
  return (
    <fieldset className="rounded-2xl border border-slate-200/80 p-4 bg-slate-50/50">
      <legend className="px-1 text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
        <Home className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" /> Household &amp;
        Facilities
      </legend>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {HOUSEHOLD_MEMBER_CHECKS.map((item) => (
          <label
            key={item.key}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-800 cursor-pointer hover:bg-slate-50"
          >
            <input
              type="checkbox"
              checked={formData[item.key]}
              onChange={(e) => {
                const checked = e.target.checked;
                setFormData((prev) => ({ ...prev, [item.key]: checked }));
              }}
              className="h-4 w-4 rounded border-slate-500 text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            />
            <span>{item.label}</span>
          </label>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {HOME_FACILITY_CHECKS.map((item) => (
          <label
            key={item.key}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-800 cursor-pointer hover:bg-slate-50"
          >
            <input
              type="checkbox"
              checked={formData[item.key]}
              onChange={(e) => {
                const checked = e.target.checked;
                setFormData((prev) => ({ ...prev, [item.key]: checked }));
              }}
              className="h-4 w-4 rounded border-slate-500 text-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            />
            <span>{item.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function BudgetTierFieldset({
  budgetTier,
  onSelectTier,
}: Readonly<{
  budgetTier: UserPlannerProfile['budgetTier'];
  onSelectTier: (tierId: (typeof BUDGET_TIER_OPTIONS)[number]['id']) => void;
}>) {
  return (
    <fieldset className="rounded-2xl border border-slate-200/80 p-4 bg-slate-50/50">
      <legend className="px-1 text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
        <DollarSign className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" /> Solution Budget
        Preference
      </legend>

      <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {BUDGET_TIER_OPTIONS.map((tier) => (
          <button
            key={tier.id}
            type="button"
            onClick={() => onSelectTier(tier.id)}
            aria-pressed={budgetTier === tier.id}
            className={`flex flex-col rounded-xl border p-2.5 text-center text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1 ${
              budgetTier === tier.id
                ? 'border-emerald-700 bg-emerald-50 text-emerald-950 font-bold ring-1 ring-emerald-700'
                : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <span>{tier.label}</span>
            <span className="text-[11px] text-slate-600 font-normal">{tier.sub}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function ProfileModalDialog({ onClose }: Readonly<{ onClose: () => void }>) {
  const { profile, updateProfile } = usePlanner();
  const [formData, setFormData] = useState<UserPlannerProfile>({ ...profile });
  const [commuteMinutesDraft, setCommuteMinutesDraft] = useState(() =>
    String(profile.typicalCommuteMinutes)
  );
  const [commuteError, setCommuteError] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const firstFieldRef = useRef<HTMLSelectElement>(null);
  const commuteInputRef = useRef<HTMLInputElement>(null);
  useAccessibleDialog({ dialogRef, initialFocusRef: firstFieldRef, onClose });

  const handleSave = (e: React.SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const validation = parseNumericDraft(commuteMinutesDraft, COMMUTE_MINUTES_DRAFT_OPTIONS);
    if (!validation.valid) {
      setCommuteError(validation.error);
      commuteInputRef.current?.focus();
      return;
    }

    updateProfile({
      ...formData,
      typicalCommuteMinutes: validation.value,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div
        ref={dialogRef}
        className="relative max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl bg-white p-6 shadow-2xl sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          className="absolute right-3 top-3 inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
          aria-label="Close Profile Editor"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2 pr-12">
          <div className="rounded-xl bg-emerald-100 p-2 text-emerald-800">
            <Sliders className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 id="profile-modal-title" className="text-lg font-bold text-slate-900">
              Personalize Your Routine Planner
            </h2>
            <p className="text-xs text-slate-600">
              Tailor schedules to your real commute, household members, and home facilities.
            </p>
          </div>
        </div>

        <form onSubmit={handleSave} noValidate className="mt-6 space-y-6">
          {/* Section 1: Lifestyle & Transport */}
          <fieldset className="rounded-2xl border border-slate-200/80 p-4 bg-slate-50/50">
            <legend className="px-1 text-xs font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
              <User className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" /> Lifestyle &amp;
              Daily Commute
            </legend>

            <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="profile-lifestyle"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Lifestyle
                </label>
                <select
                  ref={firstFieldRef}
                  id="profile-lifestyle"
                  value={formData.lifestyle}
                  onChange={(e) => {
                    const nextLifestyle = parseLifestyleType(e.target.value);
                    if (nextLifestyle) {
                      setFormData((prev) => ({ ...prev, lifestyle: nextLifestyle }));
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
                >
                  {LIFESTYLE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="profile-transport"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Primary Transport
                </label>
                <select
                  id="profile-transport"
                  value={formData.transport}
                  onChange={(e) => {
                    const nextTransport = parseTransportMode(e.target.value);
                    if (nextTransport) {
                      setFormData((prev) => ({ ...prev, transport: nextTransport }));
                    }
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
                >
                  {TRANSPORT_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Routine hours */}
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div>
                <label
                  htmlFor="profile-wakeup"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Wake-Up
                </label>
                <input
                  id="profile-wakeup"
                  type="time"
                  value={formData.wakeUpTime}
                  onChange={(e) => setFormData((prev) => ({ ...prev, wakeUpTime: e.target.value }))}
                  className="mt-1 min-h-[44px] sm:min-h-[38px] w-full rounded-xl border border-slate-500 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
                />
              </div>
              <div>
                <label
                  htmlFor="profile-work-start"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Work/Study Start
                </label>
                <input
                  id="profile-work-start"
                  type="time"
                  value={formData.workHoursStart}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, workHoursStart: e.target.value }))
                  }
                  className="mt-1 min-h-[44px] sm:min-h-[38px] w-full rounded-xl border border-slate-500 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
                />
              </div>
              <div>
                <label
                  htmlFor="profile-work-end"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Return Time
                </label>
                <input
                  id="profile-work-end"
                  type="time"
                  value={formData.workHoursEnd}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, workHoursEnd: e.target.value }))
                  }
                  className="mt-1 min-h-[44px] sm:min-h-[38px] w-full rounded-xl border border-slate-500 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
                />
              </div>
              <div>
                <label
                  htmlFor="profile-commute-mins"
                  className="block text-xs font-semibold text-slate-800"
                >
                  Commute (mins)
                </label>
                <input
                  ref={commuteInputRef}
                  id="profile-commute-mins"
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={180}
                  value={commuteMinutesDraft}
                  aria-invalid={Boolean(commuteError)}
                  aria-describedby={commuteError ? 'profile-commute-error' : undefined}
                  onChange={(e) => {
                    const nextDraft = e.target.value;
                    setCommuteMinutesDraft(nextDraft);
                    if (
                      commuteError &&
                      parseNumericDraft(nextDraft, COMMUTE_MINUTES_DRAFT_OPTIONS).valid
                    ) {
                      setCommuteError(null);
                    }
                  }}
                  onBlur={() => {
                    const validation = parseNumericDraft(
                      commuteMinutesDraft,
                      COMMUTE_MINUTES_DRAFT_OPTIONS
                    );
                    if (validation.valid) {
                      setCommuteError(null);
                      setCommuteMinutesDraft(String(validation.value));
                      setFormData((prev) => ({
                        ...prev,
                        typicalCommuteMinutes: validation.value,
                      }));
                    } else {
                      setCommuteError(validation.error);
                    }
                  }}
                  className="mt-1 min-h-[44px] sm:min-h-[38px] w-full rounded-xl border border-slate-500 bg-white px-2.5 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
                />
                {commuteError ? (
                  <p
                    id="profile-commute-error"
                    role="alert"
                    className="mt-1 text-xs font-medium text-rose-700"
                  >
                    {commuteError}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="mt-3">
              <label
                htmlFor="profile-exercise"
                className="block text-xs font-semibold text-slate-800"
              >
                Exercise Preference
              </label>
              <select
                id="profile-exercise"
                value={formData.exercisePreference}
                onChange={(e) => {
                  const nextExercise = parseExercisePreference(e.target.value);
                  if (nextExercise) {
                    setFormData((prev) => ({ ...prev, exercisePreference: nextExercise }));
                  }
                }}
                className="mt-1 w-full rounded-xl border border-slate-500 bg-white px-3 py-2 text-xs text-slate-900 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:ring-offset-1"
              >
                {EXERCISE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          </fieldset>

          <HouseholdFacilitiesFieldset formData={formData} setFormData={setFormData} />

          <BudgetTierFieldset
            budgetTier={formData.budgetTier}
            onSelectTier={(tierId) => setFormData((prev) => ({ ...prev, budgetTier: tierId }))}
          />

          {/* Form Actions */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-500 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2"
            >
              <Check className="h-4 w-4" aria-hidden="true" /> Save &amp; Update Routine
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ProfileModal({ onClose }: Readonly<{ onClose: () => void }>) {
  return (
    <ClientPortal>
      <ProfileModalDialog onClose={onClose} />
    </ClientPortal>
  );
}
