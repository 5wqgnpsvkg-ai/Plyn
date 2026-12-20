// Sloupcový graf v SVG: topení (červená) nad teplou vodou a vařením (šedá), k tomu čára teploty.
import { esc, fmtNum } from './util.js';

const BW = 18; // šířka sloupce
const GAP = 8;
const PAD = 8;
const TOP = 12;
const BOT = 24;

function niceMax(v) {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const fmtAxis = (v, unit) => (unit === 'kc' ? `${fmtNum(v)} Kč` : `${fmtNum(v, v % 1 ? 1 : 0)} m³`);

// bars: [{ key, label, a: topení, b: voda a vaření, t: průměrná teplota | null, partial }]
export function barChart(bars, { unit = 'm3', sel = null, height = 200, interactive = true } = {}) {
  if (!bars.length) return '';
  const W = PAD * 2 + bars.length * (BW + GAP) - GAP;
  const H = height;
  const ch = H - TOP - BOT;
  const max = niceMax(Math.max(0.001, ...bars.map((b) => b.a + b.b)));
  const yv = (v) => TOP + ch - (v / max) * ch;

  let grid = '';
  for (const f of [0.5, 1]) grid += `<line class="grid" x1="0" x2="${W}" y1="${yv(max * f)}" y2="${yv(max * f)}"/>`;
  grid += `<line class="axis" x1="0" x2="${W}" y1="${TOP + ch}" y2="${TOP + ch}"/>`;

  let g = '';
  let selX = null;
  bars.forEach((b, i) => {
    const x = PAD + i * (BW + GAP);
    const hb = (b.b / max) * ch;
    const ha = (b.a / max) * ch;
    const on = b.key === sel;
    if (on) selX = x;
    g += `<g class="bar${on ? ' on' : ''}${b.partial ? ' partial' : ''}">`
      + (on ? `<rect class="sel-bg" x="${x - GAP / 2}" y="${TOP - 6}" width="${BW + GAP}" height="${ch + 6}" rx="6"/>` : '')
      + (hb > 0 ? `<rect class="b-base" x="${x}" y="${TOP + ch - hb}" width="${BW}" height="${hb}"/>` : '')
      + (ha > 0 ? `<rect class="b-heat" x="${x}" y="${TOP + ch - hb - ha}" width="${BW}" height="${ha}"/>` : '')
      + (b.label ? `<text class="lbl" x="${x + BW / 2}" y="${H - 7}">${esc(b.label)}</text>` : '')
      + (interactive ? `<rect class="hit" x="${x - GAP / 2}" y="0" width="${BW + GAP}" height="${H}" data-a="selBar" data-k="${esc(b.key)}"/>` : '')
      + '</g>';
  });

  // teplota: vlastní měřítko, aby byla vidět změna i u malých rozdílů
  let temp = '';
  const ts = bars.map((b) => b.t).filter((t) => t != null);
  if (ts.length > 1) {
    const lo = Math.min(...ts) - 2, hi = Math.max(...ts) + 2;
    const ty = (t) => TOP + ch - ((t - lo) / (hi - lo)) * ch;
    let seg = [];
    const lines = [];
    bars.forEach((b, i) => {
      if (b.t == null) { if (seg.length) lines.push(seg); seg = []; return; }
      seg.push(`${PAD + i * (BW + GAP) + BW / 2},${ty(b.t).toFixed(1)}`);
    });
    if (seg.length) lines.push(seg);
    temp = lines.map((s) => `<polyline class="temp" points="${s.join(' ')}"/>`).join('')
      + bars.map((b, i) => (b.t == null ? '' : `<circle class="temp-dot" cx="${PAD + i * (BW + GAP) + BW / 2}" cy="${ty(b.t).toFixed(1)}" r="2.2"/>`)).join('');
  }

  return `<div class="chart">
    <div class="chart-axis"><span style="top:calc(${((yv(max) / H) * 100).toFixed(2)}% - 8px)">${fmtAxis(max, unit)}</span><span style="top:calc(${((yv(max / 2) / H) * 100).toFixed(2)}% - 8px)">${fmtAxis(max / 2, unit)}</span></div>
    <div class="chart-scroll" data-selx="${selX ?? W}">
      <svg class="bars" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Graf spotřeby">${grid}${g}${temp}</svg>
    </div>
  </div>`;
}

export const chartLegend = (withTemp) => `<div class="legend">
  <span><i class="lg-heat"></i>topení</span><span><i class="lg-base"></i>voda a vaření</span>${withTemp ? '<span><i class="lg-temp"></i>teplota</span>' : ''}
</div>`;
