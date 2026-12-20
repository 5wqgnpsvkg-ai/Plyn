// Barevný režim nastavit hned při startu, ať obrazovka neblikne tmavou.
try {
  var t = (JSON.parse(localStorage.getItem('plyn:v1') || '{}').settings || {}).theme || 'dark';
  if (t === 'auto') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  document.documentElement.dataset.theme = t;
} catch (e) { /* výchozí tmavý */ }
