import { Router } from 'express';
import { getDb } from '../database';
import { getTenantId } from './auth';

export const weatherRouter = Router();

const OPEN_METEO_BASE = 'https://api.open-meteo.com/v1/forecast';

interface WeatherData {
  temperature_c: number;
  wind_speed_kmh: number;
  wind_direction: string;
  rain_mm: number;
  humidity: number;
  weather_code: number;
  severe_weather: number;
  source: string;
}

// Fetch from Open-Meteo (free, no API key needed)
async function fetchLiveWeather(lat: number, lng: number): Promise<WeatherData | null> {
  try {
    const url = `${OPEN_METEO_BASE}?latitude=${lat}&longitude=${lng}&current=temperature_2m,wind_speed_10m,wind_direction_10m,rain,relative_humidity_2m,weather_code&timezone=auto`;
    const response = await fetch(url);
    if (!response.ok) return null;

    const data = (await response.json()) as any;
    const current = data.current;

    return {
      temperature_c: current.temperature_2m,
      wind_speed_kmh: current.wind_speed_10m,
      wind_direction: `${current.wind_direction_10m}°`,
      rain_mm: current.rain || 0,
      humidity: current.relative_humidity_2m,
      weather_code: current.weather_code,
      severe_weather: current.weather_code >= 95 ? 1 : 0,
      source: 'LIVE',
    };
  } catch {
    return null;
  }
}

// GET weather for an asset by coordinates
weatherRouter.get('/asset/:assetId', async (req, res) => {
  const db = getDb();
  const orgId = getTenantId(req);
  const asset = db.prepare('SELECT latitude, longitude, region FROM assets WHERE asset_id = ? AND organisation_id = ?').get(req.params.assetId, orgId) as any;
  if (!asset) return res.status(404).json({ error: 'Asset not found' });

  // Try live weather
  let weather = await fetchLiveWeather(asset.latitude, asset.longitude);

  if (!weather) {
    // Fallback to cached
    const cached = db.prepare(
      'SELECT * FROM weather_cache WHERE latitude = ? AND longitude = ? ORDER BY timestamp DESC LIMIT 1'
    ).get(asset.latitude, asset.longitude) as any;

    if (cached) {
      weather = { ...cached, source: 'CACHED' };
    } else {
      // Use simulated fallback
      weather = {
        temperature_c: 22 + Math.random() * 10,
        wind_speed_kmh: 5 + Math.random() * 25,
        wind_direction: '180°',
        rain_mm: Math.random() > 0.7 ? Math.random() * 10 : 0,
        humidity: 40 + Math.random() * 40,
        weather_code: 0,
        severe_weather: 0,
        source: 'SIMULATED',
      };
    }
  }

  const resolvedWeather: WeatherData = weather!;

  // Cache the result
  db.prepare(
    `INSERT INTO weather_cache (latitude, longitude, timestamp, source, temperature_c, wind_speed_kmh, wind_direction, rain_mm, humidity, weather_code, severe_weather)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(asset.latitude, asset.longitude, new Date().toISOString(), resolvedWeather.source,
    resolvedWeather.temperature_c, resolvedWeather.wind_speed_kmh, resolvedWeather.wind_direction,
    resolvedWeather.rain_mm, resolvedWeather.humidity, resolvedWeather.weather_code, resolvedWeather.severe_weather);

  res.json({
    asset_id: req.params.assetId,
    region: asset.region,
    ...resolvedWeather,
    timestamp: new Date().toISOString(),
    data_mode: 'DEMO',
  });
});

// GET weather for all regions (aggregated)
weatherRouter.get('/regions', async (req, res) => {
  const db = getDb();
  const regions = db.prepare(
    'SELECT DISTINCT region, AVG(latitude) as lat, AVG(longitude) as lng FROM assets WHERE organisation_id = ? GROUP BY region'
  ).all(getTenantId(req)) as any[];

  const results = [];
  for (const region of regions) {
    let weather = await fetchLiveWeather(region.lat, region.lng);
    if (!weather) {
      weather = {
        temperature_c: 20 + Math.random() * 12,
        wind_speed_kmh: 5 + Math.random() * 30,
        wind_direction: '180°',
        rain_mm: Math.random() > 0.7 ? Math.random() * 10 : 0,
        humidity: 40 + Math.random() * 40,
        weather_code: 0,
        severe_weather: 0,
        source: 'SIMULATED',
      };
    }
    results.push({ region: region.region, ...weather });
  }

  res.json({ data: results, data_mode: 'DEMO' });
});
