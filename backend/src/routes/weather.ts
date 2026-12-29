import { Router } from 'express';
import { execute, queryAll, queryOne } from '../db/query';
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
weatherRouter.get('/asset/:assetId', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const asset = await queryOne<{ latitude: number; longitude: number; region: string }>(
      'SELECT latitude, longitude, region FROM assets WHERE asset_id = ? AND organisation_id = ?',
      [req.params.assetId, orgId],
      orgId
    );
    if (!asset) return res.status(404).json({ error: 'Asset not found' });

    let weather = await fetchLiveWeather(asset.latitude, asset.longitude);

    if (!weather) {
      const cached = await queryOne<WeatherData>(
        'SELECT * FROM weather_cache WHERE latitude = ? AND longitude = ? ORDER BY timestamp DESC LIMIT 1',
        [asset.latitude, asset.longitude]
      );

      if (cached) {
        weather = { ...cached, source: 'CACHED' };
      } else {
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
    await execute(
      `INSERT INTO weather_cache (latitude, longitude, timestamp, source, temperature_c, wind_speed_kmh, wind_direction, rain_mm, humidity, weather_code, severe_weather)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        asset.latitude,
        asset.longitude,
        new Date().toISOString(),
        resolvedWeather.source,
        resolvedWeather.temperature_c,
        resolvedWeather.wind_speed_kmh,
        resolvedWeather.wind_direction,
        resolvedWeather.rain_mm,
        resolvedWeather.humidity,
        resolvedWeather.weather_code,
        resolvedWeather.severe_weather,
      ]
    );

    res.json({
      asset_id: req.params.assetId,
      region: asset.region,
      ...resolvedWeather,
      timestamp: new Date().toISOString(),
      data_mode: 'DEMO',
    });
  } catch (err) {
    next(err);
  }
});

// GET weather for all regions (aggregated)
weatherRouter.get('/regions', async (req, res, next) => {
  try {
    const orgId = getTenantId(req);
    const regions = await queryAll<{ region: string; lat: number; lng: number }>(
      'SELECT DISTINCT region, AVG(latitude) as lat, AVG(longitude) as lng FROM assets WHERE organisation_id = ? GROUP BY region',
      [orgId],
      orgId
    );

    const results = await Promise.all(
      regions.map(async (r) => {
        const live = await fetchLiveWeather(r.lat, r.lng);
        return {
          region: r.region,
          latitude: r.lat,
          longitude: r.lng,
          ...(live || {
            temperature_c: 28,
            wind_speed_kmh: 12,
            wind_direction: '220°',
            rain_mm: 0,
            humidity: 55,
            weather_code: 0,
            severe_weather: 0,
            source: 'SIMULATED',
          }),
        };
      })
    );

    res.json({ data: results, count: results.length, timestamp: new Date().toISOString(), data_mode: 'DEMO' });
  } catch (err) {
    next(err);
  }
});
