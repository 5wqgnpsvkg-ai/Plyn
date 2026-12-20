// Výchozí hodnoty aplikace. Nic osobního: jen veřejné orientační ceny, než si uživatel zadá svoje.

// Ceny se zadávají po obdobích: od data platí cena za 1 m³ se vším (plyn, distribuce, stálé platby, DPH)
// a měsíční záloha. Pro začátek orientační cena, obvyklá pro rodinný dům v roce 2026.
export const DEFAULT_PERIODS = [
  { id: 'orient', from: '2024-01-01', price: 30, advance: null, approx: true },
];

// Jen pro převod starých ceníků (po složkách) na cenu za m³: běžná roční spotřeba rodinného domu,
// když z odečtů ještě nejde spočítat vlastní.
export const TYPICAL_M3_YEAR = 1000;

// Denostupně (metodika Eurostatu): 18 °C − průměrná denní teplota, ale jen ve dnech pod 15 °C.
export const HDD_BASE = 18;
export const HDD_LIMIT = 15;

// Kolik let teplot zpětně stáhnout (pro odhady do budoucna podle běžného počasí).
export const WEATHER_YEARS = 3;
