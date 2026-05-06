/**
 * Para birimini akıllı formatlama:
 * - 10.00  → "10"
 * - 10.50  → "10,50"
 * - 1500   → "1.500"
 * - 1500.75 → "1.500,75"
 */
export function formatMoney(value: number): string {
  const hasKurus = value % 1 !== 0;
  if (hasKurus) {
    return value.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return value.toLocaleString("tr-TR", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
}
