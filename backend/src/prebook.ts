export type Rule = { market: string; locationId: string | null; enabled: boolean; percent: number };

export function prebookAmounts(total: number, lines: { pricingLocationId?: string; giftCard: boolean; quantity: number; unitPrice: number }[], rules: Rule[], fallback?: string) {
  const rates = lines.map(line => {
    const id = line.pricingLocationId ?? fallback ?? null;
    const rule = rules.find(r => r.locationId === id);
    return !line.giftCard && rule?.enabled ? rule.percent : null;
  });
  const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
  // Allocate cart-level discounts, tax and freight proportionally by line value.
  const weighted = lines.reduce((sum, l, i) => sum + l.unitPrice * l.quantity * (rates[i] ?? 100), 0);
  const dueNow = subtotal && rates.some(rate => rate !== null && rate < 100) ? Math.round(total * weighted / (100 * subtotal)) : total;
  return { dueNow, rates, prebook: rates.some(rate => rate !== null) };
}
