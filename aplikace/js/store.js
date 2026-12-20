// Stav aplikace a jeho uložení v telefonu (localStorage). Fotky jsou zvlášť v IndexedDB (photos.js).
import { DEFAULT_TARIFFS } from './data.js';

export const KEY = 'plyn:v1';
export const DATA_VERSION = 1;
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
    tariffs: clone(DEFAULT_TARIFFS), // ceníky s datem platnosti
    advances: [], // zálohy { id, from: 'YYYY-MM-DD', amount: Kč/měsíc s DPH }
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
  if (!Array.isArray(out.tariffs) || !out.tariffs.length) out.tariffs = clone(DEFAULT_TARIFFS);
  return out;
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return merge(defaults(), JSON.parse(raw));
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
