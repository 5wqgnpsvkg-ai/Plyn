// Fotky plynoměru: zmenšené a bez metadat, uložené jen v telefonu (IndexedDB).
// Z fotky se přečte jen datum a čas pořízení, poloha ani nic dalšího se neukládá.

const DB_NAME = 'plyn-foto';
const STORE = 'foto';
const MAX_SIDE = 1600;

let dbPromise = null;
function db() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbPromise;
}

async function run(mode, fn) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const putPhoto = (id, blob) => run('readwrite', (s) => s.put(blob, id));
export const getPhoto = (id) => run('readonly', (s) => s.get(id));
export const delPhoto = (id) => run('readwrite', (s) => s.delete(id));
export const allPhotoIds = () => run('readonly', (s) => s.getAllKeys());
export const clearPhotos = () => run('readwrite', (s) => s.clear());

// Adresy fotek pro <img>, ať se nečtou z databáze pořád dokola.
const urls = new Map();
export async function photoUrl(id) {
  if (!id) return null;
  if (urls.has(id)) return urls.get(id);
  const blob = await getPhoto(id);
  if (!blob) return null;
  const u = URL.createObjectURL(blob);
  urls.set(id, u);
  return u;
}
export function forgetUrl(id) {
  const u = urls.get(id);
  if (u) URL.revokeObjectURL(u);
  urls.delete(id);
}

// ---------- datum pořízení z EXIF (JPEG) ----------
function parseTiff(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (p) => v.getUint16(p, le);
  const u32 = (p) => v.getUint32(p, le);
  const readIfd = (off) => {
    const p = t + off;
    const n = u16(p);
    const tags = {};
    for (let i = 0; i < n; i++) {
      const e = p + 2 + i * 12;
      tags[u16(e)] = { count: u32(e + 4), at: e + 8 };
    }
    return tags;
  };
  const str = (tag) => {
    if (!tag) return null;
    const p = tag.count > 4 ? t + u32(tag.at) : tag.at;
    let s = '';
    for (let i = 0; i < tag.count - 1; i++) s += String.fromCharCode(v.getUint8(p + i));
    return s;
  };
  const ifd0 = readIfd(u32(t + 4));
  let s = null;
  if (ifd0[0x8769]) {
    const ex = readIfd(u32(ifd0[0x8769].at));
    s = str(ex[0x9003]) || str(ex[0x9004]);
  }
  s = s || str(ifd0[0x0132]);
  const m = s && /^(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/.exec(s);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return Number.isNaN(d.getTime()) || +m[1] < 2000 ? null : d.getTime();
}

export function exifDate(buf) {
  try {
    const v = new DataView(buf);
    if (v.getUint16(0) !== 0xffd8) return null;
    let o = 2;
    while (o + 10 < v.byteLength) {
      const marker = v.getUint16(o);
      if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
      const len = v.getUint16(o + 2);
      if (marker === 0xffe1 && v.getUint32(o + 4) === 0x45786966) return parseTiff(v, o + 10);
      o += 2 + len;
    }
  } catch { /* poškozená nebo neznámá hlavička */ }
  return null;
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve(img); setTimeout(() => URL.revokeObjectURL(url), 2000); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Fotku se nepodařilo otevřít')); };
    img.src = url;
  });
}

// Připraví fotku k uložení: přečte datum, zmenší a uloží znovu jako JPEG (tím zmizí všechna metadata).
export async function preparePhoto(file) {
  let date = null;
  let source = null;
  try {
    date = exifDate(await file.slice(0, 256 * 1024).arrayBuffer());
    if (date) source = 'foto';
  } catch { /* bez data */ }
  if (!date && file.lastModified && Math.abs(Date.now() - file.lastModified) > 5 * 60000) {
    date = file.lastModified;
    source = 'soubor';
  }
  const img = await loadImage(file);
  const w0 = img.naturalWidth, h0 = img.naturalHeight;
  const k = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w0 * k);
  canvas.height = Math.round(h0 * k);
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Fotku se nepodařilo zmenšit'))), 'image/jpeg', 0.82));
  return { blob, date, source };
}

// Převod pro zálohu a zpět.
export const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
export function dataUrlToBlob(url) {
  const [head, b64] = String(url).split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] || 'image/jpeg';
  const bin = atob(b64 || '');
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}
