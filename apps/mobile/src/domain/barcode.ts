/**
 * Barcode dei prodotti (RF-10): una sola forma per salvarli e cercarli, la stessa del backend
 * (`normalize_barcode` in services/api/src/tara_api/products.py).
 */

/** Il barcode normalizzato, o null se non sono da 8 a 14 cifre (spazi e trattini si ignorano). */
export function normalizeBarcode(raw: string): string | null {
  let code = raw.replace(/[\s-]/g, '');
  if (!/^[0-9]{8,14}$/.test(code)) return null;
  // Un GTIN-14 con lo zero davanti è un EAN-13; un UPC-A (12 cifre) è l'EAN-13 con lo zero davanti.
  if (code.length === 14 && code.startsWith('0')) code = code.slice(1);
  return code.length === 12 ? `0${code}` : code;
}
