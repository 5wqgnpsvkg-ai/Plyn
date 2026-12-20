// Venkovní teploty z bezplatné služby Open-Meteo (bez registrace).
// Posílá se jen zeměpisná poloha obce, nic jiného.
import { dkey, parseKey, addDays, startOfDay } from './util.js';
import { WEATHER_YEARS } from './data.js';

const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const TZ = 'Europe%2FPrague';

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Služba počasí odpověděla chybou ${res.status}`);
  return res.json();
}

// Hledání obce podle názvu (PSČ se z dotazu vypustí, služba ho neumí, ale ukáže ho u výsledků).
export async function searchPlace(q) {
  const name = q.replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
  if (name.length < 2) return [];
  const j = await getJson(`${GEO}?name=${encodeURIComponent(name)}&count=10&language=cs&format=json&countryCode=CZ`);
  return (j.results || []).map((r) => ({
    name: r.name,
    detail: [r.admin2, r.admin1].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '),
    postcodes: r.postcodes || [],
    lat: Math.round(r.latitude * 1000) / 1000,
    lon: Math.round(r.longitude * 1000) / 1000,
  }));
}

function put(days, j, onlyAfter) {
  const t = j?.daily?.time || [];
  const v = j?.daily?.temperature_2m_mean || [];
  let lastReal = null;
  for (let i = 0; i < t.length; i++) {
    if (v[i] == null) continue;
    lastReal = t[i];
    if (onlyAfter && t[i] <= onlyAfter) continue;
    days[t[i]] = Math.round(v[i] * 10) / 10;
  }
  return lastReal;
}

// Doplní teploty od nejstaršího potřebného dne po předpověď na 16 dní dopředu.
export async function updateWeather(state, firstReadingTs) {
  const p = state.place;
  if (!p) return false;
  const key = `${p.lat},${p.lon}`;
  if (state.weather?.key !== key) state.weather = { key, days: {}, archFrom: null, archTo: null, fetchedAt: 0 };
  const w = state.weather;
  const today = startOfDay(Date.now());
  let want = addDays(today, -365 * WEATHER_YEARS - 7);
  if (firstReadingTs) {
    const f = addDays(startOfDay(firstReadingTs), -7);
    if (f < want) want = f;
  }
  const wantKey = dkey(want);
  const archEnd = dkey(addDays(today, -3));
  let from;
  if (!w.archFrom || w.archFrom > wantKey || !w.archTo) from = wantKey;
  else from = dkey(addDays(parseKey(w.archTo), -7));
  if (from <= archEnd) {
    const j = await getJson(`${ARCHIVE}?latitude=${p.lat}&longitude=${p.lon}&start_date=${from}&end_date=${archEnd}&daily=temperature_2m_mean&timezone=${TZ}`);
    const last = put(w.days, j);
    if (!w.archFrom || from < w.archFrom) w.archFrom = from;
    if (last && (!w.archTo || last > w.archTo)) w.archTo = last;
  }
  // Posledních pár dní a předpověď (archiv má zpoždění několik dní).
  const f = await getJson(`${FORECAST}?latitude=${p.lat}&longitude=${p.lon}&daily=temperature_2m_mean&timezone=${TZ}&past_days=10&forecast_days=16`);
  put(w.days, f, w.archTo);
  w.fetchedAt = Date.now();
  return true;
}
