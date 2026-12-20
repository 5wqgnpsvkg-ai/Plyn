// Výpočty: rozpočítání spotřeby mezi odečty do jednotlivých dnů podle teplot, ceny, zálohy, srovnání.
import {
  DAY, sum, dkey, parseKey, addDays, addMonths, startOfDay, daysInMonth, mondayOf, monthStart, todayKey,
} from './util.js';
import { HDD_BASE, HDD_LIMIT } from './data.js';

// Denostupně jednoho dne.
export const hdd = (t) => (t == null || t >= HDD_LIMIT ? 0 : HDD_BASE - t);

export const sortedReadings = (state) => [...state.readings].sort((a, b) => a.t - b.t);

// Rozdělí úsek [t0, t1] na kalendářní dny: [{ key, frac }], frac = jaká část dne do úseku patří.
function splitDays(t0, t1) {
  const out = [];
  for (let d = startOfDay(t0); d.getTime() < t1; d = addDays(d, 1)) {
    const n = addDays(d, 1);
    const a = Math.max(t0, d.getTime());
    const b = Math.min(t1, n.getTime());
    if (b > a) out.push({ key: dkey(d), frac: (b - a) / (n.getTime() - d.getTime()) });
  }
  return out;
}

// Model domácnosti: denní spotřeba = base (teplá voda a vaření) + heat × denostupně (topení).
// Odhad metodou nejmenších čtverců přes všechny úseky mezi odečty, které mají teploty.
export function fitModel(intervals, temps) {
  let sDD = 0, sDH = 0, sHH = 0, sVD = 0, sVH = 0, n = 0, totalV = 0, totalD = 0;
  for (const it of intervals) {
    totalV += it.dv;
    totalD += it.len;
    let D = 0, H = 0, ok = true;
    for (const x of it.days) {
      const t = temps[x.key];
      if (t == null) { ok = false; break; }
      D += x.frac;
      H += x.frac * hdd(t);
    }
    if (!ok || D <= 0) continue;
    const w = 1 / D; // delší úseky by jinak přebily kratší
    sDD += w * D * D; sDH += w * D * H; sHH += w * H * H;
    sVD += w * it.dv * D; sVH += w * it.dv * H;
    n++;
  }
  const avg = totalD > 0 ? totalV / totalD : 0;
  const det = sDD * sHH - sDH * sDH;
  if (n < 3 || sHH <= 0 || Math.abs(det) < 1e-9) return { base: avg, heat: 0, fitted: false, n };
  let base = (sVD * sHH - sVH * sDH) / det;
  let heat = (sDD * sVH - sDH * sVD) / det;
  if (heat < 0) { heat = 0; base = sVD / sDD; }
  if (base < 0) { base = 0; heat = sVH / sHH; }
  return { base, heat, fitted: true, n };
}

// Rozpočítá spotřebu jednoho úseku mezi odečty do dnů.
function allocate(it, model, temps, daily) {
  const allT = it.days.every((x) => temps[x.key] != null);
  const sumFrac = sum(it.days, (x) => x.frac);
  const parts = it.days.map((x) => {
    const b = x.frac * model.base;
    const h = allT ? x.frac * model.heat * hdd(temps[x.key]) : 0;
    return { x, b, h, w: allT ? b + h : 0 };
  });
  const sw = sum(parts, (p) => p.w);
  for (const p of parts) {
    let m3, base, heat;
    if (sw > 0) {
      const k = it.dv / sw;
      m3 = p.w * k; base = p.b * k; heat = p.h * k;
    } else {
      m3 = sumFrac > 0 ? (it.dv * p.x.frac) / sumFrac : 0;
      base = Math.min(m3, p.x.frac * model.base);
      heat = m3 - base;
    }
    const cur = daily.get(p.x.key) || { m3: 0, base: 0, heat: 0, cov: 0, span: 0 };
    cur.m3 += m3; cur.base += base; cur.heat += heat;
    cur.cov = Math.min(1, cur.cov + p.x.frac);
    cur.span = Math.max(cur.span, it.len);
    daily.set(p.x.key, cur);
  }
}

// Průměrná teplota pro každý den v roce (MM-DD) z dostupných let.
function climatology(temps) {
  const acc = new Map();
  for (const [k, t] of Object.entries(temps)) {
    if (t == null) continue;
    const md = k.slice(5);
    const a = acc.get(md) || [0, 0];
    a[0] += t; a[1]++;
    acc.set(md, a);
  }
  const out = new Map();
  for (const [md, [s, n]] of acc) out.set(md, s / n);
  return out;
}

// Hlavní rozbor, počítá se jednou při každém vykreslení.
export function analyze(state, now = Date.now()) {
  const R = sortedReadings(state);
  const temps = state.weather?.days || {};
  const tariffs = [...state.tariffs].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  const intervals = [];
  for (let i = 1; i < R.length; i++) {
    const a = R[i - 1], b = R[i];
    if (b.t <= a.t) continue;
    const dv = b.v - a.v;
    intervals.push({ a, b, dv, len: (b.t - a.t) / DAY, days: splitDays(a.t, b.t), bad: dv < 0 });
  }
  const good = intervals.filter((x) => !x.bad);
  const model = fitModel(good, temps);
  const daily = new Map();
  for (const it of good) allocate(it, model, temps, daily);
  return {
    R, temps, tariffs, intervals, model, daily, now,
    clim: climatology(temps),
    first: R[0]?.t ?? null,
    last: R.at(-1)?.t ?? null,
  };
}

// Ceník platný v daný den (poslední s datem „od“ ≤ den; před prvním platí ten první).
export function tariffFor(A, key) {
  let cur = A.tariffs[0];
  for (const t of A.tariffs) if (t.from <= key) cur = t;
  return cur;
}

// Cena za m³ bez stálých platů, s DPH.
export const pricePerM3 = (t) => (t.kwh / 1000) * (t.commodity + t.dist) * (1 + t.vat / 100);
export const fixedPerMonth = (t) => (t.commodityFee + t.distFee) * (1 + t.vat / 100);

// Očekávaná spotřeba dne podle modelu (pro dny bez odečtu).
export function expected(A, key) {
  const t = A.temps[key] ?? A.clim.get(key.slice(5));
  const { base, heat, fitted } = A.model;
  if (fitted && t != null) {
    const h = heat * hdd(t);
    return { m3: base + h, base, heat: h };
  }
  const ly = A.daily.get(dkey(addDays(parseKey(key), -364)));
  if (ly && ly.cov > 0.99) return { m3: ly.m3, base: ly.base, heat: ly.heat };
  return { m3: base, base, heat: 0 };
}

// Součty za období [from, to). S estimate doplní dny bez odečtů odhadem (nejvýš do času until).
export function aggregate(A, from, to, opt = {}) {
  const r = {
    m3: 0, base: 0, heat: 0, mwh: 0, variable: 0, fixed: 0, cost: 0,
    days: 0, cov: 0, est: 0, estM3: 0, hdd: 0, tSum: 0, tN: 0, maxSpan: 0,
  };
  for (let d = from; d < to; d = addDays(d, 1)) {
    const key = dkey(d);
    const dEnd = addDays(d, 1).getTime();
    r.days++;
    const t = A.temps[key];
    if (t != null) { r.tSum += t; r.tN++; r.hdd += hdd(t); }
    const tar = tariffFor(A, key);
    const perM3 = pricePerM3(tar);
    const fixedDay = fixedPerMonth(tar) / daysInMonth(d);
    const x = A.daily.get(key);
    let cov = 0;
    if (x) {
      cov = x.cov;
      r.m3 += x.m3; r.base += x.base; r.heat += x.heat;
      r.mwh += (x.m3 * tar.kwh) / 1000;
      r.variable += x.m3 * perM3;
      r.fixed += fixedDay * x.cov;
      r.cov += x.cov;
      r.maxSpan = Math.max(r.maxSpan, x.span);
    }
    if (opt.estimate && cov < 0.999) {
      let frac = 1 - cov;
      if (opt.until != null) {
        if (opt.until <= d.getTime()) frac = 0;
        else if (opt.until < dEnd) frac = Math.max(0, Math.min(frac, (opt.until - d.getTime()) / (dEnd - d.getTime()) - cov));
      }
      if (frac > 0) {
        const e = expected(A, key);
        r.m3 += e.m3 * frac; r.base += e.base * frac; r.heat += e.heat * frac;
        r.estM3 += e.m3 * frac;
        r.mwh += (e.m3 * frac * tar.kwh) / 1000;
        r.variable += e.m3 * frac * perM3;
        r.fixed += fixedDay * frac;
        r.est += frac;
      }
    }
  }
  r.cost = r.variable + r.fixed;
  r.tAvg = r.tN ? r.tSum / r.tN : null;
  r.complete = r.cov >= r.days - 0.02;
  return r;
}

// ---------- období pro grafy ----------
export function weeks(A) {
  if (!A.first) return [];
  const out = [];
  const end = mondayOf(startOfDay(A.last));
  for (let w = mondayOf(startOfDay(A.first)); w <= end; w = addDays(w, 7)) {
    const to = addDays(w, 7);
    out.push({ key: dkey(w), from: w, to, ...aggregate(A, w, to) });
  }
  return out;
}

export function months(A) {
  if (!A.first) return [];
  const out = [];
  const end = monthStart(new Date(A.last));
  for (let m = monthStart(new Date(A.first)); m <= end; m = addMonths(m, 1)) {
    const to = addMonths(m, 1);
    out.push({ key: dkey(m), from: m, to, ...aggregate(A, m, to) });
  }
  return out;
}

export function years(A) {
  if (!A.first) return [];
  const out = [];
  const y1 = new Date(A.last).getFullYear();
  for (let y = new Date(A.first).getFullYear(); y <= y1; y++) {
    const from = new Date(y, 0, 1), to = new Date(y + 1, 0, 1);
    out.push({ key: String(y), from, to, ...aggregate(A, from, to) });
  }
  return out;
}

// Stejné období před rokem (týden o 52 týdnů zpět, aby seděly dny v týdnu).
export function yearBefore(A, p, kind) {
  const from = kind === 'week' ? addDays(p.from, -364) : new Date(p.from.getFullYear() - 1, p.from.getMonth(), p.from.getDate());
  const to = kind === 'week' ? addDays(p.to, -364) : new Date(p.to.getFullYear() - 1, p.to.getMonth(), p.to.getDate());
  const r = aggregate(A, from, to);
  return r.complete ? r : null;
}

// Poslední celý týden (po–ne) pokrytý odečty.
export function lastFullWeek(A) {
  const ws = weeks(A);
  for (let i = ws.length - 1; i >= 0; i--) if (ws[i].complete) return ws[i];
  return null;
}

// Topení na jeden denostupeň v letošní topné sezóně (od 1. 9.) proti stejnému úseku loni.
// Tím se odfiltruje, jak studená zima byla.
export function heatingEfficiency(A) {
  if (!A.last) return null;
  const end = startOfDay(A.last);
  const ss = end.getMonth() >= 8 ? new Date(end.getFullYear(), 8, 1) : new Date(end.getFullYear() - 1, 8, 1);
  const calc = (from, to) => {
    let heat = 0, h = 0, days = 0;
    for (let d = from; d < to; d = addDays(d, 1)) {
      const key = dkey(d);
      const x = A.daily.get(key);
      const t = A.temps[key];
      if (!x || x.cov < 0.99 || t == null) continue;
      heat += x.heat; h += hdd(t); days++;
    }
    return { heat, hdd: h, days, rate: h > 40 ? heat / h : null };
  };
  const back = (d) => new Date(d.getFullYear() - 1, d.getMonth(), d.getDate());
  const cur = calc(ss, end);
  const prev = calc(back(ss), back(end));
  return { cur, prev, seasonStart: ss, change: cur.rate && prev.rate ? cur.rate / prev.rate - 1 : null };
}

// ---------- zálohy a vyúčtování ----------
export function billing(A, state, now = Date.now()) {
  const b = state.billing || {};
  if (!b.start || !state.advances.length) return null;
  const yearOn = (d, n) => new Date(d.getFullYear() + n, d.getMonth(), d.getDate());
  const today = startOfDay(now);
  let start = parseKey(b.start);
  let end = yearOn(start, 1);
  while (end <= today) { start = end; end = yearOn(start, 1); }

  const adv = [...state.advances].sort((x, y) => (x.from < y.from ? -1 : 1));
  const amountAt = (key) => { let a = 0; for (const x of adv) if (x.from <= key) a = x.amount; return a; };
  const payDay = Math.min(28, Math.max(1, Math.round(b.payDay || 15)));
  const pays = [];
  for (let m = monthStart(start); m < end; m = addMonths(m, 1)) {
    const d = new Date(m.getFullYear(), m.getMonth(), payDay);
    if (d <= start || d > end) continue;
    pays.push({ date: d, amount: amountAt(dkey(d)) });
  }
  const paidNow = sum(pays.filter((p) => p.date <= today), (p) => p.amount);
  const paidEnd = sum(pays, (p) => p.amount);
  const costNow = aggregate(A, start, addDays(today, 1), { estimate: true, until: now });
  const costEnd = aggregate(A, start, end, { estimate: true });
  const remaining = pays.filter((p) => p.date > today).length;
  const balanceNow = paidNow - costNow.cost;
  const balanceEnd = paidEnd - costEnd.cost;

  let advice = null;
  if (remaining > 0 && paidEnd > 0) {
    const perMonth = -balanceEnd / remaining;
    if (balanceEnd < -Math.max(500, 0.08 * paidEnd)) advice = { kind: 'up', perMonth: Math.ceil(perMonth / 50) * 50 };
    else if (balanceEnd > Math.max(1000, 0.15 * paidEnd)) advice = { kind: 'down', perMonth: Math.floor(-perMonth / 50) * 50 };
  }
  return {
    start, end, pays, payDay, paidNow, paidEnd, costNow, costEnd, remaining, balanceNow, balanceEnd, advice,
    monthly: amountAt(todayKey()),
    measured: costNow.days ? costNow.cov / costNow.days : 0,
  };
}

// Průměrná cena za m³ včetně stálých platů za posledních 365 dní s odečty.
export function avgPrice(A) {
  if (!A.last) return null;
  const to = startOfDay(A.last);
  const r = aggregate(A, addDays(to, -365), to);
  return r.m3 > 5 ? { perM3: r.cost / r.m3, ...r } : null;
}
