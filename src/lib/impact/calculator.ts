import {
  EmissionFactor,
  TransportImpactCalculationInput,
  TransportImpactCalculationResult,
} from '@/types/impact';

/**
 * Transparent emission factors (Version 2024.1).
 * References:
 * - UK DEFRA / BEIS Greenhouse Gas Conversion Factors for Company Reporting (2023-2024)
 * - ARAI (Automotive Research Association of India) urban passenger vehicle emissions
 * - Central Electricity Authority (CEA) India CO2 Baseline Database (Version 19)
 */
const DEFAULT_BASELINE_FACTOR: EmissionFactor = {
  mode: 'Petrol Passenger Car (Average 1.2L - 1.5L Urban Fleet)',
  factorKgCO2ePerKm: 0.17, // ~170 g CO2e / km
  source: 'DEFRA 2023 / ARAI Average Urban Vehicle Fleet Analysis',
  referenceYear: 2024,
  assumptions:
    'Single occupant driving an average gasoline internal combustion car in urban conditions.',
};

const DEFAULT_ALTERNATIVE_FACTOR: EmissionFactor = {
  mode: 'Urban Heavy Rail / Metro (Electric)',
  factorKgCO2ePerKm: 0.018, // ~18 g CO2e / passenger-km
  source: 'Delhi Metro Rail Corporation (DMRC) / Central Electricity Authority Grid Factors',
  referenceYear: 2024,
  assumptions: 'High-density electric urban transit train operating on regional grid power.',
};

export const EMISSION_FACTORS: Record<string, EmissionFactor> = {
  petrol_car: DEFAULT_BASELINE_FACTOR,
  diesel_car: {
    mode: 'Diesel Passenger Car (Average Urban Fleet)',
    factorKgCO2ePerKm: 0.165,
    source: 'DEFRA 2023 Passenger Fleet',
    referenceYear: 2024,
    assumptions: 'Single occupant in a modern turbo-diesel vehicle.',
  },
  two_wheeler: {
    mode: 'Two-Wheeler (100cc - 150cc Scooter / Motorcycle)',
    factorKgCO2ePerKm: 0.045, // ~45 g CO2e / km
    source: 'ARAI Indian Urban Driving Cycle 2023',
    referenceYear: 2024,
    assumptions: 'Single rider on a 4-stroke 100-150cc commuter motorcycle/scooter.',
  },
  metro: DEFAULT_ALTERNATIVE_FACTOR,
  bus: {
    mode: 'Urban Public Bus (CNG / Clean Diesel average occupancy)',
    factorKgCO2ePerKm: 0.035, // ~35 g CO2e / passenger-km
    source: 'Urban Mass Transit Association / DEFRA local bus transit',
    referenceYear: 2024,
    assumptions: 'Average city bus with ~35-45 passengers during peak transit hours.',
  },
  carpool_2p: {
    mode: 'Carpooling (2 occupants in 1 passenger car)',
    factorKgCO2ePerKm: 0.085, // 50% of single car
    source: 'Derived from baseline passenger car divided by 2 occupants',
    referenceYear: 2024,
    assumptions: 'Splits car tailpipe emissions equally between 2 commuting adults.',
  },
  bicycle: {
    mode: 'Bicycle / Non-Motorized Transit',
    factorKgCO2ePerKm: 0.0,
    source: 'Intergovernmental Panel on Climate Change (IPCC) Guidelines',
    referenceYear: 2024,
    assumptions: 'Human-powered active transit with zero direct fossil emissions.',
  },
  walking: {
    mode: 'Walking',
    factorKgCO2ePerKm: 0.0,
    source: 'IPCC Guidelines',
    referenceYear: 2024,
    assumptions: 'Zero tailpipe emissions.',
  },
  wfh: {
    mode: 'Work / Study from Home (Zero Commute)',
    factorKgCO2ePerKm: 0.0,
    source: 'Zero transit displacement',
    referenceYear: 2024,
    assumptions: 'Eliminates travel distance completely.',
  },
};

/**
 * Calculates emissions avoided with full transparency, defined inputs, and citations.
 */
export function calculateAvoidedEmissions(
  input: TransportImpactCalculationInput
): TransportImpactCalculationResult {
  const { baselineMode, alternativeMode, distanceKm, tripsCount } = input;

  const validDistance = Math.max(0, distanceKm);
  const validTrips = Math.max(1, tripsCount);
  const totalKm = validDistance * validTrips;

  const baselineFactor = EMISSION_FACTORS[baselineMode] ?? DEFAULT_BASELINE_FACTOR;
  const alternativeFactor = EMISSION_FACTORS[alternativeMode] ?? DEFAULT_ALTERNATIVE_FACTOR;

  const baselineEmissions = totalKm * baselineFactor.factorKgCO2ePerKm;
  const alternativeEmissions = totalKm * alternativeFactor.factorKgCO2ePerKm;

  const avoided = Math.max(0, baselineEmissions - alternativeEmissions);

  return {
    baselineEmissionsKg: Number(baselineEmissions.toFixed(2)),
    alternativeEmissionsKg: Number(alternativeEmissions.toFixed(2)),
    avoidedKgCO2e: Number(avoided.toFixed(2)),
    distanceKmTotal: Number(totalKm.toFixed(1)),
    formula: `Avoided Emissions (kg CO2e) = ${totalKm} km × (${baselineFactor.factorKgCO2ePerKm} kg/km [${baselineMode}] - ${alternativeFactor.factorKgCO2ePerKm} kg/km [${alternativeMode}])`,
    sourceCitation: `${baselineFactor.source} & ${alternativeFactor.source} (${baselineFactor.referenceYear})`,
    assumptions: [
      baselineFactor.assumptions,
      alternativeFactor.assumptions,
      'Calculations represent estimated lifecycle operational fuel savings; infrastructure embodied carbon is excluded.',
    ],
  };
}

/**
 * Explains personal exposure impact in cautious, non-medical terms.
 * Explicitly handles null/undefined/missing AQI and hours without fabricating fallback readings.
 */
export function getPersonalExposureExplanation(
  hoursAvoided: number | null | undefined,
  averageAqi: number | null | undefined
): {
  headline: string;
  explanation: string;
  cautiousCaveat: string;
  isAvailable: boolean;
} {
  if (
    averageAqi === null ||
    averageAqi === undefined ||
    Number.isNaN(averageAqi) ||
    averageAqi <= 0 ||
    hoursAvoided === null ||
    hoursAvoided === undefined ||
    Number.isNaN(hoursAvoided) ||
    hoursAvoided <= 0
  ) {
    return {
      headline: 'Personal exposure shield calculation unavailable',
      explanation:
        'Modeled air-quality data or completed routine data are currently unavailable. Estimated exposure timing requires valid ambient AQI data.',
      cautiousCaveat:
        'Personal exposure estimates require valid ambient air quality data and completed routine schedules.',
      isAvailable: false,
    };
  }

  const roundedHours = Number(hoursAvoided.toFixed(1));

  if (averageAqi > 250) {
    return {
      headline: `Estimated ~${roundedHours} hours shielded from severe ambient pollution`,
      explanation: `Rescheduling outdoor cardio and transit away from modeled peak smog hours represents an estimated ~${roundedHours} hours of lower-exposure timing if followed.`,
      cautiousCaveat:
        'This calculation is a modeled schedule duration estimate; it does not constitute clinical medical diagnosis or a directly measured personal pollution dose reduction.',
      isAvailable: true,
    };
  }

  return {
    headline: `Estimated ~${roundedHours} hours of optimized exposure timing`,
    explanation: `Syncing workouts and travel with comparatively lower modeled pollution windows provides an estimated ~${roundedHours} hours of improved exposure timing if followed.`,
    cautiousCaveat:
      'Individual respiratory responses vary based on existing sensitivity, ambient humidity, and mask fit. Not a directly measured dose reduction.',
    isAvailable: true,
  };
}

export interface ImpactLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  baselineMode: TransportImpactCalculationInput['baselineMode'];
  alternativeMode: TransportImpactCalculationInput['alternativeMode'];
  distanceKm: number;
  tripsCount: number;
  avoidedKgCO2e: number;
  exposureHoursAvoided: number;
  locationName: string;
}

export interface DailyImpactSummaryRow {
  date: string;
  day: string;
  co2e: number;
  exposure: number;
  entriesCount: number;
}

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function createImpactLogEntry(
  input: TransportImpactCalculationInput,
  exposureHoursAvoided: number | null,
  locationName: string,
  date: Date = new Date()
): ImpactLogEntry {
  const result = calculateAvoidedEmissions(input);
  const cleanExposure =
    exposureHoursAvoided !== null &&
    !Number.isNaN(exposureHoursAvoided) &&
    Number.isFinite(exposureHoursAvoided) &&
    exposureHoursAvoided > 0
      ? Number(exposureHoursAvoided.toFixed(1))
      : 0;

  return {
    id: `imp-${date.getTime()}`,
    date: getLocalDateKey(date),
    baselineMode: input.baselineMode,
    alternativeMode: input.alternativeMode,
    distanceKm: Math.max(0, input.distanceKm),
    tripsCount: Math.max(1, Math.round(input.tripsCount)),
    avoidedKgCO2e: result.avoidedKgCO2e,
    exposureHoursAvoided: cleanExposure,
    locationName,
  };
}

/**
 * Aggregates real user-logged entries over the trailing 7 local calendar days.
 * Never fabricates mock baseline readings for unlogged days.
 */
export function aggregateWeeklyImpactLog(
  entries: ImpactLogEntry[],
  referenceDate: Date = new Date()
): DailyImpactSummaryRow[] {
  const weekdayFormatter = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
  const dayMap = new Map<string, DailyImpactSummaryRow>();

  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() - offset
    );
    const key = getLocalDateKey(d);
    dayMap.set(key, {
      date: key,
      day: weekdayFormatter.format(d),
      co2e: 0,
      exposure: 0,
      entriesCount: 0,
    });
  }

  for (const entry of entries) {
    const bucket = dayMap.get(entry.date);
    if (!bucket) continue;
    bucket.co2e = Number((bucket.co2e + entry.avoidedKgCO2e).toFixed(2));
    bucket.exposure = Number((bucket.exposure + entry.exposureHoursAvoided).toFixed(1));
    bucket.entriesCount += 1;
  }

  return Array.from(dayMap.values());
}
