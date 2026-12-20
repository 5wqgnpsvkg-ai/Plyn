// Uživatelské rozhraní aplikace Plyn.
import { state, save, replaceState, requestPersistence } from './store.js';
import {
  DAY, pad, uid, esc, parseNum, sum, dkey, parseKey, addDays, addMonths, startOfDay, monthStart, todayKey,
  toLocalInput, fromLocalInput, monthName, monthShort, cap, fmtDate, fmtDateShort, fmtDayTime, fmtAgo, plural,
  fmtNum, fmtM3, fmtKc, fmtSigned, fmtTemp, fmtPct, meterDigits, fmtMeter,
} from './util.js';
import {
  analyze, aggregate, weeks, months, years, yearBefore, lastFullWeek, heatingEfficiency, billing, avgPrice,
  tariffFor, pricePerM3, fixedPerMonth, expected, hdd,
} from './calc.js';
import { searchPlace, updateWeather } from './weather.js';
import {
  preparePhoto, putPhoto, getPhoto, delPhoto, photoUrl, forgetUrl, clearPhotos, blobToDataUrl, dataUrlToBlob,
} from './photos.js';
import { barChart, chartLegend } from './charts.js';

export const APP_VERSION = '0.1.1';

const ui = {
  tab: 'home',
  view: 'tabs', // 'tabs' | 'entry'
  sheet: null, // { kind, ... }
  entry: null, // rozepsaný odečet
  queue: null, // fotky k projití [{ blob, date, source }]
  qi: 0,
  qSaved: 0,
  statsKind: 'week',
  statsUnit: 'm3',
  statsSel: null,
  update: null,
  placeResults: null,
  placeBusy: false,
  weatherBusy: false,
  weatherError: null,
  busy: null, // text při zpracování fotek
};

let A = analyze(state); // rozbor dat, přepočítá se při každém vykreslení

// ---------- pomocné ----------
const $ = (s, r = document) => r.querySelector(s);

let toastTimer = null;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  home: svg('<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5"/>'),
  list: svg('<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
  chart: svg('<path d="M4 20h16M7 16v-5M12 16V7M17 16v-8"/>'),
  coin: svg('<path d="M6 3.5h12v17l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5-2 1.5z"/><path d="M9 8h6M9 11.5h6M9 15h3.5"/>'),
  sliders: svg('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
  pencil: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  camera: svg('<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>'),
  image: svg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8 8.5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  left: svg('<path d="M15 5l-7 7 7 7"/>'),
  right: svg('<path d="M9 5l7 7-7 7"/>'),
  trash: svg('<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>'),
  alert: svg('<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 10v4.5M12 17.5h.01"/>'),
  info: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>'),
  refresh: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4"/>'),
  calendar: svg('<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>'),
  temp: svg('<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>'),
};

const header = (title, sub) => `<header class="top"><h1>${esc(title)}</h1>${sub ? `<div class="sub">${sub}</div>` : ''}</header>`;
const readingsWord = (n) => plural(n, 'odečet', 'odečty', 'odečtů');
function fmtSpan(ms) {
  const h = ms / 3600000;
  if (h < 36) return `${Math.round(h)} h`;
  const d = Math.round(h / 24);
  return `${d} ${plural(d, 'den', 'dny', 'dní')}`;
}
const noteBox = (text, icon = I.alert) => `<div class="note">${icon}<span>${text}</span></div>`;

// Očekávaná spotřeba mezi dvěma časy podle modelu (pro kontrolu a nápovědu při zápisu).
function estimateBetween(t0, t1) {
  let m3 = 0;
  for (let d = startOfDay(t0); d.getTime() < t1; d = addDays(d, 1)) {
    const n = addDays(d, 1).getTime();
    const frac = (Math.min(t1, n) - Math.max(t0, d.getTime())) / (n - d.getTime());
    if (frac > 0) m3 += expected(A, dkey(d)).m3 * frac;
  }
  return m3;
}

// ---------- vykreslení ----------
function render() {
  A = analyze(state);
  $('#app').innerHTML = ui.view === 'entry' && ui.entry ? viewEntry() : viewTabs();
  $('#sheet').innerHTML = ui.sheet ? `<div class="sheet-bg" data-a="closeSheet"><div class="sheet" data-a="noop" role="dialog"><div class="grab"></div>${sheetHtml()}</div></div>` : '';
  document.body.classList.toggle('noscroll', !!ui.sheet);
  afterRender();
}

function afterRender() {
  document.querySelectorAll('img[data-photo]').forEach(async (img) => {
    try {
      const u = await photoUrl(img.dataset.photo);
      if (u) img.src = u;
      else img.closest('figure, .photo-box')?.classList.add('missing');
    } catch { /* fotka chybí */ }
  });
  const sc = $('.chart-scroll');
  if (sc) sc.scrollLeft = Math.max(0, Number(sc.dataset.selx) - sc.clientWidth / 2 + 13);
}

function viewTabs() {
  const views = { home: viewHome, readings: viewReadings, stats: viewStats, prices: viewPrices, settings: viewSettings };
  const tab = (id, label, icon) => `<button class="${ui.tab === id ? 'on' : ''}" data-a="nav" data-tab="${id}">${icon}<span>${label}</span></button>`;
  return `<div class="page">${views[ui.tab]()}</div>
  <nav class="tabbar">${tab('home', 'Domů', I.home)}${tab('readings', 'Odečty', I.list)}${tab('stats', 'Přehled', I.chart)}${tab('prices', 'Ceny', I.coin)}${tab('settings', 'Nastavení', I.sliders)}</nav>`;
}

// ---------- Domů ----------
function viewHome() {
  const now = Date.now();
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const tNow = A.temps[todayKey()];
  let h = `<header class="home-top"><span>${cap(new Date(now).toLocaleDateString('cs-CZ', { weekday: 'long', day: 'numeric', month: 'long' }))}</span>
    ${tNow != null ? `<span class="home-temp">${I.temp}${fmtTemp(tNow)}</span>` : ''}</header>`;

  if (ui.update) h += `<section class="card notice"><b>Je tu nová verze aplikace.</b><button class="btn primary" data-a="applyUpdate">Aktualizovat</button></section>`;
  if (isIOS && !standalone && !state.settings.installHintHidden) {
    h += `<section class="card notice"><div><b>Přidej si aplikaci na plochu</b><div class="small muted">V Safari ťukni na <b>Sdílet</b> (čtverec se šipkou) → <b>Přidat na plochu</b>. Pak poběží jako normální aplikace i bez signálu.</div></div><button class="icon-btn" data-a="hideInstall" aria-label="Skrýt">${I.x}</button></section>`;
  }

  // Velké tlačítko na zápis, nad ním připomínka, když je čas na odečet.
  const last = A.R.at(-1);
  const daysSince = last ? Math.round((startOfDay(now) - startOfDay(last.t)) / DAY) : null;
  const isMonday = new Date(now).getDay() === 1;
  let prompt = '';
  if (!last) prompt = 'Zapiš první odečet';
  else if (isMonday && daysSince > 0) prompt = 'Je pondělí, čas na odečet';
  else if (daysSince >= 7) prompt = `Poslední odečet je ${fmtAgo(last.t)}`;
  h += `<section class="cta">
    ${prompt ? `<div class="cta-prompt">${prompt}</div>` : ''}
    <div class="cta-row"><button class="btn primary cta-main" data-a="newEntry">${I.pencil} Zadat odečet</button>
      <button class="btn cta-photo" data-a="pickMany" aria-label="Odečet z fotky">${I.camera}<span>Z fotky</span></button></div>
    ${last
    ? `<button class="last-line" data-a="openReading" data-id="${last.id}"><span class="muted">Naposledy</span> <b>${fmtMeter(last.v)}</b> <span class="muted">· ${fmtDayTime(last.t)}</span></button>`
    : '<p class="small muted center">Opiš stav plynoměru. Klidně i zpětně z fotek v galerii, datum se vezme z fotky. Spotřeba a cena se ukážou od druhého odečtu.</p>'}
  </section>`;

  if (A.R.length >= 2) {
    const tile = (label, value, sub, sub2, attrs) => `<div class="tile tap" role="button" tabindex="0" ${attrs}><span class="eyebrow">${label}</span><b>${value}</b>
      <span class="small muted">${sub}</span>${sub2 ? `<span class="small muted">${sub2}</span>` : ''}</div>`;
    const tiles = [];
    const wk = lastFullWeek(A);
    if (wk) {
      const ly = yearBefore(A, wk, 'week');
      tiles.push(tile('Minulý týden', fmtKc(wk.cost), `${fmtM3(wk.m3)}${wk.tAvg != null ? ` · ${fmtTemp(wk.tAvg)}` : ''}`,
        ly ? `loni ${fmtKc(ly.cost)}${ly.tAvg != null ? ` · ${fmtTemp(ly.tAvg)}` : ''}` : '', `data-a="openWeek" data-k="${wk.key}"`));
    }
    const ms = monthStart(new Date(last.t));
    const m = aggregate(A, ms, addMonths(ms, 1));
    if (m.cov > 0.5) {
      tiles.push(tile(m.complete ? cap(monthName(ms)) : `${cap(monthName(ms))} zatím`, fmtKc(m.cost), fmtM3(m.m3),
        m.complete ? '' : `do ${fmtDateShort(new Date(last.t))}`, `data-a="openMonth" data-k="${dkey(ms)}"`));
    }
    if (tiles.length) h += `<div class="tiles">${tiles.join('')}</div>`;
  }

  const B = billing(A, state, now);
  if (B) {
    const word = (v) => (v >= 0 ? 'přeplatek' : 'nedoplatek');
    let advice = '';
    if (B.advice?.kind === 'up') advice = noteBox(`Zálohy nejspíš nebudou stačit. Zvyš zálohu asi o ${fmtKc(B.advice.perMonth)} měsíčně.`);
    else if (B.advice?.kind === 'down') advice = noteBox(`Platíš víc, než protopíš. Zálohu si můžeš snížit asi o ${fmtKc(B.advice.perMonth)} měsíčně.`, I.info);
    h += `<div class="tile wide tap" role="button" tabindex="0" data-a="nav" data-tab="prices"><span class="eyebrow">Zálohy</span>
      <span class="tile-split"><b class="${B.balanceNow >= 0 ? '' : 'neg'}">${fmtSigned(B.balanceNow)}</b><span class="small muted">${word(B.balanceNow)} ke dnešku</span></span>
      <span class="small">K vyúčtování ${fmtDate(addDays(B.end, -1))} odhadem <b class="inline ${B.balanceEnd >= 0 ? '' : 'neg'}">${fmtSigned(B.balanceEnd)}</b></span>${advice}</div>`;
  } else if (A.R.length) {
    h += `<div class="tile wide tap" role="button" tabindex="0" data-a="nav" data-tab="prices"><span class="eyebrow">Zálohy</span>
      <span class="small muted">Zadej v Cenách výši záloh a uvidíš, jestli ti vyjde přeplatek, nebo nedoplatek.</span></div>`;
  }

  if (A.R.length >= 2) {
    const ws = weeks(A).slice(-12);
    const bars = ws.map((p, i) => ({ key: p.key, label: barLabel(p, 'week', i), a: p.heat, b: p.base, t: p.tAvg, partial: !p.complete }));
    h += `<section class="card chart-card mini" data-a="openStats"><div class="split mini-head"><span class="eyebrow">Posledních 12 týdnů</span><span class="small muted">Přehled ${I.right}</span></div>
      ${barChart(bars, { height: 130, interactive: false })}${chartLegend(bars.some((b) => b.t != null))}</section>`;
  }
  return h + setupHints();
}

function billingCard(B) {
  const word = (v) => (v >= 0 ? 'přeplatek' : 'nedoplatek');
  let advice = '';
  if (B.advice?.kind === 'up') advice = noteBox(`Zálohy nejspíš nebudou stačit. Abys na konci nedoplácel, zvyš zálohu asi o ${fmtKc(B.advice.perMonth)} měsíčně.`);
  else if (B.advice?.kind === 'down') advice = noteBox(`Platíš víc, než protopíš. Zálohu si můžeš snížit asi o ${fmtKc(B.advice.perMonth)} měsíčně.`, I.info);
  return `<section class="card"><div class="eyebrow">Zálohy</div>
    <div class="big ${B.balanceNow >= 0 ? '' : 'neg'}">${fmtSigned(B.balanceNow)}</div>
    <div class="small muted">${word(B.balanceNow)} ke dnešku · zaplaceno ${fmtKc(B.paidNow)}, plyn ${fmtKc(B.costNow.cost)}</div>
    <div class="small mt">K vyúčtování ${fmtDate(addDays(B.end, -1))} odhadem <b class="${B.balanceEnd >= 0 ? '' : 'neg'}">${fmtSigned(B.balanceEnd)}</b> (${word(B.balanceEnd)})</div>
    ${B.measured < 0.6 ? '<div class="small muted">Velká část období je zatím jen odhad, odečtů je málo.</div>' : ''}${advice}</section>`;
}

function setupHints() {
  let h = '';
  if (!state.place) {
    h += `<section class="card notice"><div><b>Nastav obec pro teploty</b><div class="small muted">Aplikace pak rozpozná, kolik jde na topení a kolik na vodu a vaření, a porovná zimy mezi sebou.</div></div>
      <button class="btn sm" data-a="nav" data-tab="settings">Nastavit</button></section>`;
  }
  if (tariffFor(A, todayKey())?.approx) {
    h += `<p class="small muted center">Cena platná teď je jen odhad. Až budeš znát přesnou, uprav ji v <a href="#" data-a="nav" data-tab="prices">Cenách</a>.</p>`;
  }
  return h;
}

// ---------- Odečty ----------
function viewReadings() {
  const n = A.R.length;
  let h = header('Odečty', n ? `${n} ${readingsWord(n)}` : '');
  h += `<div class="row2"><button class="btn primary" data-a="newEntry">${I.pencil} Nový odečet</button><button class="btn" data-a="pickMany">${I.image} Z fotek</button></div>
    <p class="small muted">„Z fotek“ umí vybrat víc fotek najednou. Aplikace je projde jednu po druhé a datum vezme z každé fotky.</p>`;
  if (!n) return h;
  let month = '';
  for (let i = n - 1; i >= 0; i--) {
    const r = A.R[i];
    const prev = A.R[i - 1];
    const d = new Date(r.t);
    const mk = `${d.getFullYear()}-${d.getMonth()}`;
    if (mk !== month) {
      month = mk;
      h += `<div class="label">${cap(monthName(d))} ${d.getFullYear()}</div>`;
    }
    const dv = prev ? r.v - prev.v : null;
    h += `<button class="hist${dv != null && dv < 0 ? ' bad' : ''}" data-a="openReading" data-id="${r.id}">
      <span class="grow"><b>${fmtMeter(r.v)}</b><span class="small muted block">${fmtDayTime(r.t)}</span></span>
      <span class="hist-r">${dv == null ? '<span class="small muted">první</span>' : `<b>${dv < 0 ? '' : '+'}${fmtNum(dv, 2)} m³</b><span class="small muted block">za ${fmtSpan(r.t - prev.t)}</span>`}</span>
      ${r.photo ? I.camera : ''}${I.right}</button>`;
  }
  return h;
}

// ---------- zápis odečtu ----------
function neighbors(e) {
  let prev = null, next = null;
  for (const r of A.R) {
    if (r.id === e.id) continue;
    if (r.t < e.t) prev = r;
    else if (r.t > e.t && !next) next = r;
  }
  return { prev, next };
}

function entryCheck(e) {
  const bad = (msg) => ({ ok: false, msg, html: noteBox(esc(msg)) });
  if (!e.t || Number.isNaN(e.t)) return bad('Vyber datum a čas odečtu.');
  if (e.t > Date.now() + 10 * 60000) return bad('Datum je v budoucnosti.');
  if (state.readings.some((r) => r.id !== e.id && Math.abs(r.t - e.t) < 60000)) return bad('Na tenhle čas už odečet je.');
  const { prev, next } = neighbors(e);
  const d = e.digits;
  if (d.length < 5) {
    return {
      ok: false,
      msg: 'Opiš aspoň pět černých číslic.',
      html: prev ? `<div class="small muted">Předchozí odečet: ${fmtMeter(prev.v)}, ${fmtDayTime(prev.t)}</div>` : '<div class="small muted">Tohle bude první odečet.</div>',
    };
  }
  const v = parseInt(d.slice(0, 5), 10) + parseInt(d.slice(5).padEnd(3, '0'), 10) / 1000;
  if (prev && v < prev.v - 1e-9) return bad(`Stav je menší než předchozí odečet (${fmtMeter(prev.v)}, ${fmtDate(prev.t)}). Zkontroluj číslice nebo datum.`);
  if (next && v > next.v + 1e-9) return bad(`Stav je vyšší než následující odečet (${fmtMeter(next.v)}, ${fmtDate(next.t)}). Zkontroluj číslice nebo datum.`);
  let html = '';
  if (prev) {
    const dv = v - prev.v;
    const exp = estimateBetween(prev.t, e.t);
    const tar = tariffFor(A, dkey(new Date(e.t)));
    html += `<div class="info-line"><span>Od předchozího odečtu (${fmtSpan(e.t - prev.t)})</span><b>${fmtM3(dv, 2)}</b></div>
      <div class="info-line"><span>Cena plynu bez stálých plateb</span><b>≈ ${fmtKc(dv * pricePerM3(tar))}</b></div>`;
    if (exp > 0.5 && dv > exp * 2.5 + 1) html += noteBox('Spotřeba vychází mnohem vyšší než obvykle. Zkontroluj číslice.');
    else if (A.model.fitted && exp > 3 && dv < exp * 0.3) html += noteBox('Spotřeba vychází mnohem nižší než obvykle. Zkontroluj číslice.');
  } else {
    html += '<div class="small muted">Tohle bude první odečet. Spotřeba se ukáže od druhého.</div>';
  }
  if (d.length < 8) html += '<div class="small muted">Chybí červené číslice, počítám s nulami.</div>';
  return { ok: true, v, html };
}

function ghostDigits(e) {
  const { prev } = neighbors(e);
  if (!prev || !(e.t > prev.t)) return '';
  return meterDigits(prev.v + Math.max(0, estimateBetween(prev.t, e.t))).slice(0, 5);
}

function digitBoxes(e) {
  const ghost = ghostDigits(e);
  let h = '';
  for (let i = 0; i < 8; i++) {
    if (i === 5) h += '<span class="comma">,</span>';
    const typed = e.digits[i];
    const ch = typed ?? (ghost[i] || '');
    h += `<span class="d${i >= 5 ? ' red' : ''}${typed == null ? ' ghost' : ''}${i === e.digits.length ? ' cur' : ''}">${ch}</span>`;
  }
  return h;
}

function dateSourceNote(e) {
  if (e.dateSource === 'foto') return 'Datum a čas jsou z fotky.';
  if (e.dateSource === 'soubor') return 'Datum je z údajů souboru, zkontroluj ho.';
  if (e.dateSource === 'now') return 'Předvyplněno na teď. Ťukni a vyber jiné, pokud odečet nezapisuješ hned.';
  return '';
}

function viewEntry() {
  const e = ui.entry;
  const q = ui.queue;
  const title = q ? `Fotka ${ui.qi + 1} z ${q.length}` : e.id ? 'Úprava odečtu' : 'Nový odečet';
  const hasPhoto = e.photoUrl || (e.photoId && !e.photoRemoved);
  const chk = entryCheck(e);
  const photo = hasPhoto
    ? `<div class="photo-box" data-a="zoomPhoto"><img ${e.photoUrl ? `src="${e.photoUrl}"` : `data-photo="${e.photoId}"`} alt="Fotka plynoměru"></div>
       <div class="photo-tools"><span class="small muted">Ťukni na fotku pro přiblížení</span>
       <span><button class="btn sm" data-a="pickOne">Jiná</button> <button class="btn sm" data-a="removePhoto">Odebrat</button></span></div>`
    : `<button class="btn photo-add" data-a="pickOne">${I.camera} Přidat fotku (nepovinné)</button>`;
  return `<div class="bar-top"><button class="back" data-a="cancelEntry">${I.left} ${q ? 'Konec' : 'Zpět'}</button><b>${title}</b><span class="spacer"></span></div>
  <div class="entry">
    ${photo}
    <label class="field mt"><span>Datum a čas odečtu</span>
      <input class="inp" type="datetime-local" id="entryTime" value="${toLocalInput(e.t)}"></label>
    <div class="small muted" id="dateSrc">${dateSourceNote(e)}</div>
    <div class="label">Stav plynoměru</div>
    <div class="meter">
      <div class="meter-boxes">${digitBoxes(e)}</div><span class="meter-unit">m³</span>
      <input id="digits" class="meter-input" type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="8" value="${esc(e.digits)}" aria-label="Stav plynoměru, osm číslic">
    </div>
    <div class="small muted">Černé číslice jsou celé m³, červené desetinné. Opiš všech 8 včetně nul na začátku.</div>
    <div id="entryInfo" class="entry-info">${chk.html}</div>
  </div>
  <div class="bar-nav">${q ? '<button class="btn" data-a="skipQueue">Přeskočit</button>' : ''}
    <button class="btn primary" data-a="saveEntry">${I.check} ${q && ui.qi < q.length - 1 ? 'Uložit a další' : 'Uložit'}</button></div>`;
}

function refreshEntryDom() {
  const e = ui.entry;
  if (!e) return;
  const boxes = $('.meter-boxes');
  if (boxes) boxes.innerHTML = digitBoxes(e);
  const info = $('#entryInfo');
  if (info) info.innerHTML = entryCheck(e).html;
  const src = $('#dateSrc');
  if (src) src.textContent = dateSourceNote(e);
}

function openEntry(opts = {}) {
  if (ui.entry?.photoUrl) URL.revokeObjectURL(ui.entry.photoUrl);
  ui.entry = {
    id: null, t: Date.now(), digits: '', dateSource: 'now',
    photoId: null, photoBlob: null, photoUrl: null, photoRemoved: false, touched: false,
    ...opts,
  };
  ui.view = 'entry';
  ui.sheet = null;
  render();
  window.scrollTo(0, 0);
}

function editReading(id) {
  const r = state.readings.find((x) => x.id === id);
  if (!r) return;
  openEntry({ id: r.id, t: r.t, digits: meterDigits(r.v), dateSource: null, photoId: r.photo || null, touched: true });
}

function closeEntry() {
  if (ui.entry?.photoUrl) URL.revokeObjectURL(ui.entry.photoUrl);
  ui.entry = null;
  ui.view = 'tabs';
  render();
}

async function saveEntry() {
  const e = ui.entry;
  const chk = entryCheck(e);
  if (!chk.ok) { toast(chk.msg); return; }
  try {
    let photo = e.photoRemoved ? null : e.photoId;
    if (e.photoBlob) {
      photo = uid();
      await putPhoto(photo, e.photoBlob);
    }
    if (e.photoId && photo !== e.photoId) {
      await delPhoto(e.photoId);
      forgetUrl(e.photoId);
    }
    const rec = { id: e.id || uid(), t: e.t, v: chk.v, photo };
    const i = state.readings.findIndex((r) => r.id === rec.id);
    if (i >= 0) state.readings[i] = rec;
    else state.readings.push(rec);
    save();
    requestPersistence();
  } catch (err) {
    console.error(err);
    toast('Uložení se nepovedlo, zkus to znovu');
    return;
  }
  if (ui.queue) {
    ui.qSaved++;
    nextInQueue();
  } else {
    toast(e.id ? 'Odečet upraven' : 'Odečet uložen');
    closeEntry();
    maybeExtendWeather();
  }
}

// ---------- fotky ----------
function startQueueItem() {
  const it = ui.queue[ui.qi];
  openEntry({ t: it.date ?? Date.now(), dateSource: it.date ? it.source : 'now', photoBlob: it.blob, photoUrl: URL.createObjectURL(it.blob) });
}

function nextInQueue() {
  if (ui.qi < ui.queue.length - 1) {
    ui.qi++;
    startQueueItem();
  } else {
    finishQueue();
  }
}

function finishQueue() {
  const n = ui.qSaved;
  ui.queue = null;
  ui.tab = 'readings';
  closeEntry();
  toast(n ? `Uloženo ${n} ${readingsWord(n)}` : 'Nic se neuložilo');
  maybeExtendWeather();
}

async function handlePhotos(files, mode) {
  if (!files.length) return;
  const items = [];
  try {
    for (let i = 0; i < files.length; i++) {
      if (files.length > 1) setBusy(`Načítám fotky ${i + 1} z ${files.length}…`);
      items.push(await preparePhoto(files[i]));
    }
  } catch (err) {
    setBusy(null);
    toast(err.message || 'Fotku se nepodařilo načíst');
    return;
  }
  setBusy(null);
  if (mode === 'attach' && ui.entry) {
    const e = ui.entry;
    const it = items[0];
    if (e.photoUrl) URL.revokeObjectURL(e.photoUrl);
    e.photoBlob = it.blob;
    e.photoUrl = URL.createObjectURL(it.blob);
    e.photoRemoved = false;
    if (!e.touched && it.date) { e.t = it.date; e.dateSource = it.source; }
    render();
    return;
  }
  if (items.length === 1) {
    const it = items[0];
    openEntry({ t: it.date ?? Date.now(), dateSource: it.date ? it.source : 'now', photoBlob: it.blob, photoUrl: URL.createObjectURL(it.blob) });
    return;
  }
  items.sort((a, b) => (a.date ?? Infinity) - (b.date ?? Infinity));
  ui.queue = items;
  ui.qi = 0;
  ui.qSaved = 0;
  startQueueItem();
}

function setBusy(text) {
  ui.busy = text;
  let el = $('#busy');
  if (!text) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'busy';
    document.body.appendChild(el);
  }
  el.textContent = text;
}

// ---------- Přehled ----------
function periodTitle(p, kind) {
  if (kind === 'week') return `Týden ${fmtDateShort(p.from)}–${fmtDateShort(addDays(p.to, -1))} ${addDays(p.to, -1).getFullYear()}`;
  if (kind === 'month') return `${cap(monthName(p.from))} ${p.from.getFullYear()}`;
  return `Rok ${p.key}`;
}

function barLabel(p, kind, i) {
  if (kind === 'year') return p.key;
  if (kind === 'month') return p.from.getMonth() === 0 || i === 0 ? `${monthShort(p.from)} ${String(p.from.getFullYear()).slice(2)}` : monthShort(p.from);
  // týdny: popisek u týdne, ve kterém začíná měsíc
  const end = addDays(p.to, -1);
  if (p.from.getDate() === 1 || end.getMonth() !== p.from.getMonth()) return monthShort(end);
  return '';
}

function viewStats() {
  let h = header('Přehled', '');
  if (A.R.length < 2) {
    return h + `<section class="card"><p class="muted">Přehled se ukáže od druhého odečtu.</p><button class="btn primary" data-a="newEntry">${I.pencil} Zapsat odečet</button></section>`;
  }
  const kind = ui.statsKind;
  const seg = (k, label) => `<button class="${kind === k ? 'on' : ''}" data-a="statsKind" data-k="${k}">${label}</button>`;
  const useg = (k, label) => `<button class="${ui.statsUnit === k ? 'on' : ''}" data-a="statsUnit" data-k="${k}">${label}</button>`;
  h += `<div class="split"><div class="seg wide">${seg('week', 'Týdny')}${seg('month', 'Měsíce')}${seg('year', 'Roky')}</div><div class="seg">${useg('m3', 'm³')}${useg('kc', 'Kč')}</div></div>`;

  const periods = kind === 'week' ? weeks(A) : kind === 'month' ? months(A) : years(A);
  const sel = periods.find((p) => p.key === ui.statsSel) || [...periods].reverse().find((p) => p.complete) || periods.at(-1);
  const kc = ui.statsUnit === 'kc';
  const bars = periods.map((p, i) => {
    const perM3 = p.m3 > 0 ? p.variable / p.m3 : 0;
    return {
      key: p.key,
      label: barLabel(p, kind, i),
      a: kc ? p.heat * perM3 : p.heat,
      b: kc ? p.base * perM3 + p.fixed : p.base,
      t: kind === 'year' ? null : p.tAvg,
      partial: !p.complete,
    };
  });
  const hasTemp = bars.some((b) => b.t != null);
  h += `<section class="card chart-card">${barChart(bars, { unit: ui.statsUnit, sel: sel?.key })}${chartLegend(hasTemp).replace('voda a vaření', kc ? 'voda, vaření a stálé platby' : 'voda a vaření')}</section>`;

  if (sel) h += periodDetail(sel, kind);
  h += insightCards();
  return h;
}

function periodDetail(p, kind) {
  const perM3 = p.m3 > 0 ? p.variable / p.m3 : 0;
  const ly = kind === 'year' ? null : yearBefore(A, p, kind);
  const row = (label, val) => `<div class="list-row"><span>${label}</span><b>${val}</b></div>`;
  let h = `<section class="card"><div class="eyebrow">${periodTitle(p, kind)}</div>
    <div class="stats"><div class="stat"><b>${fmtNum(p.m3, p.m3 < 100 ? 1 : 0)}</b><span>m³</span></div>
    <div class="stat"><b>${fmtNum(p.cost)}</b><span>Kč</span></div>
    <div class="stat"><b>${p.tAvg == null ? '–' : fmtNum(p.tAvg, 1)}</b><span>°C průměr</span></div></div>
    ${row('Topení', `${fmtM3(p.heat)} · ${fmtKc(p.heat * perM3)}`)}
    ${row('Teplá voda a vaření', `${fmtM3(p.base)} · ${fmtKc(p.base * perM3)}`)}
    ${row('Stálé platby', fmtKc(p.fixed))}
    ${row('Energie', `${fmtNum(p.mwh * 1000)} kWh`)}
    ${p.m3 > 0 ? row('Průměrně za m³ se vším', `${fmtNum(p.cost / p.m3, 2)} Kč`) : ''}`;
  if (ly) {
    const ch = ly.m3 > 0 ? p.m3 / ly.m3 - 1 : null;
    h += row('Před rokem', `${fmtM3(ly.m3)} · ${fmtKc(ly.cost)}${ly.tAvg != null ? ` · ${fmtTemp(ly.tAvg)}` : ''}`);
    if (ch != null) h += `<div class="small muted">Spotřeba ${fmtPct(ch)} proti loňsku${p.tAvg != null && ly.tAvg != null ? `, venku bylo o ${fmtNum(Math.abs(p.tAvg - ly.tAvg), 1)} °C ${p.tAvg >= ly.tAvg ? 'tepleji' : 'chladněji'}` : ''}.</div>`;
  }
  if (!p.complete) h += '<div class="small muted mt">Období ještě není celé pokryté odečty.</div>';
  else if (p.maxSpan > 10 && kind === 'week') h += `<div class="small muted mt">Odečty tu jsou ${fmtNum(p.maxSpan, 0)} dní od sebe, spotřeba týdne je rozpočítaná podle teplot.</div>`;
  return h + '</section>';
}

function insightCards() {
  let h = '';
  const m = A.model;
  const tar = tariffFor(A, todayKey());
  const perM3 = pricePerM3(tar);
  if (m.fitted) {
    const day = (t) => (m.base + m.heat * hdd(t)) * perM3;
    h += `<section class="card"><div class="eyebrow">Tvoje domácnost</div>
      <div class="list-row"><span>Teplá voda a vaření</span><b>${fmtNum(m.base, 2)} m³ denně</b></div>
      <div class="list-row"><span>To je měsíčně asi</span><b>${fmtKc(m.base * 30.4 * perM3)}</b></div>
      <div class="list-row"><span>Den s průměrem 0 °C stojí</span><b>${fmtKc(day(0))}</b></div>
      <div class="list-row"><span>Den s průměrem −10 °C stojí</span><b>${fmtKc(day(-10))}</b></div>
      <div class="small muted">Spočítáno ze všech odečtů a venkovních teplot, bez stálých plateb.</div></section>`;
  } else {
    h += `<section class="card"><div class="eyebrow">Tvoje domácnost</div><p class="small muted">${state.place
      ? 'Rozdělení na topení a na vodu s vařením se zpřesní, až budou odečty z teplého i studeného období.'
      : 'Nastav v Nastavení obec, aby aplikace mohla spotřebu porovnat s venkovní teplotou.'}</p></section>`;
  }
  const eff = heatingEfficiency(A);
  if (eff?.change != null) {
    const better = eff.change < 0;
    h += `<section class="card"><div class="eyebrow">Topná sezóna proti loňsku</div>
      <div class="big ${better ? '' : 'neg'}">${fmtPct(eff.change)}</div>
      <div class="small muted">Na topení letos spotřebuješ ${better ? 'méně' : 'více'} plynu než loni ve stejném období, po přepočtu na stejně studené počasí (na denostupeň).</div></section>`;
  }
  return h;
}

// ---------- Ceny ----------
function viewPrices() {
  const t = tariffFor(A, todayKey());
  const ap = avgPrice(A);
  let h = header('Ceny', '');
  if (state.tariffs.every((x) => x.approx)) {
    h += noteBox('Ceny jsou zatím orientační: distribuce podle veřejného ceníku GasNet a cena plynu podle průměru nabídek. Až budeš mít smlouvu, přepiš je nebo načti soubor s ceníkem.', I.info);
  } else if (tariffFor(A, todayKey())?.approx) {
    h += noteBox('Ceník platný teď je jen odhad (označený „orientační“). Až zjistíš přesnou cenu, přepiš ho.', I.info);
  }
  h += `<section class="card hero"><div class="eyebrow">Platí teď</div><div class="hero-title">${fmtNum(pricePerM3(t), 2)} Kč/m³</div>
    <div class="small muted">${fmtNum((pricePerM3(t) / t.kwh), 2)} Kč/kWh s DPH, k tomu stálé platby ${fmtKc(fixedPerMonth(t))} měsíčně</div>
    ${ap ? `<div class="small mt">Se stálými platbami ti za posledních 12 měsíců vychází průměrně <b>${fmtNum(ap.perM3, 2)} Kč/m³</b>.</div>` : ''}</section>`;

  const row = (label, val) => `<div class="list-row"><span>${label}</span><b>${val}</b></div>`;
  h += `<section class="card"><h2 class="h2">Z čeho se cena skládá</h2>
    ${row('Plyn (obchodník)', `${fmtNum(t.commodity, 2)} Kč/MWh`)}
    ${row('Distribuce', `${fmtNum(t.dist, 2)} Kč/MWh`)}
    ${row('Stálý plat obchodníka', `${fmtNum(t.commodityFee, 2)} Kč/měs.`)}
    ${row('Stálý plat za distribuci', `${fmtNum(t.distFee, 2)} Kč/měs.`)}
    ${row('DPH', `${fmtNum(t.vat)} %`)}
    ${row('Přepočet', `1 m³ = ${fmtNum(t.kwh, 2)} kWh`)}
    <div class="small muted">Ceny jsou bez DPH, jak bývají ve smlouvě. Plynoměr měří m³, ale účtuje se v kWh, proto přepočet.</div></section>`;

  h += '<div class="label">Ceníky podle data platnosti</div>';
  for (const x of [...state.tariffs].sort((a, b) => (a.from < b.from ? 1 : -1))) {
    h += `<button class="hist" data-a="editTariff" data-id="${x.id}"><span class="grow"><b>od ${fmtDate(parseKey(x.from))}</b><span class="small muted block">${esc(x.label || '')}</span></span>
      ${x.approx ? '<span class="badge">orientační</span>' : ''}${I.right}</button>`;
  }
  h += `<button class="btn" data-a="newTariff">${I.plus} Přidat ceník</button>`;

  h += '<div class="label">Zálohy a vyúčtování</div>';
  const B = billing(A, state);
  let period = 'nenastaveno';
  if (state.billing.start) {
    const s0 = B ? B.start : parseKey(state.billing.start);
    const e0 = B ? B.end : new Date(s0.getFullYear() + 1, s0.getMonth(), s0.getDate());
    period = `${fmtDate(s0)} – ${fmtDate(addDays(e0, -1))}`;
  }
  h += `<section class="card"><button class="list-row tap" data-a="editBilling"><span>Zúčtovací období</span><b>${period}</b></button>
    <button class="list-row tap" data-a="editBilling"><span>Zálohy se platí</span><b>${state.billing.payDay || 15}. den v měsíci</b></button>`;
  for (const a of [...state.advances].sort((x, y) => (x.from < y.from ? 1 : -1))) {
    h += `<button class="list-row tap" data-a="editAdvance" data-id="${a.id}"><span>Záloha od ${fmtDate(parseKey(a.from))}</span><b>${fmtKc(a.amount)} měsíčně</b></button>`;
  }
  h += `<button class="btn sm mt" data-a="newAdvance">${I.plus} Přidat výši zálohy</button></section>`;
  if (B) h += billingCard(B);

  h += `<section class="card"><h2 class="h2">Ceník ze souboru</h2><p class="small muted">Soubor s ceníkem ti připravím ze smluv. Ulož ho do iCloud Drive a tady ho načti.</p>
    <button class="btn" data-a="importPick">Načíst soubor</button></section>`;
  return h;
}

// ---------- Nastavení ----------
function viewSettings() {
  const s = state.settings;
  let h = header('Nastavení', '');
  const w = state.weather;
  const nDays = Object.keys(w.days || {}).length;
  h += '<section class="card"><h2 class="h2">Obec pro teploty</h2>';
  if (state.place && !ui.placeResults) {
    h += `<div class="list-row"><span><b>${esc(state.place.name)}</b><span class="small muted block">${esc(state.place.detail || '')}</span></span>
      <button class="btn sm" data-a="changePlace">Změnit</button></div>
      <div class="small muted">${nDays ? `Teploty za ${nDays} dní, aktualizováno ${w.fetchedAt ? fmtDayTime(w.fetchedAt) : '–'}.` : 'Teploty zatím nejsou stažené.'}${ui.weatherError ? ` Chyba: ${esc(ui.weatherError)}` : ''}</div>
      <button class="btn mt" data-a="refreshWeather" ${ui.weatherBusy ? 'disabled' : ''}>${I.refresh} ${ui.weatherBusy ? 'Stahuji…' : 'Aktualizovat teploty'}</button>`;
  } else {
    h += `<div class="search"><input class="inp" id="placeQ" type="search" placeholder="Název obce" autocomplete="off" enterkeyhint="search"><button class="btn" data-a="searchPlace" ${ui.placeBusy ? 'disabled' : ''}>Hledat</button></div>`;
    if (ui.placeResults) {
      h += ui.placeResults.length
        ? ui.placeResults.map((r, i) => `<button class="opt" data-a="pickPlace" data-i="${i}"><span><b>${esc(r.name)}</b><span class="small muted block">${esc([r.detail, r.postcodes.join(', ')].filter(Boolean).join(' · '))}</span></span>${I.right}</button>`).join('')
        : '<p class="small muted">Nic jsem nenašel. Zkus jen název obce bez PSČ.</p>';
      if (state.place) h += '<button class="btn sm mt" data-a="cancelPlace">Zrušit</button>';
    }
  }
  h += '<p class="small muted">Do služby Open-Meteo se posílá jen poloha obce, nic jiného. Teploty jsou zdarma a bez registrace.</p></section>';

  h += `<section class="card"><h2 class="h2">Připomínka</h2><p class="small muted">Přidá do kalendáře v iPhonu opakovanou událost na každé pondělí v 7:00 s upozorněním. Čas si pak můžeš změnit v Kalendáři.</p>
    <button class="btn" data-a="addReminder">${I.calendar} Přidat do kalendáře</button></section>`;

  h += `<section class="card"><h2 class="h2">Vzhled</h2><div class="chips">${[['dark', 'Tmavý'], ['light', 'Světlý'], ['auto', 'Podle telefonu']].map(([k, label]) => `<button class="chip ${s.theme === k ? 'on' : ''}" data-a="setTheme" data-t="${k}">${label}</button>`).join('')}</div></section>`;

  h += `<section class="card"><h2 class="h2">Záloha dat</h2>
    <p class="small muted">Data jsou uložená jen v tomhle telefonu. Zálohu ulož do iCloud Drive: Zálohovat → Uložit do Souborů → iCloud Drive.</p>
    ${s.lastBackup ? `<p class="small">Poslední záloha: ${fmtDate(s.lastBackup)}</p>` : ''}
    <div class="row2"><button class="btn" data-a="backup">Zálohovat</button><button class="btn" data-a="backupPhotos">I s fotkami</button></div>
    <button class="btn mt" data-a="restorePick">Obnovit ze zálohy</button></section>`;

  h += `<section class="card"><h2 class="h2">O aplikaci</h2>
    <div class="list-row"><span>Verze</span><b>${APP_VERSION}</b></div>
    <div class="list-row"><span>Odečtů</span><b>${A.R.length}</b></div>
    <p class="small muted">Aplikace nemá žádný server. Odečty, fotky i ceny zůstávají v telefonu.</p>
    <button class="btn danger mt" data-a="wipeAsk">${I.trash} Smazat všechna data</button></section>`;
  return h;
}

// ---------- spodní panely ----------
function sheetHtml() {
  const s = ui.sheet;
  if (s.kind === 'confirm') {
    return `<h3>${esc(s.title)}</h3><p class="muted">${esc(s.text)}</p>
      <button class="btn big ${s.danger ? 'danger' : 'primary'}" data-a="confirmOk">${esc(s.ok)}</button>
      <button class="btn big" data-a="closeSheet">Zpět</button>`;
  }
  if (s.kind === 'reading') return sheetReading(s.id);
  if (s.kind === 'tariff') return sheetTariff(s.id);
  if (s.kind === 'advance') return sheetAdvance(s.id);
  if (s.kind === 'billing') return sheetBilling();
  return '';
}

function sheetReading(id) {
  const i = A.R.findIndex((r) => r.id === id);
  const r = A.R[i];
  if (!r) return '';
  const prev = A.R[i - 1];
  let h = `<h3>${fmtMeter(r.v)}</h3><div class="muted">${fmtDayTime(r.t)}</div>`;
  if (r.photo) h += `<figure class="photo-view"><img data-photo="${r.photo}" alt="Fotka plynoměru"></figure>`;
  if (prev) {
    const dv = r.v - prev.v;
    const len = (r.t - prev.t) / DAY;
    const tar = tariffFor(A, dkey(new Date(r.t)));
    h += `<div class="list-row"><span>Od předchozího odečtu</span><b>${fmtM3(dv, 2)} za ${fmtSpan(r.t - prev.t)}</b></div>
      <div class="list-row"><span>Průměrně za den</span><b>${fmtM3(dv / len, 2)}</b></div>
      <div class="list-row"><span>Cena plynu bez stálých plateb</span><b>≈ ${fmtKc(dv * pricePerM3(tar))}</b></div>`;
  }
  return h + `<div class="row2 mt"><button class="btn" data-a="editReading" data-id="${r.id}">${I.pencil} Upravit</button>
    <button class="btn danger" data-a="delReadingAsk" data-id="${r.id}">${I.trash} Smazat</button></div>
    <button class="btn big" data-a="closeSheet">Zavřít</button>`;
}

const numField = (id, label, val, hint, unit) => `<label class="field mt"><span>${label}${unit ? ` (${unit})` : ''}</span>
  <input class="inp" id="${id}" type="text" inputmode="decimal" value="${val == null ? '' : esc(String(val).replace('.', ','))}">${hint ? `<small class="muted">${hint}</small>` : ''}</label>`;

function sheetTariff(id) {
  const base = tariffFor(A, todayKey());
  const t = state.tariffs.find((x) => x.id === id) || { ...base, id: null, from: todayKey(), label: '', approx: false };
  return `<h3>${id ? 'Ceník' : 'Nový ceník'}</h3>
    <p class="small muted">Ceny bez DPH, jak jsou ve smlouvě nebo na faktuře.</p>
    <label class="field mt"><span>Platí od</span><input class="inp" id="t_from" type="date" value="${t.from}"></label>
    <label class="field mt"><span>Název</span><input class="inp" id="t_label" type="text" value="${esc(t.label || '')}" placeholder="např. Smlouva 2027"></label>
    ${numField('t_commodity', 'Cena plynu', t.commodity, 'Ve smlouvě „cena za odebraný plyn“.', 'Kč/MWh')}
    ${numField('t_commodityFee', 'Stálý plat obchodníka', t.commodityFee, 'Měsíční poplatek dodavatele.', 'Kč/měsíc')}
    ${numField('t_dist', 'Cena za distribuci', t.dist, 'Na faktuře „cena za distribuovaný plyn“.', 'Kč/MWh')}
    ${numField('t_distFee', 'Stálý plat za distribuci', t.distFee, 'Na faktuře „stálý měsíční plat za kapacitu“.', 'Kč/měsíc')}
    ${numField('t_vat', 'DPH', t.vat, '', '%')}
    ${numField('t_kwh', 'Přepočet 1 m³ na kWh', t.kwh, 'Na vyúčtování: objemový koeficient × spalné teplo. Obvykle 10,4 až 10,7.', 'kWh/m³')}
    <button class="btn primary big" data-a="saveTariff" data-id="${id || ''}">${I.check} Uložit</button>
    ${id && state.tariffs.length > 1 ? `<button class="btn big danger" data-a="delTariffAsk" data-id="${id}">${I.trash} Smazat ceník</button>` : ''}
    <button class="btn big" data-a="closeSheet">Zpět</button>`;
}

function sheetAdvance(id) {
  const a = state.advances.find((x) => x.id === id) || { from: state.billing.start || todayKey(), amount: state.advances.at(-1)?.amount ?? '' };
  return `<h3>${id ? 'Záloha' : 'Nová výše zálohy'}</h3>
    <p class="small muted">Kolik měsíčně platíš dodavateli (s DPH) a od kdy. Když se záloha změní, přidej novou s datem změny.</p>
    <label class="field mt"><span>Platí od</span><input class="inp" id="a_from" type="date" value="${a.from}"></label>
    ${numField('a_amount', 'Záloha', a.amount, '', 'Kč/měsíc')}
    <button class="btn primary big" data-a="saveAdvance" data-id="${id || ''}">${I.check} Uložit</button>
    ${id ? `<button class="btn big danger" data-a="delAdvance" data-id="${id}">${I.trash} Smazat</button>` : ''}
    <button class="btn big" data-a="closeSheet">Zpět</button>`;
}

function sheetBilling() {
  const b = state.billing;
  return `<h3>Zúčtovací období</h3>
    <p class="small muted">Datum, ke kterému byl odečet na posledním vyúčtování. Další vyúčtování aplikace čeká přesně o rok později.</p>
    <label class="field mt"><span>Začátek období</span><input class="inp" id="b_start" type="date" value="${b.start || ''}"></label>
    ${numField('b_payDay', 'Den v měsíci, kdy se platí záloha', b.payDay || 15, 'Číslo 1 až 28.', '')}
    <button class="btn primary big" data-a="saveBilling">${I.check} Uložit</button>
    <button class="btn big" data-a="closeSheet">Zpět</button>`;
}

function confirmSheet(title, text, ok, fn, danger = true) {
  ui.sheet = { kind: 'confirm', title, text, ok, fn, danger };
  render();
}

// ---------- akce ----------
const val = (id) => $(`#${id}`)?.value ?? '';

const actions = {
  noop() {},
  nav(el, ev) {
    ev?.preventDefault();
    ui.tab = el.dataset.tab;
    ui.sheet = null;
    ui.placeResults = null;
    render();
    window.scrollTo(0, 0);
  },
  closeSheet() { ui.sheet = null; render(); },
  confirmOk() { const fn = ui.sheet?.fn; ui.sheet = null; fn?.(); render(); },
  hideInstall() { state.settings.installHintHidden = true; save(); render(); },
  applyUpdate() { ui.update?.postMessage('skipWaiting'); },

  newEntry() { openEntry(); },
  pickOneNew() { $('#fileOne').dataset.mode = 'new'; $('#fileOne').click(); },
  pickOne() { $('#fileOne').dataset.mode = 'attach'; $('#fileOne').click(); },
  pickMany() { $('#fileMany').click(); },
  removePhoto() {
    const e = ui.entry;
    if (e.photoUrl) URL.revokeObjectURL(e.photoUrl);
    e.photoUrl = null;
    e.photoBlob = null;
    e.photoRemoved = true;
    render();
  },
  zoomPhoto(el, ev) {
    const img = el.querySelector('img');
    if (!img) return;
    const r = img.getBoundingClientRect();
    const fx = (ev.clientX - r.left) / r.width;
    const fy = (ev.clientY - r.top) / r.height;
    const zoom = !el.classList.contains('zoomed');
    el.classList.toggle('zoomed', zoom);
    if (zoom) {
      requestAnimationFrame(() => {
        el.scrollLeft = fx * img.clientWidth - el.clientWidth / 2;
        el.scrollTop = fy * img.clientHeight - el.clientHeight / 2;
      });
    }
  },
  saveEntry() { saveEntry(); },
  cancelEntry() {
    if (ui.queue) {
      confirmSheet('Ukončit procházení fotek?', `Uložené odečty zůstanou (${ui.qSaved}). Zbylé fotky se přeskočí.`, 'Ukončit', () => finishQueue(), false);
    } else closeEntry();
  },
  skipQueue() { nextInQueue(); },

  openReading(el) { ui.sheet = { kind: 'reading', id: el.dataset.id }; render(); },
  editReading(el) { editReading(el.dataset.id); },
  delReadingAsk(el) {
    const id = el.dataset.id;
    const r = state.readings.find((x) => x.id === id);
    confirmSheet('Smazat odečet?', `${fmtMeter(r.v)} z ${fmtDayTime(r.t)}${r.photo ? ' i s fotkou' : ''}. Nedá se to vrátit.`, 'Smazat', async () => {
      state.readings = state.readings.filter((x) => x.id !== id);
      save();
      if (r.photo) { await delPhoto(r.photo).catch(() => {}); forgetUrl(r.photo); }
      toast('Odečet smazán');
    });
  },

  statsKind(el) { ui.statsKind = el.dataset.k; ui.statsSel = null; render(); },
  statsUnit(el) { ui.statsUnit = el.dataset.k; render(); },
  selBar(el) { ui.statsSel = el.dataset.k; render(); },
  openWeek(el) { ui.tab = 'stats'; ui.statsKind = 'week'; ui.statsSel = el.dataset.k; render(); window.scrollTo(0, 0); },
  openMonth(el) { ui.tab = 'stats'; ui.statsKind = 'month'; ui.statsSel = el.dataset.k; render(); window.scrollTo(0, 0); },
  openStats() { ui.tab = 'stats'; ui.statsKind = 'week'; ui.statsSel = null; render(); window.scrollTo(0, 0); },

  newTariff() { ui.sheet = { kind: 'tariff', id: null }; render(); },
  editTariff(el) { ui.sheet = { kind: 'tariff', id: el.dataset.id }; render(); },
  saveTariff(el) {
    const f = {
      from: val('t_from'), label: val('t_label').trim(),
      commodity: parseNum(val('t_commodity')), commodityFee: parseNum(val('t_commodityFee')),
      dist: parseNum(val('t_dist')), distFee: parseNum(val('t_distFee')), vat: parseNum(val('t_vat')), kwh: parseNum(val('t_kwh')),
    };
    if (!/^\d{4}-\d\d-\d\d$/.test(f.from)) return toast('Vyplň datum, od kdy ceník platí');
    if (['commodity', 'commodityFee', 'dist', 'distFee', 'vat'].some((k) => f[k] == null || f[k] < 0)) return toast('Vyplň všechny ceny čísly');
    if (f.kwh == null || f.kwh < 8 || f.kwh > 13) return toast('Přepočet bývá mezi 9 a 12 kWh/m³');
    const id = el.dataset.id;
    if (!f.label) f.label = `Ceník od ${fmtDate(parseKey(f.from))}`;
    if (id) Object.assign(state.tariffs.find((x) => x.id === id), f, { approx: false });
    else state.tariffs.push({ id: uid(), ...f, approx: false });
    save();
    ui.sheet = null;
    toast('Ceník uložen');
    render();
  },
  delTariffAsk(el) {
    const id = el.dataset.id;
    confirmSheet('Smazat ceník?', 'Spotřeba v jeho období se přepočítá podle sousedního ceníku.', 'Smazat', () => {
      state.tariffs = state.tariffs.filter((x) => x.id !== id);
      save();
    });
  },
  newAdvance() { ui.sheet = { kind: 'advance', id: null }; render(); },
  editAdvance(el) { ui.sheet = { kind: 'advance', id: el.dataset.id }; render(); },
  saveAdvance(el) {
    const from = val('a_from');
    const amount = parseNum(val('a_amount'));
    if (!/^\d{4}-\d\d-\d\d$/.test(from)) return toast('Vyplň datum');
    if (amount == null || amount < 0) return toast('Vyplň výši zálohy');
    const id = el.dataset.id;
    if (id) Object.assign(state.advances.find((x) => x.id === id), { from, amount });
    else state.advances.push({ id: uid(), from, amount });
    if (!state.billing.start) state.billing.start = from;
    save();
    ui.sheet = null;
    render();
  },
  delAdvance(el) { state.advances = state.advances.filter((x) => x.id !== el.dataset.id); save(); ui.sheet = null; render(); },
  editBilling() { ui.sheet = { kind: 'billing' }; render(); },
  saveBilling() {
    const start = val('b_start');
    const payDay = Math.round(parseNum(val('b_payDay')) ?? 15);
    if (start && !/^\d{4}-\d\d-\d\d$/.test(start)) return toast('Vyplň datum');
    if (payDay < 1 || payDay > 28) return toast('Den platby musí být 1 až 28');
    state.billing = { ...state.billing, start: start || null, payDay };
    save();
    ui.sheet = null;
    render();
  },
  importPick() { $('#restoreFile').click(); },

  async searchPlace() {
    const q = val('placeQ').trim();
    if (!q) return toast('Napiš název obce');
    ui.placeBusy = true;
    render();
    try {
      ui.placeResults = await searchPlace(q);
    } catch {
      toast('Hledání nejde, zkontroluj připojení');
    }
    ui.placeBusy = false;
    render();
    const inp = $('#placeQ');
    if (inp) inp.value = q;
  },
  pickPlace(el) {
    const r = ui.placeResults?.[Number(el.dataset.i)];
    if (!r) return;
    state.place = { name: r.name, detail: r.detail, lat: r.lat, lon: r.lon };
    ui.placeResults = null;
    save();
    render();
    refreshWeather(true);
  },
  changePlace() { ui.placeResults = []; render(); $('#placeQ')?.focus(); },
  cancelPlace() { ui.placeResults = null; render(); },
  refreshWeather() { refreshWeather(true); },
  addReminder() { addReminder(); },
  setTheme(el) { state.settings.theme = el.dataset.t; save(); applyTheme(); render(); },
  backup() { doBackup(false); },
  backupPhotos() { doBackup(true); },
  restorePick() { $('#restoreFile').click(); },
  wipeAsk() {
    confirmSheet('Smazat všechna data?', 'Smažou se všechny odečty, fotky, ceníky i zálohy. Nejdřív si radši udělej zálohu.', 'Smazat vše', async () => {
      replaceState({});
      await clearPhotos().catch(() => {});
      toast('Data smazána');
      render();
    });
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.a];
  if (fn) fn(el, e);
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'digits' && ui.entry) {
    const d = el.value.replace(/\D/g, '').slice(0, 8);
    if (d !== el.value) el.value = d;
    ui.entry.digits = d;
    refreshEntryDom();
  }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'entryTime' && ui.entry) {
    const t = fromLocalInput(el.value);
    if (t) {
      ui.entry.t = t;
      ui.entry.touched = true;
      ui.entry.dateSource = null;
      refreshEntryDom();
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'placeQ') { e.preventDefault(); actions.searchPlace(); }
});

$('#fileOne').addEventListener('change', (e) => {
  const files = [...(e.target.files || [])];
  const mode = e.target.dataset.mode === 'attach' ? 'attach' : 'new';
  e.target.value = '';
  handlePhotos(files, mode);
});
$('#fileMany').addEventListener('change', (e) => {
  const files = [...(e.target.files || [])];
  e.target.value = '';
  handlePhotos(files, 'many');
});

// ---------- teploty ----------
async function refreshWeather(force) {
  if (!state.place || ui.weatherBusy) return;
  if (!force && Date.now() - (state.weather.fetchedAt || 0) < 6 * 3600000) return;
  if (!navigator.onLine) {
    if (force === true) toast('Bez signálu teploty stáhnout nejde');
    return;
  }
  ui.weatherBusy = true;
  if (force === true && ui.view === 'tabs') render();
  try {
    await updateWeather(state, A.first);
    save();
    ui.weatherError = null;
    if (force === true) toast('Teploty aktualizované');
  } catch (err) {
    ui.weatherError = err.message;
    if (force === true) toast('Teploty se nepodařilo stáhnout');
  }
  ui.weatherBusy = false;
  if (ui.view === 'tabs' && !ui.sheet) render();
}

// Po zadání starších odečtů dotáhnout teploty i pro ně.
function maybeExtendWeather() {
  if (!state.place || !A.first) return;
  const need = dkey(addDays(startOfDay(A.first), -7));
  if (!state.weather.archFrom || need < state.weather.archFrom) refreshWeather('silent');
}

// ---------- připomínka do kalendáře ----------
function addReminder() {
  const now = new Date();
  let d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 7, 0);
  while (d.getDay() !== 1 || d <= now) d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 7, 0);
  const f = (x) => `${x.getFullYear()}${pad(x.getMonth() + 1)}${pad(x.getDate())}T${pad(x.getHours())}${pad(x.getMinutes())}00`;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const ics = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Plyn//Pripominka//CS', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:plyn-odecet-${uid()}`,
    `DTSTAMP:${stamp}`,
    `DTSTART:${f(d)}`,
    'DURATION:PT5M',
    'RRULE:FREQ=WEEKLY;BYDAY=MO',
    'SUMMARY:Odečet plynoměru',
    'DESCRIPTION:Zapiš stav plynoměru do aplikace Plyn.',
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:Odečet plynoměru', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'odecet-plynomeru.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Otevři soubor a ťukni na Přidat do kalendáře');
}

// ---------- záloha a import ----------
async function doBackup(withPhotos) {
  const data = { app: 'plyn', exportedAt: new Date().toISOString(), ...state };
  if (withPhotos) {
    setBusy('Připravuji zálohu s fotkami…');
    data.photos = {};
    try {
      for (const r of state.readings) {
        if (!r.photo) continue;
        const b = await getPhoto(r.photo);
        if (b) data.photos[r.photo] = await blobToDataUrl(b);
      }
    } finally {
      setBusy(null);
    }
  }
  const name = `plyn-zaloha-${todayKey()}${withPhotos ? '-s-fotkami' : ''}.json`;
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  const done = () => { state.settings.lastBackup = Date.now(); save(); render(); };
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Záloha aplikace Plyn' });
      return done();
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  done();
}

function cleanTariff(t) {
  const n = (v) => { const x = parseNum(v); return x == null ? null : x; };
  const out = {
    id: String(t.id || uid()), from: String(t.from || ''), label: String(t.label || ''), approx: !!t.approx,
    commodity: n(t.commodity), commodityFee: n(t.commodityFee), dist: n(t.dist), distFee: n(t.distFee), vat: n(t.vat ?? 21), kwh: n(t.kwh ?? 10.5),
  };
  if (!/^\d{4}-\d\d-\d\d$/.test(out.from) || ['commodity', 'commodityFee', 'dist', 'distFee', 'vat', 'kwh'].some((k) => out[k] == null)) return null;
  return out;
}

$('#restoreFile').addEventListener('change', async (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  let data;
  try {
    data = JSON.parse(await f.text());
  } catch {
    toast('Soubor nejde přečíst');
    return;
  }
  if (data?.app === 'plyn-cenik' && Array.isArray(data.tariffs)) {
    const tariffs = data.tariffs.map(cleanTariff);
    if (!tariffs.length || tariffs.some((t) => !t)) { toast('V ceníku chybí některé údaje'); return; }
    const advances = Array.isArray(data.advances)
      ? data.advances.filter((a) => /^\d{4}-\d\d-\d\d$/.test(a.from) && parseNum(a.amount) != null).map((a) => ({ id: uid(), from: a.from, amount: parseNum(a.amount) }))
      : null;
    confirmSheet('Načíst ceník?', `${tariffs.length} ${plural(tariffs.length, 'ceník nahradí', 'ceníky nahradí', 'ceníků nahradí')} současné ceny${advances ? ' a zálohy' : ''}. Odečty zůstanou.`, 'Načíst', () => {
      state.tariffs = tariffs;
      if (advances) state.advances = advances;
      if (data.billing?.start) state.billing = { ...state.billing, ...data.billing };
      save();
      toast('Ceník načten');
    }, false);
    return;
  }
  if (data?.app === 'plyn' && Array.isArray(data.readings)) {
    const when = data.exportedAt ? fmtDate(data.exportedAt) : '?';
    const nPh = data.photos ? Object.keys(data.photos).length : 0;
    confirmSheet(`Obnovit zálohu z ${when}?`, `Obsahuje ${data.readings.length} ${readingsWord(data.readings.length)}${nPh ? ` a ${nPh} fotek` : ''}. Současná data v telefonu se přepíšou.`, 'Obnovit', async () => {
      const photos = data.photos || {};
      delete data.app; delete data.exportedAt; delete data.photos;
      try {
        if (nPh) {
          await clearPhotos();
          for (const [id, url] of Object.entries(photos)) await putPhoto(id, dataUrlToBlob(url));
        }
      } catch {
        toast('Fotky se nepodařilo obnovit');
      }
      if (!nPh) data.readings.forEach((r) => { r.photo = r.photo || null; });
      replaceState(data);
      toast('Záloha obnovena');
      render();
    });
    return;
  }
  toast('Tohle není záloha ani ceník z aplikace Plyn');
});

// ---------- offline režim (service worker) ----------
const isLocal = ['localhost', '127.0.0.1'].includes(location.hostname);
if ('serviceWorker' in navigator && (!isLocal || location.search.includes('sw=1'))) {
  navigator.serviceWorker.register('./sw.js').then((reg) => {
    const offer = (w) => { ui.update = w; if (ui.view === 'tabs' && ui.tab === 'home') render(); };
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch((err) => console.warn('SW registrace selhala', err));
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });
}

// ---------- barevný režim ----------
const lightMq = window.matchMedia('(prefers-color-scheme: light)');
function applyTheme() {
  const t = state.settings.theme === 'auto' ? (lightMq.matches ? 'light' : 'dark') : state.settings.theme;
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f2f2f2' : '#000000');
}
lightMq.addEventListener?.('change', () => { if (state.settings.theme === 'auto') applyTheme(); });
applyTheme();

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    refreshWeather(false);
    if (ui.view === 'tabs' && !ui.sheet) render(); // nový den = nová připomínka
  }
});

render();
refreshWeather(false);
