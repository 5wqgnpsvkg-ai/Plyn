// Drobné pomocné funkce: data, čísla, formátování.

export const DAY = 86400000;
export const pad = (n) => String(n).padStart(2, '0');
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const parseNum = (v) => {
  const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + f(x), 0);

// ---------- data (vždy místní čas telefonu) ----------
export const dkey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, 1);
export const startOfDay = (ts) => { const d = new Date(ts); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
export const daysInMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
export const mondayOf = (d) => addDays(d, -((d.getDay() + 6) % 7));
export const monthStart = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
export const todayKey = () => dkey(new Date());
// Hodnota pro <input type="datetime-local">
export const toLocalInput = (ts) => { const d = new Date(ts); return `${dkey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const fromLocalInput = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(s || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
};

const MONTHS = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
const MONTHS_SHORT = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
export const monthName = (d) => MONTHS[d.getMonth()];
export const monthShort = (d) => MONTHS_SHORT[d.getMonth()];
export const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export const fmtDate = (ts) => new Date(ts).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });
export const fmtDateShort = (d) => `${d.getDate()}. ${d.getMonth() + 1}.`;
export const fmtDayTime = (ts) => {
  const d = new Date(ts);
  return `${d.toLocaleDateString('cs-CZ', { weekday: 'short', day: 'numeric', month: 'numeric', year: 'numeric' })} ${d.getHours()}:${pad(d.getMinutes())}`;
};
export function fmtAgo(ts) {
  const days = Math.round((startOfDay(Date.now()) - startOfDay(ts)) / DAY);
  if (days <= 0) return 'dnes';
  if (days === 1) return 'včera';
  return `před ${days} ${plural(days, 'dnem', 'dny', 'dny')}`;
}
export const plural = (n, one, few, many) => (n === 1 ? one : n >= 2 && n <= 4 ? few : many);

// ---------- čísla ----------
const nfCache = new Map();
export function nf(dec) {
  if (!nfCache.has(dec)) nfCache.set(dec, new Intl.NumberFormat('cs-CZ', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
  return nfCache.get(dec);
}
export const fmtNum = (v, dec = 0) => nf(dec).format(v);
export const fmtM3 = (v, dec = 1) => `${nf(dec).format(v)} m³`;
export const fmtKc = (v) => `${nf(0).format(Math.round(v))} Kč`;
export const fmtSigned = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${nf(0).format(Math.abs(Math.round(v)))} Kč`;
export const fmtTemp = (t) => (t == null ? '–' : `${nf(1).format(t)} °C`);
export const fmtPct = (r) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${nf(0).format(Math.abs(Math.round(r * 100)))} %`;
// Stav plynoměru: 5 celých míst a 3 desetinná, jako na číselníku.
export const meterDigits = (v) => {
  const total = Math.round(v * 1000);
  return String(Math.floor(total / 1000)).padStart(5, '0') + String(total % 1000).padStart(3, '0');
};
export const fmtMeter = (v) => `${nf(3).format(v)} m³`;
