import { AssistantChatRequest, AssistantStructuredResponse } from '@/types/assistant';

interface EngineContext {
  location: string;
  aqi: number | null;
  standard: string;
  dominant: string;
  dominantText: string;
  rawDominant: string | null | undefined;
  aqiString: string;
  aqiContextText: string;
  isHigh: boolean;
  isSevere: boolean;
  isUnknown: boolean;
}

function includesAnyKeyword(query: string, keywords: readonly string[]): boolean {
  return keywords.some((kw) => query.includes(kw));
}

function buildEngineContext(req: AssistantChatRequest): EngineContext {
  const rawAqi = req.currentAqi;
  const aqi = rawAqi !== undefined && rawAqi !== null && !Number.isNaN(rawAqi) ? rawAqi : null;
  const rawDominant = req.dominantPollutant;
  const dominant = rawDominant && rawDominant.trim().length > 0 ? rawDominant : 'Unavailable';
  const dominantText = rawDominant ? `${rawDominant} dominant` : 'dominant pollutant unavailable';
  const location =
    req.locationName && req.locationName.trim().length > 0 ? req.locationName : 'your area';
  const standard =
    req.activeStandard && req.activeStandard.trim().length > 0 ? req.activeStandard : 'CPCB';
  const isHigh = aqi !== null && aqi > 150;
  const isSevere = aqi !== null && aqi > 300;
  const isUnknown = aqi === null;

  const aqiString = aqi === null ? 'AQI: Data unavailable' : `AQI: ${aqi}`;
  const aqiContextText =
    aqi === null
      ? `Current AQI calculation in ${location} is unavailable due to insufficient telemetry data.`
      : `Current AQI in ${location} is ${aqi} (${standard} standard, ${dominantText}).`;

  return {
    location,
    aqi,
    standard,
    dominant,
    dominantText,
    rawDominant,
    aqiString,
    aqiContextText,
    isHigh,
    isSevere,
    isUnknown,
  };
}

function buildRunningAdvice(ctx: EngineContext): AssistantStructuredResponse {
  if (ctx.isSevere) {
    return {
      summary: `Outdoor running is strictly NOT recommended in ${ctx.location} right now due to Severe pollution (${ctx.aqiString}, dominant: ${ctx.dominant}).`,
      aqiContext: `${ctx.aqiContextText} ${ctx.rawDominant ? `High concentrations of fine particulate matter (${ctx.rawDominant}) penetrate deep into pulmonary alveoli.` : 'Elevated ambient pollutant concentrations penetrate deep into respiratory pathways.'}`,
      recommendedActions: [
        'Shift your physical exercise completely indoors into a closed, air-filtered room.',
        'Engage in indoor bodyweight training, yoga, or indoor cycling.',
        'If you must leave home, avoid brisk walking and wear a tight-fitting N95/FFP2 respirator.',
      ],
      reasons: [
        'During intense cardiovascular exercise, human inhalation rate increases 6 to 10-fold, drawing deep particulate soot into alveolar tissue.',
        'Severe air pollution triggers acute airway inflammation and systemic cardiovascular strain.',
      ],
      personalImpact:
        'Avoids massive inhalation of particulate matter during high-respiratory effort.',
      environmentalImpact: 'Zero ambient impact.',
      confidence: 'High',
      sources: [
        'Central Pollution Control Board (CPCB) NAQI Guidelines',
        'WHO Global Air Quality Guidelines 2021',
      ],
      safetyCaveats: [
        'This advice provides exposure mitigation guidance and does not replace personal medical advice.',
        'Individuals with asthma or cardiovascular conditions should keep emergency inhalers readily accessible.',
      ],
    };
  }

  if (ctx.isHigh) {
    return {
      summary: `Outdoor running or strenuous exercise is not advised right now in ${ctx.location} as ${ctx.aqiString} (${ctx.dominant} elevated).`,
      aqiContext: `${ctx.aqiContextText} Fine particulates are elevated above safe reference standards.`,
      recommendedActions: [
        'Move cardiovascular workouts indoors; keep room doors and windows closed.',
        'If exercising outdoors is mandatory, wait until midday (1:00 PM - 3:30 PM) when atmospheric mixing layer is deepest.',
        'Lower workout intensity to moderate pacing to keep breathing rates gentle.',
      ],
      reasons: [
        'High ambient particulate levels irritate bronchial passages and induce oxidative stress during heavy respiration.',
      ],
      personalImpact:
        'Substantially reduces total particulate burden deposited in pulmonary tissue.',
      environmentalImpact: 'Zero ambient emissions.',
      confidence: 'High',
      sources: ['CPCB Health Advisories', 'American Thoracic Society Guidelines'],
      safetyCaveats: ['Monitor for any coughing, wheezing, or chest tightness.'],
    };
  }

  if (ctx.isUnknown) {
    return {
      summary: `Air quality measurements are currently unavailable for ${ctx.location}. Exercise caution before strenuous outdoor workouts.`,
      aqiContext: ctx.aqiContextText,
      recommendedActions: [
        'Observe local outdoor visibility: if atmospheric haze, smoke, or road dust is visibly thick, conduct workouts indoors.',
        'Keep indoor workout areas sealed and run mechanical filtration if available.',
        'If running outside, choose green residential parks well away from active truck and bus corridors.',
      ],
      reasons: [
        'When atmospheric air-quality data are unavailable, precautionary indoor exercise prevents unexpected particle inhalation.',
      ],
      personalImpact:
        'Avoids potential high-volume particle inhalation during unmonitored pollution peaks.',
      environmentalImpact: 'Zero ambient emissions.',
      confidence: 'Moderate',
      sources: ['WHO Global Air Quality Guidelines', 'CPCB NAQI Protocol'],
      safetyCaveats: [
        'Individuals with respiratory sensitivity should avoid unmonitored outdoor cardio.',
      ],
    };
  }

  return {
    summary: `Air quality in ${ctx.location} is currently favorable (${ctx.aqiString}). Outdoor running and exercise are safe for most individuals.`,
    aqiContext: `${ctx.aqiContextText} Pollutant levels are within manageable bounds.`,
    recommendedActions: [
      'Proceed with your outdoor run or cycling routine.',
      'Choose tree-lined interior residential avenues or public parks rather than high-traffic arterial roads.',
      'Stay well-hydrated throughout your workout.',
    ],
    reasons: [
      'Ambient particulate levels do not present an acute health risk for outdoor physical exertion.',
    ],
    personalImpact: 'Supports cardiovascular health, endurance, and mental well-being.',
    environmentalImpact: 'Zero fossil fuel transit emissions.',
    confidence: 'High',
    sources: ['CPCB NAQI Guidelines', 'Global Burden of Disease Comparative Risk Assessment'],
    safetyCaveats: ['Highly allergic individuals should monitor localized pollen and dust.'],
  };
}

function buildVentilationAdvice(ctx: EngineContext): AssistantStructuredResponse {
  if (ctx.isHigh) {
    return {
      summary: `Keep windows closed during early morning and late evening hours in ${ctx.location}. Ventilate only briefly during peak solar midday if necessary.`,
      aqiContext: `${ctx.aqiContextText} Morning boundary-layer inversion pools pollution near ground level.`,
      recommendedActions: [
        'Keep windows, doors, and balcony sliders securely shut during morning rush hours.',
        'If the room feels stuffy, open windows for a brief 10-15 minute flush only between 1:00 PM and 3:00 PM when solar warming dilutes surface smog.',
        'Run an indoor air purifier or split AC on recirculation mode to clean existing indoor air.',
      ],
      reasons: [
        'Opening windows during poor outdoor conditions allows fine soot particles to infiltrate indoor spaces, creating a persistent pollution trap.',
      ],
      personalImpact: 'Maintains an indoor particle count 50-70% lower than outside street air.',
      environmentalImpact: 'No direct ambient reduction.',
      confidence: 'High',
      sources: ['ASHRAE Standard 62.1 Indoor Air Quality', 'CPCB Winter Smog Management Protocols'],
      safetyCaveats: [
        'If indoor CO2 levels rise in small crowded rooms, perform a brief 5-minute cross-ventilation.',
      ],
    };
  }

  if (ctx.isUnknown) {
    return {
      summary: `Air quality data is currently unavailable for ${ctx.location}. Observe local haze before opening windows.`,
      aqiContext: ctx.aqiContextText,
      recommendedActions: [
        'Check outside conditions visually; if smog or smoke is noticeable, keep windows closed.',
        'If indoor air feels stuffy, open windows briefly (10-15 mins) during bright midday hours rather than early morning.',
        'Utilize indoor exhaust fans during cooking regardless of outdoor conditions.',
      ],
      reasons: [
        'Precautionary ventilation prevents outdoor particulates from entering when telemetry data is unavailable.',
      ],
      personalImpact: 'Minimizes risk of bringing ambient soot indoors.',
      environmentalImpact: 'Saves auxiliary heating/cooling energy.',
      confidence: 'Moderate',
      sources: ['WHO Indoor Air Quality Guidelines'],
      safetyCaveats: [
        'Sensitive individuals should avoid opening windows during peak traffic hours.',
      ],
    };
  }

  return {
    summary: `Yes, you can safely open windows in ${ctx.location} today. Current air quality is favorable (${ctx.aqiString}).`,
    aqiContext: `${ctx.aqiContextText} Low ambient pollutant concentrations make natural ventilation beneficial.`,
    recommendedActions: [
      'Open opposing windows for 20-30 minutes to generate cross-ventilation.',
      'Flush out stagnant indoor carbon dioxide, cooking odors, and residual chemical VOCs.',
    ],
    reasons: [
      'Natural ventilation replenishes indoor oxygen and prevents stale air stagnation without introducing dangerous particulates.',
    ],
    personalImpact: 'Improves mental alertness, reduces indoor CO2, and lowers humidity buildup.',
    environmentalImpact: 'Saves electrical energy by avoiding unnecessary powered exhaust fans.',
    confidence: 'High',
    sources: ['WHO Indoor Air Quality Guidelines', 'CPCB Guidelines'],
    safetyCaveats: ['Close windows if localized street dust or leaf burning occurs nearby.'],
  };
}

function buildCommuteResponse(ctx: EngineContext): AssistantStructuredResponse {
  return {
    summary: `For your commute in ${ctx.location}, electrified metro or enclosed public transit is recommended, combined with an N95 mask for open platform waiting.`,
    aqiContext: `${ctx.aqiContextText} Arterial roads suffer from concentrated vehicular tailpipe emissions and resuspended road dust.`,
    recommendedActions: [
      'Choose the electric metro train or clean public transit over open two-wheelers or private solo driving.',
      'If driving a car, switch your cabin air system to RECIRCULATE mode to block outside exhaust fumes.',
      'Wear a snug-fitting N95 or FFP2 respirator while walking on roadsides or waiting at transit terminals.',
    ],
    reasons: [
      'Open two-wheeler riding directly exposes your airways to diesel particulate matter, NO2, and brake dust.',
      'Mass transit reduces your travel carbon footprint by over 70% compared to solo driving.',
    ],
    personalImpact: 'Shields airways from heavy roadside vehicle plumes.',
    environmentalImpact:
      'Saves an estimated 1.5 - 2.8 kg CO2e per 15 km trip avoided in a petrol car.',
    confidence: 'High',
    sources: ['DEFRA Transport Emissions Database', 'ARAI Indian Driving Cycle Studies'],
    safetyCaveats: [
      'Ensure the N95 mask has a tight metal nose-clip seal; loose cloth masks offer minimal sub-micron filtration.',
    ],
  };
}

function buildSevereSmogResponse(ctx: EngineContext): AssistantStructuredResponse {
  return {
    summary: `During severe pollution in ${ctx.location} (${ctx.aqiString}), create a clean-air sanctuary room at home and strictly limit outdoor exposure for vulnerable members.`,
    aqiContext: `${ctx.aqiContextText} ${ctx.rawDominant ? `Particulate matter (${ctx.rawDominant}) requires strict indoor isolation during severe periods.` : 'Severe ambient pollution requires strict indoor isolation during severe periods.'}`,
    recommendedActions: [
      'Designate a primary bedroom as the household clean-air sanctuary; keep doors and windows sealed.',
      'Run a True HEPA air purifier continuously on medium/high speed in the sanctuary room.',
      'Wet-mop floors twice daily; strictly eliminate indoor incense, scented candles, and unvented frying.',
      'Keep infants, young children, pregnant women, and older adults indoors.',
      'Mandate certified N95 respirators for any household member who must venture outside.',
    ],
    reasons: [
      'Children inhale up to 50% more air per kilogram of body weight than adults, making developing lungs exceptionally susceptible to particulate trauma.',
      'Indoor sealing and continuous HEPA filtration can maintain safe indoor air even when outside air is hazardous.',
    ],
    personalImpact: 'Significantly reduces pediatric and geriatric respiratory distress.',
    environmentalImpact: 'Zero ambient impact.',
    confidence: 'High',
    sources: ['CPCB Emergency Smog Response Protocols (GRAP)', 'UNICEF Clear the Air for Children'],
    safetyCaveats: [
      'Consult a medical doctor if any family member develops persistent coughing, wheezing, or breathlessness.',
    ],
  };
}

function buildIndoorNoPurifierResponse(ctx: EngineContext): AssistantStructuredResponse {
  return {
    summary: `You can dramatically improve indoor air quality using high-impact, zero-cost and low-cost behavioral techniques in ${ctx.location}.`,
    aqiContext: `${ctx.aqiContextText} The objective is preventing outdoor pollution infiltration while stopping indoor source emissions.`,
    recommendedActions: [
      'Damp-mop floors and wet-wipe surfaces daily with microfiber cloths instead of dry broom sweeping (which throws settled soot back into the air).',
      'Use tight-fitting lids on cooking pans and always run your kitchen exhaust fan before heating cooking oil.',
      'Eliminate all incense sticks (agarbatti), dhoop, mosquito coils, and scented paraffin candles from living areas.',
      'Seal the bottom of exterior doors and leaky window frames with low-cost foam weatherstripping tape.',
      'Time any necessary window opening strictly to sunny midday hours (1:00 PM - 3:00 PM) when outdoor AQI is lowest.',
    ],
    reasons: [
      'A single burning incense stick can spike indoor PM2.5 above 400 µg/m³ within 20 minutes.',
      'Damp dusting traps coarse and fine particles on cloths rather than aerosolizing them into breathing height.',
    ],
    personalImpact:
      'Can reduce indoor PM2.5 concentrations by 30-50% without purchasing electronic equipment.',
    environmentalImpact: 'Zero additional energy consumption.',
    confidence: 'High',
    sources: ['EPA Guide to Air Cleaners in the Home', 'CPCB Guidelines on Indoor Air Quality'],
    safetyCaveats: [
      'While zero-cost measures significantly reduce indoor hazards, an AHAM-certified True HEPA filter remains the gold standard for sub-micron particle removal during severe winter inversions.',
      'Beware of unscientific myths: potted plants and salt lamps do NOT replace mechanical filtration for particle removal.',
    ],
  };
}

function buildPm25ExplanationResponse(ctx: EngineContext): AssistantStructuredResponse {
  return {
    summary:
      'PM2.5 refers to fine inhalable particles with diameters that are 2.5 micrometers and smaller (roughly 30 times smaller than the width of a human hair).',
    aqiContext: `${ctx.aqiContextText} PM2.5 is the most hazardous standard urban pollutant due to deep biological penetration.`,
    recommendedActions: [
      'Monitor hourly PM2.5 concentrations rather than daily averages to schedule outdoor tasks during lower exposure periods.',
      'Use certified N95, KN95, or FFP2 masks when PM2.5 exceeds 60 µg/m³ (CPCB 24-hr standard).',
      'Employ mechanical True HEPA air filtration in living and sleeping spaces.',
    ],
    reasons: [
      'Because of their microscopic size, PM2.5 particles bypass the nasal hairs and upper airway mucus, penetrating directly into the alveolar sacs where they can cross into the capillary bloodstream.',
      'Chronic exposure is causally linked to cardiovascular disease, stroke, lung cancer, and reduced lung development in children.',
    ],
    personalImpact:
      'Understanding particle fractions allows you to target personal protection effectively.',
    environmentalImpact: 'Zero ambient impact.',
    confidence: 'High',
    sources: [
      'World Health Organization (WHO) Air Quality Guidelines',
      'CPCB National Ambient Air Quality Standards',
    ],
    safetyCaveats: [
      'Ordinary cloth handkerchiefs and surgical masks filter less than 20-30% of PM2.5; tight sealing is necessary.',
    ],
  };
}

function getDefaultPrimaryAction(isHigh: boolean, isUnknown: boolean): string {
  if (isHigh) {
    return 'Avoid strenuous outdoor activities; keep indoor living spaces sealed and filtered.';
  }
  if (isUnknown) {
    return 'Observe local outdoor visibility and keep indoor areas protected from potential traffic dust.';
  }
  return 'Outdoor activities are generally safe; enjoy open ventilation during daytime hours.';
}

function buildDefaultGeneralResponse(ctx: EngineContext): AssistantStructuredResponse {
  return {
    summary: `Based on ambient conditions in ${ctx.location} (${ctx.aqiString}), plan your daily routine to minimize outdoor exposure during morning inversions and maintain indoor clean air zones.`,
    aqiContext: ctx.aqiContextText,
    recommendedActions: [
      getDefaultPrimaryAction(ctx.isHigh, ctx.isUnknown),
      'Wear an N95 respirator if traveling in heavy roadside traffic.',
      'Always operate exhaust ventilation when cooking on LPG or gas stoves.',
    ],
    reasons: [
      'Urban air quality fluctuates predictably with solar heating and traffic cycles; adjusting routine habits reduces personal exposure significantly.',
    ],
    personalImpact: 'Lowers cumulative weekly toxic particulate exposure.',
    environmentalImpact: 'Encourages sustainable, low-emission travel choices.',
    confidence: ctx.isUnknown ? 'Moderate' : 'High',
    sources: ['CPCB NAQI Framework', 'WHO Air Quality Guidelines 2021'],
    safetyCaveats: [
      'This advice provides practical environmental exposure guidance and does not replace personalized medical advice.',
    ],
  };
}

/**
 * BreatheWise Deterministic Environmental Intelligence Engine
 * Grounded strictly in actual retrieved AQI data and peer-reviewed environmental health guidelines.
 * Never fabricates missing AQI numbers or assumes Good air quality when data is unavailable.
 */
export function generateDeterministicResponse(
  req: AssistantChatRequest
): AssistantStructuredResponse {
  const query = req.message.toLowerCase();
  const ctx = buildEngineContext(req);

  if (includesAnyKeyword(query, ['run', 'exercise', 'workout', 'jog', 'walk'])) {
    return buildRunningAdvice(ctx);
  }
  if (includesAnyKeyword(query, ['window', 'ventilate', 'fresh air', 'open'])) {
    return buildVentilationAdvice(ctx);
  }
  if (includesAnyKeyword(query, ['commute', 'travel', 'transit', 'car', 'bike', 'metro', 'bus'])) {
    return buildCommuteResponse(ctx);
  }
  if (includesAnyKeyword(query, ['severe', 'smog', 'family', 'children', 'baby', 'senior'])) {
    return buildSevereSmogResponse(ctx);
  }
  if (
    includesAnyKeyword(query, ['indoor', 'without purifier', 'cheap', 'affordable', 'purifier'])
  ) {
    return buildIndoorNoPurifierResponse(ctx);
  }
  if (includesAnyKeyword(query, ['pm2.5', 'what is', 'pollutant', 'meaning'])) {
    return buildPm25ExplanationResponse(ctx);
  }

  return buildDefaultGeneralResponse(ctx);
}
