import type {
  AirQualityData,
  AQICategoryEuropean,
  AQICategoryUSEPA,
  AQIStandard,
  DominantPollutant,
} from '@/types/air-quality';

/**
 * Type guard verifying a value is a finite, non-negative number.
 */
export function isValidNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

/**
 * Resolves the AQI value, category label, and availability flag for the selected standard.
 */
export function getStandardBreakdownEntry(
  current: AirQualityData['current'],
  standard: AQIStandard
): { aqi: number | null; category: string; isAvailable: boolean } {
  if (standard === 'US_EPA') {
    return {
      aqi: current.standardBreakdown.usEpa.aqi,
      category: current.standardBreakdown.usEpa.category,
      isAvailable: Boolean(current.standardBreakdown.usEpa.isAvailable),
    };
  }
  if (standard === 'EUROPEAN') {
    return {
      aqi: current.standardBreakdown.european.aqi,
      category: current.standardBreakdown.european.category,
      isAvailable: Boolean(current.standardBreakdown.european.isAvailable),
    };
  }
  const cpcbAqi = current.standardBreakdown.cpcb.aqi;
  return {
    aqi: cpcbAqi,
    category: current.standardBreakdown.cpcb.category,
    isAvailable: Boolean(current.standardBreakdown.cpcb.isSufficientData && cpcbAqi !== null),
  };
}

export function getUSEPACategory(aqi: number | null | undefined): AQICategoryUSEPA | 'Unavailable' {
  if (!isValidNonNegativeNumber(aqi)) {
    return 'Unavailable';
  }
  if (aqi <= 50) return 'Good';
  if (aqi <= 100) return 'Moderate';
  if (aqi <= 150) return 'Unhealthy for Sensitive Groups';
  if (aqi <= 200) return 'Unhealthy';
  if (aqi <= 300) return 'Very Unhealthy';
  return 'Hazardous';
}

export function getEuropeanCategory(
  index: number | null | undefined
): AQICategoryEuropean | 'Unavailable' {
  if (
    index === null ||
    index === undefined ||
    Number.isNaN(index) ||
    !Number.isFinite(index) ||
    index <= 0
  ) {
    return 'Unavailable';
  }
  if (index <= 1) return 'Good';
  if (index === 2) return 'Fair';
  if (index === 3) return 'Moderate';
  if (index === 4) return 'Poor';
  if (index === 5) return 'Very Poor';
  return 'Extremely Poor';
}

export interface StandardMeta {
  standard: AQIStandard;
  fullName: string;
  governingBody: string;
  scaleDescription: string;
  maxHealthyThreshold: number;
}

export const STANDARDS_INFO: Record<AQIStandard, StandardMeta> = {
  CPCB: {
    standard: 'CPCB',
    fullName: 'Indian National Air Quality Index (NAQI)',
    governingBody: 'Central Pollution Control Board (MoEFCC, India)',
    scaleDescription: '0 - 500 scale divided into 6 distinct health bands',
    maxHealthyThreshold: 100, // Satisfactory or better
  },
  US_EPA: {
    standard: 'US_EPA',
    fullName: 'United States Environmental Protection Agency AQI',
    governingBody: 'US EPA',
    scaleDescription: '0 - 500 normalized index across 6 categories',
    maxHealthyThreshold: 50, // Good
  },
  EUROPEAN: {
    standard: 'EUROPEAN',
    fullName: 'European Air Quality Index (EAQI)',
    governingBody: 'European Environment Agency (EEA)',
    scaleDescription: '1 to 6 banded index based on hourly pollutant thresholds',
    maxHealthyThreshold: 2, // Fair or Good
  },
};

export interface AQIColorStyle {
  hex: string;
  bgClass: string;
  textClass: string;
  badgeClass: string;
  badgeVariant: 'good' | 'satisfactory' | 'moderate' | 'poor' | 'veryPoor' | 'severe';
}

/**
 * Returns WCAG 2.2 AA contrast-safe styles alongside semantic hex accents for charts.
 * Always use `textClass` / `badgeClass` for readable text instead of bright accent hex colors.
 */
export function getAQIColor(category: string | null | undefined): AQIColorStyle {
  if (!category) {
    return {
      hex: '#64748b',
      bgClass: 'bg-slate-100 text-slate-800 border-slate-300',
      textClass: 'text-slate-700',
      badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
      badgeVariant: 'moderate',
    };
  }

  const normalized = category.toLowerCase();

  if (
    normalized.includes('unavailable') ||
    normalized.includes('insufficient') ||
    normalized.includes('unknown') ||
    normalized.includes('n/a')
  ) {
    return {
      hex: '#64748b',
      bgClass: 'bg-slate-100 text-slate-800 border-slate-300',
      textClass: 'text-slate-700',
      badgeClass: 'bg-slate-100 text-slate-800 border-slate-300',
      badgeVariant: 'moderate',
    };
  }

  if (normalized.includes('good')) {
    return {
      hex: '#047857', // emerald-700 (5.48:1 on white)
      bgClass: 'bg-emerald-50 text-emerald-900 border-emerald-300',
      textClass: 'text-emerald-800',
      badgeClass: 'bg-emerald-50 text-emerald-900 border-emerald-300',
      badgeVariant: 'good',
    };
  }
  if (normalized.includes('satisfactory') || normalized.includes('fair')) {
    return {
      hex: '#3f6212', // lime-800 (6.89:1 on white)
      bgClass: 'bg-lime-50 text-lime-900 border-lime-300',
      textClass: 'text-lime-800',
      badgeClass: 'bg-lime-50 text-lime-900 border-lime-300',
      badgeVariant: 'satisfactory',
    };
  }
  if (normalized.includes('moderate') || normalized.includes('sensitive')) {
    return {
      hex: '#b45309', // amber-700 (5.02:1 on white)
      bgClass: 'bg-amber-50 text-amber-900 border-amber-300',
      textClass: 'text-amber-800',
      badgeClass: 'bg-amber-50 text-amber-900 border-amber-300',
      badgeVariant: 'moderate',
    };
  }
  if (normalized.includes('very poor') || normalized.includes('very unhealthy')) {
    return {
      hex: '#b91c1c', // red-700 (6.47:1 on white)
      bgClass: 'bg-rose-50 text-rose-900 border-rose-300',
      textClass: 'text-rose-800',
      badgeClass: 'bg-rose-50 text-rose-900 border-rose-300',
      badgeVariant: 'veryPoor',
    };
  }
  if (normalized === 'poor' || normalized.includes('unhealthy')) {
    return {
      hex: '#c2410c', // orange-700 (5.18:1 on white)
      bgClass: 'bg-orange-50 text-orange-900 border-orange-300',
      textClass: 'text-orange-800',
      badgeClass: 'bg-orange-50 text-orange-900 border-orange-300',
      badgeVariant: 'poor',
    };
  }
  // Severe / Hazardous / Extremely Poor
  return {
    hex: '#6b21a8', // purple-800 (8.36:1 on white)
    bgClass: 'bg-purple-50 text-purple-950 border-purple-300',
    textClass: 'text-purple-900',
    badgeClass: 'bg-purple-50 text-purple-950 border-purple-300',
    badgeVariant: 'severe',
  };
}

/**
 * Returns standard-aligned health implications when viewing US EPA or European EAQI,
 * avoiding silently showing CPCB messages under non-CPCB index values.
 */
export function getStandardHealthImplication(
  standard: AQIStandard,
  category: string,
  cpcbHealthImplication: string
): string {
  if (standard === 'CPCB') {
    return cpcbHealthImplication;
  }

  const normalized = category.toLowerCase();
  if (normalized.includes('unavailable') || normalized.includes('insufficient')) {
    return `${STANDARDS_INFO[standard].fullName} data is currently unavailable for this coordinate.`;
  }
  if (normalized.includes('good') || normalized.includes('fair')) {
    return 'Minimal health impact under normal ambient exposure. Suitable for outdoor activities.';
  }
  if (normalized.includes('moderate') || normalized.includes('sensitive')) {
    return 'Active children, older adults, and people with respiratory disease should reduce prolonged outdoor exertion.';
  }
  if (normalized.includes('very poor') || normalized.includes('very unhealthy')) {
    return 'High likelihood of respiratory irritation across the general population; minimize outdoor exposure.';
  }
  if (normalized === 'poor' || normalized.includes('unhealthy')) {
    return 'Everyone may begin to experience respiratory discomfort; sensitive groups should avoid prolonged outdoor exertion.';
  }
  return 'Emergency-level pollutant concentrations; remain indoors with filtration active.';
}

/**
 * Returns standard-aligned behavioral advisory when switching across CPCB, US EPA, and European EAQI.
 */
export function getStandardAdvisory(
  standard: AQIStandard,
  category: string,
  dominant: DominantPollutant | null,
  cpcbAdvisory: string
): string {
  if (standard === 'CPCB') {
    return cpcbAdvisory;
  }

  const pollutantLabel = dominant ?? 'particulate pollutants';
  const normalized = category.toLowerCase();
  if (normalized.includes('unavailable') || normalized.includes('insufficient')) {
    return `Index data under the ${STANDARDS_INFO[standard].fullName} is unavailable. Inspect the individual pollutant breakdown below.`;
  }
  if (normalized.includes('good') || normalized.includes('fair')) {
    return 'Air quality is favorable. Proceed normally with outdoor exercise and cross-ventilation.';
  }
  if (normalized.includes('moderate') || normalized.includes('sensitive')) {
    return `Moderate ${pollutantLabel} burden. Sensitive groups should prefer lower-exposure routes away from dense traffic.`;
  }
  if (normalized === 'poor' || normalized.includes('unhealthy')) {
    return `Elevated ${pollutantLabel} concentrations. Move vigorous exercise indoors and use enclosed mass transit where possible.`;
  }
  return `High pollutant concentration (${pollutantLabel}). Seal windows, operate HEPA filtration indoors, and wear a fitted N95/FFP2 respirator outdoors.`;
}
