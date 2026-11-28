// Source: https://open-meteo.com/en/docs (current conditions, current.interval).
// Current conditions are model estimates, not measurements at the fictional shop.
// Weather input and the authored customer rules are kept separate deliberately.
export const TOKYO_REFERENCE = Object.freeze({
  name: 'Tokyo reference point', latitude: 35.6762, longitude: 139.6503,
  timeZone: 'Asia/Tokyo', fictionalShop: true
});

export const WEATHER_API_URL = 'https://api.open-meteo.com/v1/forecast?' +
  'latitude=35.6762&longitude=139.6503&' +
  'current=temperature_2m,apparent_temperature,precipitation,rain,showers,weather_code,wind_speed_10m&' +
  'temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm&' +
  'timezone=Asia%2FTokyo&timeformat=unixtime&forecast_days=1';

const DOCS_URL = 'https://open-meteo.com/en/docs';
const MAX_AGE_MS = 90 * 60 * 1000;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
const numeric = n => typeof n === 'number' && Number.isFinite(n);

function scenario(id, label, rainRateMmH, temperatureC, apparentTemperatureC) {
  return Object.freeze({
    id, mode: 'fallback', label, dataKind: 'authored scenario', measured: false,
    location: TOKYO_REFERENCE, validAt: null, validAtMs: null, fetchedAt: null,
    intervalSeconds: 900, precipitationMm: rainRateMmH / 4,
    rainMm: rainRateMmH / 4, rainRateMmH, temperatureC, apparentTemperatureC,
    windKmh: 8, weatherCode: rainRateMmH ? 63 : 3,
    description: rainRateMmH ? 'Rainy-night scenario' : 'Dry-weather replay',
    sourceName: 'Authored scene scenario', sourceUrl: null,
    attributionUrl: null, license: null, licenseUrl: null,
    note: 'Fixed replay values, not a weather observation.'
  });
}

export const WEATHER_SCENARIOS = Object.freeze({
  rainy: scenario('rainy-replay', 'Authored rainy-night fallback', 2, 11, 11),
  dry: scenario('dry-replay', 'Authored dry-weather replay', 0, 15, 15)
});

function dryReplay(reference) {
  return Object.freeze({
    ...WEATHER_SCENARIOS.dry,
    temperatureC: numeric(reference?.temperatureC) ? reference.temperatureC : 15,
    apparentTemperatureC: numeric(reference?.apparentTemperatureC) ? reference.apparentTemperatureC : 15,
    windKmh: numeric(reference?.windKmh) ? reference.windKmh : 8,
    dataKind: 'authored counterfactual', hypothetical: true,
    referenceId: reference?.id || null, referenceValidAt: reference?.validAt || null,
    sourceName: reference?.mode === 'current' ? 'Authored dry replay using Open-Meteo temperature' : 'Authored scene scenario',
    sourceUrl: reference?.sourceUrl || null,
    attributionUrl: reference?.attributionUrl || null,
    license: reference?.license || null, licenseUrl: reference?.licenseUrl || null,
    note: 'Rain is set to zero for this replay. Temperature, apparent temperature and wind are held ' +
      'at the reference run values; this is not a measured dry-weather reading.'
  });
}

// Simulation seconds are intentionally compressed, like the existing wash cycles.
// These coefficients describe this scene, not measured laundromat demand.
export function computeWeatherPolicy(weather = WEATHER_SCENARIOS.rainy) {
  const rainRate = numeric(weather.rainRateMmH) ? Math.max(0, weather.rainRateMmH) : 0;
  const apparent = numeric(weather.apparentTemperatureC) ? weather.apparentTemperatureC
    : numeric(weather.temperatureC) ? weather.temperatureC : 15;
  const rainFactor = clamp(rainRate / 3, 0, 1);
  const coldFactor = clamp((15 - apparent) / 15, 0, 1);
  const arrivalIntervalSeconds = Math.round(90 - 30 * rainFactor);
  const lingerSeconds = Math.round(10 + 35 * rainFactor + 10 * coldFactor);
  return Object.freeze({
    modelVersion: 'weather-shelter-v1', authored: true,
    rainFactor, coldFactor,
    arrivalIntervalSeconds, arrivalIntervalMs: arrivalIntervalSeconds * 1000,
    expectedArrivalsPerMinute: 60 / arrivalIntervalSeconds,
    lingerSeconds, lingerMs: lingerSeconds * 1000,
    entryWetness: rainFactor,
    assumptions: 'Authored scene rules: entrants arrive every 90 simulation seconds when dry, ' +
      'falling to 60 seconds at 3 mm/h or more. After completing their laundry, they wait ' +
      '10–45 additional simulation seconds before leaving, plus up to 10 seconds when cold. ' +
      'This shelter wait never delays collecting a machine load. These are not measured customer statistics.',
    formula: 'rainFactor = clamp(rainRateMmH / 3, 0, 1); ' +
      'coldFactor = clamp((15 - apparentTemperatureC) / 15, 0, 1); ' +
      'arrivalIntervalSeconds = round(90 - 30 * rainFactor); ' +
      'lingerSeconds = round(10 + 35 * rainFactor + 10 * coldFactor)'
  });
}

const codes = Object.freeze({
  0: 'Clear', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Dense drizzle',
  56: 'Freezing drizzle', 57: 'Freezing drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow',
  77: 'Snow grains', 80: 'Rain showers', 81: 'Rain showers', 82: 'Heavy showers',
  85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm',
  96: 'Thunderstorm with hail', 97: 'Heavy thunderstorm', 99: 'Thunderstorm with hail'
});

function invalid(code) {
  const error = new Error(code);
  error.weatherCode = code;
  return error;
}

function currentWeather(data, fetchedAtMs) {
  const current = data?.current, units = data?.current_units;
  if (!current || !units || units.temperature_2m !== '°C' || units.apparent_temperature !== '°C' ||
      units.precipitation !== 'mm' || units.rain !== 'mm' || units.showers !== 'mm' ||
      units.wind_speed_10m !== 'km/h' || units.time !== 'unixtime') throw invalid('invalid-units');
  const ranges = {
    time: [0, Infinity], interval: [60, 3600], temperature_2m: [-80, 65],
    apparent_temperature: [-100, 80], precipitation: [0, 500], rain: [0, 500],
    showers: [0, 500], wind_speed_10m: [0, 450], weather_code: [0, 99]
  };
  for (const [key, [min, max]] of Object.entries(ranges)) {
    const value = current[key];
    if (!numeric(value) || value < min || value > max) throw invalid('invalid-data');
  }
  const validAtMs = current.time * 1000;
  if (validAtMs < fetchedAtMs - MAX_AGE_MS || validAtMs > fetchedAtMs + 15 * 60 * 1000) throw invalid('stale-data');
  if (!numeric(data.latitude) || !numeric(data.longitude) ||
      Math.abs(data.latitude - TOKYO_REFERENCE.latitude) > .5 ||
      Math.abs(data.longitude - TOKYO_REFERENCE.longitude) > .5) throw invalid('invalid-location');
  const rainMm = current.rain + current.showers;
  // current precipitation is an interval total. It is not an hourly total.
  const rainRateMmH = rainMm * 3600 / current.interval;
  return Object.freeze({
    id: `tokyo-${current.time}`, mode: 'current', label: 'Current Tokyo estimate',
    dataKind: 'weather-model estimate', measured: false, location: TOKYO_REFERENCE,
    gridLatitude: data.latitude, gridLongitude: data.longitude,
    validAt: new Date(validAtMs).toISOString(), validAtMs,
    fetchedAt: new Date(fetchedAtMs).toISOString(),
    intervalSeconds: current.interval, precipitationMm: current.precipitation,
    rainMm, rainRateMmH, temperatureC: current.temperature_2m,
    apparentTemperatureC: current.apparent_temperature, windKmh: current.wind_speed_10m,
    weatherCode: current.weather_code, description: codes[current.weather_code] || 'Weather estimate',
    sourceName: 'Open-Meteo', sourceUrl: WEATHER_API_URL,
    attributionUrl: 'https://open-meteo.com/', license: 'CC BY 4.0',
    licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', docsUrl: DOCS_URL,
    note: 'Current weather-model output for a fixed Tokyo reference point, not an observation at the fictional shop. ' +
      'rainRateMmH is the hourly equivalent of rain plus showers during the returned interval.'
  });
}

/**
 * Keeps the latest weather available for the NEXT run. Nothing here changes a
 * running simulation. Capture a frozen input at start/restart; keep that object.
 */
export function makeWeatherShift({
  onChange, fetchImpl = globalThis.fetch?.bind(globalThis), now = () => Date.now(),
  refreshMs = 15 * 60 * 1000, timeoutMs = 7000
} = {}) {
  let disposed = false, timer = null, inFlight = null, abort = null, generation = 0;
  let lastAttemptAt = -Infinity;
  let snapshot = Object.freeze({
    weather: WEATHER_SCENARIOS.rainy, policy: computeWeatherPolicy(WEATHER_SCENARIOS.rainy),
    loading: false, error: null, updatedAt: null
  });
  const period = numeric(refreshMs) ? Math.max(60 * 1000, refreshMs) : 15 * 60 * 1000;
  const timeout = numeric(timeoutMs) ? clamp(timeoutMs, 100, 30 * 1000) : 7000;

  function publish(weather, loading, error = null) {
    snapshot = Object.freeze({
      weather, policy: computeWeatherPolicy(weather), loading, error,
      updatedAt: new Date(now()).toISOString()
    });
    onChange?.(snapshot);
    return snapshot;
  }

  function refresh() {
    if (disposed) return Promise.resolve(snapshot);
    if (inFlight) return inFlight;
    const request = ++generation;
    lastAttemptAt = now();
    const previous = snapshot.weather.mode === 'current' && now() - snapshot.weather.validAtMs > MAX_AGE_MS
      ? WEATHER_SCENARIOS.rainy : snapshot.weather;
    publish(previous, true);
    const task = (async () => {
      const requestAbort = new AbortController();
      abort = requestAbort;
      let timedOut = false;
      const deadline = setTimeout(() => {timedOut = true; requestAbort.abort();}, timeout);
      let weather, error = null;
      try {
        if (typeof fetchImpl !== 'function') throw invalid('network-unavailable');
        const response = await fetchImpl(WEATHER_API_URL, {
          signal: requestAbort.signal, mode: 'cors', credentials: 'omit', cache: 'no-store'
        });
        if (!response.ok) throw invalid('http-error');
        weather = currentWeather(await response.json(), now());
      } catch (failure) {
        weather = WEATHER_SCENARIOS.rainy;
        error = timedOut ? 'timeout' : failure?.weatherCode || 'network-unavailable';
      } finally {
        clearTimeout(deadline);
        if (request === generation) abort = null;
      }
      if (disposed || request !== generation) return snapshot;
      return publish(weather, false, error);
    })();
    inFlight = task;
    task.finally(() => {if (inFlight === task) inFlight = null;});
    return task;
  }

  function visibleAgain() {
    if (typeof document !== 'undefined' && !document.hidden && now() - lastAttemptAt >= period) refresh();
  }

  function start() {
    if (disposed) return Promise.resolve(snapshot);
    if (timer === null) {
      timer = setInterval(() => {
        if (typeof document === 'undefined' || !document.hidden) refresh();
      }, period);
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', visibleAgain);
    }
    return refresh();
  }

  function useFallback() {
    if (disposed) return snapshot;
    generation++;
    abort?.abort(); abort = null; inFlight = null;
    return publish(WEATHER_SCENARIOS.rainy, false, 'manual-fallback');
  }

  function capture(selection = 'latest', referenceWeather = snapshot.weather) {
    const weather = selection === 'dry' ? dryReplay(referenceWeather)
      : WEATHER_SCENARIOS[selection] || snapshot.weather;
    return Object.freeze({
      weather, policy: computeWeatherPolicy(weather), capturedAt: new Date(now()).toISOString()
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true; generation++;
    if (timer !== null) clearInterval(timer);
    timer = null;
    abort?.abort(); abort = null; inFlight = null;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', visibleAgain);
  }

  return {start, refresh, useFallback, capture, dispose, get snapshot() {return snapshot;}};
}
