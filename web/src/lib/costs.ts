/** Cost calculator (FR-14). Brackets are [upper bound or null for "and above", marginal rate]. */
import type { City, Rates } from '@/api/types';

export function marginalTax(price: number, brackets: [number | null, number][]): number {
  let tax = 0;
  let lower = 0;
  for (const [upper, rate] of brackets) {
    const top = upper ?? Infinity;
    if (price > lower) tax += (Math.min(price, top) - lower) * rate;
    lower = top;
    if (price <= top) break;
  }
  return Math.round(tax);
}

export interface CostResult {
  ontarioLtt: number;
  torontoMltt: number | null;
  ontarioRebate: number;
  torontoRebate: number | null;
  totalLtt: number;
  /** null where the city has no single published rate (Durham Region varies by municipality). */
  propertyTax: number | null;
  propertyTaxYear: number | null;
  propertyTaxRate: number | null;
}

export function estimateCosts(rates: Rates, city: City, price: number, firstTimeBuyer: boolean, assessed?: number): CostResult {
  const ontarioLtt = marginalTax(price, rates.ontario_ltt.brackets);
  const ontarioRebate = firstTimeBuyer ? Math.min(ontarioLtt, rates.ontario_ltt.first_time_buyer_rebate_max) : 0;
  const torontoMltt = city === 'toronto' ? marginalTax(price, rates.toronto_mltt.brackets) : null;
  const torontoRebate = torontoMltt === null ? null : firstTimeBuyer ? Math.min(torontoMltt, rates.toronto_mltt.first_time_buyer_rebate_max) : 0;
  const pt = rates.property_tax[city];
  return {
    ontarioLtt,
    torontoMltt,
    ontarioRebate,
    torontoRebate,
    totalLtt: ontarioLtt - ontarioRebate + (torontoMltt ?? 0) - (torontoRebate ?? 0),
    propertyTax: pt ? Math.round((assessed ?? price) * pt.residential_rate) : null,
    propertyTaxYear: pt?.year ?? null,
    propertyTaxRate: pt?.residential_rate ?? null,
  };
}
