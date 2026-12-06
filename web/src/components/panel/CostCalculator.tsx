import { useState } from 'react';
import { z } from 'zod';
import type { City, Rates } from '@/api/types';
import { Input, Icon } from '@/components/ui';
import { estimateCosts } from '@/lib/costs';
import { fmtMoney } from '@/lib/format';
import { fmt, S } from '@/lib/strings';

const amount = (max: number) => z.string().trim().transform((s) => s.replace(/[$,\s]/g, '')).pipe(z.string().regex(/^\d+$/, S.costs.priceError)).transform(Number).pipe(z.number().int().min(1, S.costs.priceError).max(max, S.costs.priceError));

/** FR-14 / FR-15. Rates come from config/rates.yaml via /meta. */
export function CostCalculator({ rates, city }: { rates: Rates; city: City }) {
  const [price, setPrice] = useState('');
  const [assessed, setAssessed] = useState('');
  const [ftb, setFtb] = useState(false);
  const p = price ? amount(rates.limits.max_price).safeParse(price) : null;
  const a = assessed ? amount(rates.limits.max_price).safeParse(assessed) : null;
  const res = p?.success ? estimateCosts(rates, city, p.data, ftb, a?.success ? a.data : undefined) : null;
  const row = (label: string, v: number, neg = false) => (
    <div className="flex justify-between py-2 text-[14px]">
      <span className="text-ds-muted">{label}</span>
      <span className="tabular-nums text-ds-text">{neg && v > 0 ? `−${fmtMoney(v)}` : fmtMoney(v)}</span>
    </div>
  );
  return (
    <div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={S.costs.price} inputMode="numeric" placeholder="e.g. 950,000" value={price} onChange={(e) => setPrice(e.target.value)} error={p && !p.success ? p.error.issues[0]?.message : undefined} maxLength={14} />
        <Input label={S.costs.assessed} inputMode="numeric" value={assessed} onChange={(e) => setAssessed(e.target.value)} error={a && !a.success ? a.error.issues[0]?.message : undefined} maxLength={14} />
      </div>
      <label className="mt-3 flex items-center gap-2 text-[14px] text-ds-text">
        <input type="checkbox" checked={ftb} onChange={(e) => setFtb(e.target.checked)} className="rounded border-ds-border-strong text-ds-accent focus:ring-ds-accent" />
        {S.costs.ftb}
      </label>
      {!res ? (
        <p className="mt-3 text-[13px] text-ds-muted">{S.costs.empty}</p>
      ) : (
        <div className="mt-3 divide-y divide-ds-border rounded-ds border border-ds-border px-3.5" aria-live="polite">
          {row(S.costs.ontario, res.ontarioLtt)}
          {ftb && res.ontarioRebate > 0 && row(`${S.costs.rebate} (Ontario)`, res.ontarioRebate, true)}
          {res.torontoMltt !== null && row(S.costs.toronto, res.torontoMltt)}
          {ftb && res.torontoRebate !== null && res.torontoRebate > 0 && row(`${S.costs.rebate} (Toronto)`, res.torontoRebate, true)}
          <div className="flex justify-between py-2.5 text-[15px]">
            <span className="font-medium text-ds-text">{S.costs.total}</span>
            <span className="font-medium tabular-nums text-ds-text">{fmtMoney(res.totalLtt)}</span>
          </div>
          {res.propertyTax !== null && res.propertyTaxRate !== null ? (
            <div className="flex justify-between py-2.5 text-[14px]">
              <span className="text-ds-muted">{S.costs.propertyTax} ({res.propertyTaxYear}, {(res.propertyTaxRate * 100).toFixed(4)}%)</span>
              <span className="tabular-nums text-ds-text">{fmtMoney(res.propertyTax)}</span>
            </div>
          ) : (
            <p className="py-2.5 text-[13px] text-ds-muted">{S.costs.taxVaries}</p>
          )}
        </div>
      )}
      <p className="mt-2 text-[12px] text-ds-muted">
        {fmt(S.costs.asOf, { date: rates.as_of })}{' '}
        <a href={rates.ontario_ltt.source} target="_blank" rel="noreferrer" className="hover:underline">Ontario</a>
        {city === 'toronto' && <> · <a href={rates.toronto_mltt.source} target="_blank" rel="noreferrer" className="hover:underline">Toronto</a></>}
        {rates.property_tax[city] && <>{' · '}<a href={rates.property_tax[city].source} target="_blank" rel="noreferrer" className="hover:underline">Tax rate</a></>}
      </p>
      {rates.trreb_link?.url && (
        <a href={rates.trreb_link.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-ds-accent-text hover:underline">
          {S.costs.prices} <Icon name="external" size={14} />
        </a>
      )}
    </div>
  );
}
