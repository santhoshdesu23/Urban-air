import {
  AirQualityData,
  DailyOutlookPoint,
  DominantPollutant,
  GeocodingResult,
  HourlyForecastPoint,
  PollutantMeasurement,
} from '@/types/air-quality';
import { AirQualityProvider } from './provider';
import {
  calculateOverallCPCB,
  getCPCBCautiousAdvisory,
  getCPCBCategory,
  getCPCBHealthImplication,
} from './cpcb';
import { getAQIColor, getEuropeanCategory, getUSEPACategory } from './standards';

export interface OpenMeteoHourlyResponse {
  time?: (string | null)[];
  pm10?: (number | null)[];
  pm2_5?: (number | null)[];
  carbon_monoxide?: (number | null)[]; // in ug/m3
  nitrogen_dioxide?: (number | null)[];
  sulphur_dioxide?: (number | null)[];
  ozone?: (number | null)[];
  us_aqi?: (number | null)[];
  european_aqi?: (number | null)[];
}

export interface OpenMeteoApiResponse {
  latitude: number;
  longitude: number;
  generationtime_ms: number;
  utc_offset_seconds: number;
  timezone: string;
  hourly: OpenMeteoHourlyResponse;
}

/**
 * Validates and sanitizes numeric concentration and AQI values.
 * Returns null if the value is null, undefined, empty string, NaN, non-finite, or negative.
 * Preserves legitimate 0 values.
 */
export function sanitizeConcentration(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const num = Number(val);
  if (isNaN(num) || !isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Validates the raw Open-Meteo API response structure at runtime.
 * Throws descriptive errors if response is malformed, missing hourly, or has empty times.
 */
export function validateOpenMeteoResponse(raw: unknown): asserts raw is OpenMeteoApiResponse {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Malformed air quality response: expected JSON object.');
  }

  const obj = raw as Record<string, unknown>;

  if (!obj.hourly || typeof obj.hourly !== 'object') {
    throw new Error('Malformed air quality response: missing "hourly" series object.');
  }

  const hourly = obj.hourly as Record<string, unknown>;

  if (!Array.isArray(hourly.time)) {
    throw new Error('Malformed air quality response: missing or invalid "time" array.');
  }

  if (hourly.time.length === 0) {
    throw new Error('Air quality provider returned an empty time series.');
  }
}

export class OpenMeteoAirQualityProvider implements AirQualityProvider {
  name = 'Open-Meteo CAMS Atmospheric Engine';
  isModelProvider = true;
  attribution = 'Copernicus Atmosphere Monitoring Service (CAMS) & Open-Meteo';

  private cache = new Map<string, { data: AirQualityData; expiresAt: number }>();
  private readonly CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes cache

  async searchLocations(query: string): Promise<GeocodingResult[]> {
    const trimmed = query.trim();
    if (!trimmed || trimmed.length < 2) return [];

    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      trimmed
    )}&count=8&language=en&format=json`;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`Geocoding failed with status: ${res.status}`);
      }

      const data = await res.json();
      if (!data.results || !Array.isArray(data.results)) {
        return [];
      }

      return data.results.map(
        (r: {
          id: number;
          name: string;
          latitude: number;
          longitude: number;
          elevation?: number;
          admin1?: string;
          country: string;
          country_code?: string;
        }) => ({
          id: r.id,
          name: r.name,
          latitude: r.latitude,
          longitude: r.longitude,
          elevation: r.elevation,
          admin1: r.admin1,
          country: r.country,
          countryCode: r.country_code,
        })
      );
    } catch (err) {
      console.error('Error fetching geocoding results:', err);
      return [];
    }
  }

  async fetchAirQuality(
    lat: number,
    lon: number,
    locationName: string,
    country?: string
  ): Promise<AirQualityData> {
    const roundedLat = Number(lat.toFixed(3));
    const roundedLon = Number(lon.toFixed(3));
    const cacheKey = `${roundedLat},${roundedLon}`;

    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }

    const url = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${roundedLat}&longitude=${roundedLon}&hourly=pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,sulphur_dioxide,ozone,us_aqi,european_aqi&timezone=auto`;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7000);

    let raw: unknown;
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`Open-Meteo responded with status ${res.status}`);
      }
      raw = await res.json();
    } catch (err) {
      clearTimeout(timeoutId);
      console.error('Failed to fetch from Open-Meteo:', err);
      if (cached) {
        return cached.data;
      }
      throw new Error('Unable to retrieve air quality data. Please check your network connection.');
    }

    validateOpenMeteoResponse(raw);

    const normalized = this.normalizeResponse(raw, locationName, country);
    this.cache.set(cacheKey, {
      data: normalized,
      expiresAt: Date.now() + this.CACHE_TTL_MS,
    });

    return normalized;
  }

  public normalizeResponse(
    raw: OpenMeteoApiResponse,
    locationName: string,
    country?: string
  ): AirQualityData {
    validateOpenMeteoResponse(raw);
    const hourly = raw.hourly;
    const nowIso = new Date().toISOString();
    const nowEpoch = Date.now();

    const timeList = hourly.time || [];
    let currentIndex = 0;
    let minDiff = Infinity;

    // Find the closest valid hour index
    for (let i = 0; i < timeList.length; i++) {
      const timeStr = timeList[i];
      if (!timeStr) continue;
      const t = new Date(timeStr).getTime();
      if (isNaN(t)) continue;
      const diff = Math.abs(t - nowEpoch);
      if (diff < minDiff) {
        minDiff = diff;
        currentIndex = i;
      }
    }

    // Convert CO from ug/m3 to mg/m3 (1 mg/m3 = 1000 ug/m3) safely without defaults
    const rawCoUg = sanitizeConcentration(hourly.carbon_monoxide?.[currentIndex]);
    const coMg = rawCoUg !== null ? Number((rawCoUg / 1000).toFixed(2)) : null;

    // Extract genuine observed pollutant readings (never fabricated defaults)
    const currentPollutants: Record<DominantPollutant, number | null> = {
      'PM2.5': sanitizeConcentration(hourly.pm2_5?.[currentIndex]),
      PM10: sanitizeConcentration(hourly.pm10?.[currentIndex]),
      NO2: sanitizeConcentration(hourly.nitrogen_dioxide?.[currentIndex]),
      SO2: sanitizeConcentration(hourly.sulphur_dioxide?.[currentIndex]),
      CO: coMg,
      O3: sanitizeConcentration(hourly.ozone?.[currentIndex]),
    };

    // Calculate CPCB Overall AQI & Sub-indices
    const cpcbResult = calculateOverallCPCB(currentPollutants);

    // US EPA AQI (preserves nulls; no fake CPCB conversion)
    const rawUsAqi = sanitizeConcentration(hourly.us_aqi?.[currentIndex]);
    const usAqi = rawUsAqi !== null ? Math.round(rawUsAqi) : null;
    const usCategory = getUSEPACategory(usAqi);

    // European AQI (preserves nulls; no fake constant 2)
    const rawEaqi = sanitizeConcentration(hourly.european_aqi?.[currentIndex]);
    const europeanAqi = rawEaqi !== null ? Math.round(rawEaqi) : null;
    const europeanCategory = getEuropeanCategory(europeanAqi);

    // Primary display standard: CPCB
    const activeCategory = cpcbResult.category;
    const colorInfo = getAQIColor(activeCategory);

    // Construct detailed pollutant measurements
    const safeLimits: Record<DominantPollutant, { limit: number; name: string }> = {
      'PM2.5': { limit: 60, name: 'CPCB 24-hr standard (60 µg/m³)' },
      PM10: { limit: 100, name: 'CPCB 24-hr standard (100 µg/m³)' },
      NO2: { limit: 80, name: 'CPCB 24-hr standard (80 µg/m³)' },
      SO2: { limit: 80, name: 'CPCB 24-hr standard (80 µg/m³)' },
      CO: { limit: 2.0, name: 'CPCB 8-hr standard (2.0 mg/m³)' },
      O3: { limit: 100, name: 'CPCB 8-hr standard (100 µg/m³)' },
    };

    const pollutantNames: Record<DominantPollutant, string> = {
      'PM2.5': 'Fine Particulate Matter (PM2.5)',
      PM10: 'Coarse Particulate Matter (PM10)',
      NO2: 'Nitrogen Dioxide (NO2)',
      SO2: 'Sulphur Dioxide (SO2)',
      CO: 'Carbon Monoxide (CO)',
      O3: 'Ozone (O3)',
    };

    const pollutants = {} as Record<DominantPollutant, PollutantMeasurement>;
    const pollutantCodes: DominantPollutant[] = ['PM2.5', 'PM10', 'NO2', 'SO2', 'CO', 'O3'];

    for (const code of pollutantCodes) {
      const val = currentPollutants[code];
      const isAvailable = val !== null;
      pollutants[code] = {
        code,
        name: pollutantNames[code],
        value:
          val !== null ? (code === 'CO' ? Number(val.toFixed(2)) : Number(val.toFixed(1))) : null,
        unit: code === 'CO' ? 'mg/m³' : 'µg/m³',
        subIndex: cpcbResult.subIndices[code] ?? null,
        safeLimit: safeLimits[code].limit,
        standardName: safeLimits[code].name,
        isAvailable,
      };
    }

    // Build hourly forecast points (preserve nulls, do NOT substitute 0)
    const hourlyForecast: HourlyForecastPoint[] = [];
    const endIndex = Math.min(timeList.length, currentIndex + 48);

    for (let i = currentIndex; i < endIndex; i++) {
      const timeVal = timeList[i];
      if (!timeVal) continue;

      const ptCoUg = sanitizeConcentration(hourly.carbon_monoxide?.[i]);
      const ptCoMg = ptCoUg !== null ? Number((ptCoUg / 1000).toFixed(2)) : null;

      const ptPollutants: Record<DominantPollutant, number | null> = {
        'PM2.5': sanitizeConcentration(hourly.pm2_5?.[i]),
        PM10: sanitizeConcentration(hourly.pm10?.[i]),
        NO2: sanitizeConcentration(hourly.nitrogen_dioxide?.[i]),
        SO2: sanitizeConcentration(hourly.sulphur_dioxide?.[i]),
        CO: ptCoMg,
        O3: sanitizeConcentration(hourly.ozone?.[i]),
      };

      const ptCpcb = calculateOverallCPCB(ptPollutants);
      const ptDate = new Date(timeVal);
      const hourStr = !isNaN(ptDate.getTime())
        ? ptDate.toLocaleTimeString('en-US', {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })
        : `${i}:00`;

      const ptUsAqi = sanitizeConcentration(hourly.us_aqi?.[i]);
      const ptEuropeanAqi = sanitizeConcentration(hourly.european_aqi?.[i]);

      hourlyForecast.push({
        time: timeVal,
        hourFormatted: hourStr,
        cpcbAqi: ptCpcb.aqi,
        usAqi: ptUsAqi !== null ? Math.round(ptUsAqi) : null,
        europeanAqi: ptEuropeanAqi !== null ? Math.round(ptEuropeanAqi) : null,
        pm25: ptPollutants['PM2.5'],
        pm10: ptPollutants.PM10,
        no2: ptPollutants.NO2,
        so2: ptPollutants.SO2,
        co: ptCoMg,
        o3: ptPollutants.O3,
        dominantPollutant: ptCpcb.dominantPollutant,
        isFavorableForOutdoor: ptCpcb.aqi !== null ? ptCpcb.aqi <= 100 : null,
        isSufficientData: ptCpcb.isSufficientData,
      });
    }

    // Build 5-day daily outlook from valid hourly forecast points
    const dailyMap = new Map<string, HourlyForecastPoint[]>();
    for (const pt of hourlyForecast) {
      const dateKey = pt.time.split('T')[0];
      if (!dailyMap.has(dateKey)) {
        dailyMap.set(dateKey, []);
      }
      dailyMap.get(dateKey)!.push(pt);
    }

    const dailyOutlook: DailyOutlookPoint[] = [];
    const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    for (const [dateStr, points] of Array.from(dailyMap.entries()).slice(0, 5)) {
      const d = new Date(dateStr);
      const dayOfWeek = !isNaN(d.getTime()) ? daysOfWeek[d.getDay()] : '---';

      // Only calculate daily stats from valid, non-null CPCB AQI values
      const validPoints = points.filter(
        (p): p is HourlyForecastPoint & { cpcbAqi: number } => p.cpcbAqi !== null
      );

      if (validPoints.length >= 6) {
        const aqis = validPoints.map((p) => p.cpcbAqi);
        const minAqi = Math.min(...aqis);
        const maxAqi = Math.max(...aqis);
        const avgAqi = Math.round(aqis.reduce((a, b) => a + b, 0) / aqis.length);

        let peakHour = validPoints[0];
        let bestHour = validPoints[0];
        for (const p of validPoints) {
          if (p.cpcbAqi > peakHour.cpcbAqi) peakHour = p;
          if (p.cpcbAqi < bestHour.cpcbAqi) bestHour = p;
        }

        dailyOutlook.push({
          date: dateStr,
          dayOfWeek,
          minAqi,
          maxAqi,
          avgAqi,
          category: getCPCBCategory(avgAqi),
          dominantPollutant: peakHour.dominantPollutant,
          highRiskPeriod: `${peakHour.hourFormatted} (AQI ~${peakHour.cpcbAqi})`,
          bestActivityWindow: `${bestHour.hourFormatted} (AQI ~${bestHour.cpcbAqi})`,
          isAvailable: true,
        });
      } else {
        // Insufficient hourly points for a reliable daily forecast
        dailyOutlook.push({
          date: dateStr,
          dayOfWeek,
          minAqi: null,
          maxAqi: null,
          avgAqi: null,
          category: 'Insufficient Data',
          dominantPollutant: null,
          highRiskPeriod: null,
          bestActivityWindow: null,
          isAvailable: false,
        });
      }
    }

    // Identify 24-hr Best Outdoor Window & Highest Risk Period strictly from valid points
    const next24 = hourlyForecast.slice(0, 24);
    const validNext24 = next24.filter(
      (p): p is HourlyForecastPoint & { cpcbAqi: number } => p.cpcbAqi !== null
    );

    let bestWindow = null;
    let worstWindow = null;

    if (validNext24.length >= 4) {
      const sortedByAqi = [...validNext24].sort((a, b) => a.cpcbAqi - b.cpcbAqi);
      const best = sortedByAqi[0];
      const worst = sortedByAqi[sortedByAqi.length - 1];

      bestWindow = {
        start: best.hourFormatted,
        end: `${(parseInt(best.hourFormatted.slice(0, 2), 10) + 2) % 24}:00`,
        aqi: best.cpcbAqi,
        recommendation:
          best.cpcbAqi <= 100
            ? 'Optimal window for necessary outdoor errands and brief ventilation.'
            : 'Lowest expected pollution window today, but keep outdoor exertion light.',
      };

      const worstPollutant = worst.dominantPollutant || 'Particulates';
      worstWindow = {
        start: worst.hourFormatted,
        end: `${(parseInt(worst.hourFormatted.slice(0, 2), 10) + 3) % 24}:00`,
        aqi: worst.cpcbAqi,
        pollutant: worst.dominantPollutant || 'PM2.5',
        warning: `Highest pollution spike anticipated (${worstPollutant} elevated). Stay indoors and avoid busy arterial roads.`,
      };
    }

    // Grounded Smart Summary
    let summaryText: string;
    if (cpcbResult.isSufficientData && cpcbResult.aqi !== null && cpcbResult.dominantPollutant) {
      const dom = cpcbResult.dominantPollutant;
      const domMeasurement = pollutants[dom];
      const valStr =
        domMeasurement.value !== null
          ? `${domMeasurement.value} ${domMeasurement.unit}`
          : 'elevated';
      summaryText = `Air quality in ${locationName} is currently ${activeCategory.toUpperCase()} (AQI ${cpcbResult.aqi}, CPCB standard). The dominant pollutant is ${dom} at ${valStr}. ${getCPCBCautiousAdvisory(activeCategory, dom)}`;
    } else {
      summaryText = `Air quality index calculation is currently unavailable for ${locationName} due to insufficient pollutant data from the monitoring provider (requires at least 3 pollutants including PM2.5 or PM10). Individual pollutant readings are shown below where available.`;
    }

    const dataStatus = !cpcbResult.isSufficientData
      ? 'insufficient_data'
      : cpcbResult.aqi === null
        ? 'unavailable'
        : 'available';

    return {
      location: {
        name: locationName,
        country: country || (raw.timezone?.includes('Kolkata') ? 'India' : 'International'),
        latitude: raw.latitude,
        longitude: raw.longitude,
        timezone: raw.timezone,
      },
      timestamp: timeList[currentIndex] || nowIso,
      retrievedAt: nowIso,
      isModelEstimate: true,
      provider: {
        name: 'Copernicus Atmospheric Service (CAMS) / Open-Meteo',
        attribution:
          'Atmospheric numerical dispersion model data provided by Copernicus CAMS & Open-Meteo.',
        modelInfo:
          'Continuously updated 3D atmospheric chemical transport model incorporating satellite observations and ground assimilation.',
      },
      activeStandard: 'CPCB',
      current: {
        aqi: cpcbResult.aqi,
        category: activeCategory,
        colorHex: colorInfo.hex,
        badgeVariant: colorInfo.badgeVariant,
        dominantPollutant: cpcbResult.dominantPollutant,
        healthImplication: getCPCBHealthImplication(activeCategory),
        cautiousAdvisory: getCPCBCautiousAdvisory(activeCategory, cpcbResult.dominantPollutant),
        isSufficientData: cpcbResult.isSufficientData,
        dataStatus,
        pollutants,
        standardBreakdown: {
          cpcb: {
            aqi: cpcbResult.aqi,
            category: activeCategory,
            isSufficientData: cpcbResult.isSufficientData,
          },
          usEpa: {
            aqi: usAqi,
            category: usCategory,
            isAvailable: usAqi !== null,
          },
          european: {
            aqi: europeanAqi,
            category: europeanCategory,
            isAvailable: europeanAqi !== null,
          },
        },
      },
      forecast: {
        hourly: hourlyForecast,
        daily: dailyOutlook,
        bestOutdoorWindow: bestWindow,
        highestRiskPeriod: worstWindow,
      },
      summaryText,
    };
  }
}
