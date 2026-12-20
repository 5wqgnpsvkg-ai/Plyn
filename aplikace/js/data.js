// Výchozí hodnoty aplikace. Nic osobního: jen veřejné orientační ceny, než si uživatel zadá svoje.

// Orientační ceník pro začátek. Distribuce podle veřejného ceníku pro území GasNet (pásmo spotřeby
// 7,56–15 MWh/rok, rok 2026). Pro rok 2027 je distribuce navýšená o 4 % podle oznámení ERÚ.
// Cena plynu (komodita) je středová hodnota nabídek na trhu na konci roku 2026.
// Všechny ceny jsou bez DPH, stálé platy v Kč za měsíc.
export const DEFAULT_TARIFFS = [
  {
    id: 'orient-2026', from: '2025-01-01', approx: true,
    label: 'Orientační ceník 2025–2026',
    commodity: 1450, commodityFee: 130, dist: 373.17, distFee: 188.65, vat: 21, kwh: 10.5,
  },
  {
    id: 'orient-2027', from: '2027-01-01', approx: true,
    label: 'Orientační ceník 2027',
    commodity: 1450, commodityFee: 130, dist: 388, distFee: 196, vat: 21, kwh: 10.5,
  },
];

// Denostupně (metodika Eurostatu): 18 °C − průměrná denní teplota, ale jen ve dnech pod 15 °C.
export const HDD_BASE = 18;
export const HDD_LIMIT = 15;

// Kolik let teplot zpětně stáhnout (pro odhady do budoucna podle běžného počasí).
export const WEATHER_YEARS = 3;
