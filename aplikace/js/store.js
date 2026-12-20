// Stav aplikace a jeho uložení v telefonu (localStorage). Fotky jsou zvlášť v IndexedDB (photos.js).
import { DEFAULT_PERIODS, TYPICAL_M3_YEAR } from './data.js';
import { uid } from './util.js';

export const KEY = 'plyn:v1';
export const DATA_VERSION = 2;
const clone = (x) => JSON.parse(JSON.stringify(x));

export function defaults() {
  return {
    version: DATA_VERSION,
    createdAt: Date.now(),
    settings: {
      theme: 'dark', // 'dark' | 'light' | 'auto' (podle telefonu)
      installHintHidden: false,
      lastBackup: null,
    },
    readings: [], // { id, t: čas v ms, v: stav v m³, photo: id fotky | null }
    // období { id, from: 'YYYY-MM-DD', price: Kč za 1 m³ se vším, advance: záloha Kč/měsíc | null, approx }
    periods: clone(DEFAULT_PERIODS),
    billing: { start: null, payDay: 15 }, // začátek zúčtovacího období (den odečtu ve vyúčtování)
    place: null, // obec pro teploty { name, detail, lat, lon }
    weather: { key: null, days: {}, archFrom: null, archTo: null, fetchedAt: 0 },
  };
}

function merge(base, saved) {
  const out = { ...base, ...saved };
  out.settings = { ...base.settings, ...(saved.settings || {}) };
  out.billing = { ...base.billing, ...(saved.billing || {}) };
  out.weather = { ...base.weather, ...(saved.weather || {}) };
  if (!Array.isArray(saved.periods)) out.periods = migratePeriods(saved);
  if (!Array.isArray(out.periods) || !out.periods.length) out.periods = clone(DEFAULT_PERIODS);
  delete out.tariffs;
  delete out.advances;
  out.version = DATA_VERSION;
  return out;
}

// Převod dat z verze 1: ceníky po složkách (plyn, distribuce, stálé platy, DPH, přepočet na kWh)
// a zvlášť zálohy → jeden seznam období s cenou za 1 m³ se vším a zálohou.
function migratePeriods(saved) {
  const byFrom = (a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0);
  const okDate = (x) => x && /^\d{4}-\d\d-\d\d$/.test(x.from || '');
  let tariffs = Array.isArray(saved.tariffs) ? saved.tariffs.filter((t) => okDate(t) && t.commodity != null) : [];
  if (tariffs.every((t) => t.approx)) tariffs = []; // jen výchozí orientační ceníky, nic vlastního
  tariffs.sort(byFrom);
  const advances = Array.isArray(saved.advances)
    ? saved.advances.filter((a) => okDate(a) && Number.isFinite(Number(a.amount))).sort(byFrom)
    : [];
  if (!tariffs.length && !advances.length) return null;

  const m3Year = yearlyM3(saved.readings);
  const allIn = (t) => {
    const vat = 1 + (t.vat ?? 21) / 100;
    const perM3 = ((t.kwh ?? 10.5) / 1000) * ((t.commodity || 0) + (t.dist || 0)) * vat;
    const fixed = ((t.commodityFee || 0) + (t.distFee || 0)) * 12 * vat;
    return Math.round((perM3 + fixed / m3Year) * 100) / 100;
  };
  const at = (list, key) => { let cur = null; for (const x of list) if (x.from <= key) cur = x; return cur; };
  const dates = [...new Set([...tariffs, ...advances].map((x) => x.from))].sort();
  const out = [];
  for (const from of dates) {
    const t = at(tariffs, from) || tariffs[0];
    const a = at(advances, from);
    const p = {
      id: uid(), from,
      price: t ? allIn(t) : DEFAULT_PERIODS[0].price,
      advance: a ? Number(a.amount) : null,
      approx: t ? !!t.approx : true,
    };
    const prev = out.at(-1);
    if (prev && prev.price === p.price && prev.advance === p.advance && prev.approx === p.approx) continue;
    out.push(p);
  }
  return out;
}

// Roční spotřeba podle odečtů (aspoň za ~11 měsíců), jinak běžná hodnota.
function yearlyM3(readings) {
  const R = (Array.isArray(readings) ? readings : []).filter((r) => Number.isFinite(r?.t) && Number.isFinite(r?.v)).sort((a, b) => a.t - b.t);
  if (R.length >= 2) {
    const days = (R.at(-1).t - R[0].t) / 86400000;
    const dv = R.at(-1).v - R[0].v;
    if (days >= 330 && dv > 0) return (dv / days) * 365;
  }
  return TYPICAL_M3_YEAR;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      const out = merge(defaults(), saved);
      if (saved.version !== DATA_VERSION) localStorage.setItem(KEY, JSON.stringify(out)); // převedená data hned uložit
      return out;
    }
  } catch (e) {
    console.error('Načtení dat selhalo', e);
  }
  return defaults();
}

export const state = load();

export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.error('Uložení dat selhalo', e);
  }
}

// Nahradí celý stav (obnova ze zálohy, smazání dat).
export function replaceState(data) {
  const next = merge(defaults(), data);
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, next);
  save();
}

// Požádá prohlížeč, aby data nemazal při nedostatku místa.
export function requestPersistence() {
  try { navigator.storage?.persist?.(); } catch { /* nic */ }
}
