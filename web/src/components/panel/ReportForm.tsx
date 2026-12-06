import { useState, type FormEvent } from 'react';
import { z } from 'zod';
import type { AreaRecord } from '@/api/types';
import { ApiError } from '@/api/client';
import { Alert, Button, Dialog, Input, Select } from '@/components/ui';
import { useReport } from '@/hooks/api';
import { S } from '@/lib/strings';

const schema = z.object({
  comment: z.string().trim().min(1, 'Tell us what looks wrong').max(1000, 'At most 1,000 characters'),
  email: z.union([z.literal(''), z.email('Enter a valid email or leave it empty').max(254)]),
});

/** FR-20: metric, comment (≤ 1,000), optional email, hidden honeypot. */
export function ReportForm({ area, open, onClose }: { area: AreaRecord; open: boolean; onClose: () => void }) {
  const [metric, setMetric] = useState('');
  const [comment, setComment] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const report = useReport();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const r = schema.safeParse({ comment, email });
    if (!r.success) {
      setErrors(Object.fromEntries(r.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    report.mutate({ area_id: area.id, comment: r.data.comment, ...(metric ? { metric } : {}), ...(r.data.email ? { email: r.data.email } : {}), ...(website ? { website } : {}) });
  };
  const close = () => {
    onClose();
    if (report.isSuccess) {
      report.reset();
      setComment('');
      setEmail('');
      setMetric('');
    }
  };

  return (
    <Dialog open={open} onClose={close} title={`${S.report.title}: ${area.name}`}>
      {report.isSuccess ? (
        <div className="space-y-4">
          <Alert tone="success">{S.report.thanks}</Alert>
          <div className="flex justify-end"><Button variant="secondary" onClick={close}>{S.compare.close}</Button></div>
        </div>
      ) : (
        <form onSubmit={submit} noValidate className="space-y-4">
          {report.isError && <Alert tone="error">{report.error instanceof ApiError ? report.error.message : 'Something went wrong'}</Alert>}
          <Select
            label={S.report.metric}
            value={metric}
            onChange={(e) => setMetric(e.target.value)}
            options={[{ value: '', label: S.report.metricAny }, ...Object.entries(area.metrics).map(([id, m]) => ({ value: id, label: m.label }))]}
          />
          <div>
            <label htmlFor="report-comment" className="block text-[13px] font-medium text-ds-muted">{S.report.comment}</label>
            <textarea
              id="report-comment"
              rows={4}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              aria-invalid={!!errors.comment}
              aria-describedby={errors.comment ? 'report-comment-error' : 'report-comment-hint'}
              className="mt-1.5 w-full rounded-ds border border-ds-border bg-ds-canvas px-3.5 py-3 text-[15px] text-ds-text focus:border-ds-accent focus:ring-0"
            />
            {errors.comment ? (
              <p id="report-comment-error" role="alert" className="mt-1 text-[13px] text-ds-danger">{errors.comment}</p>
            ) : (
              <p id="report-comment-hint" className="mt-1 text-[13px] tabular-nums text-ds-muted">{comment.length} / 1,000</p>
            )}
          </div>
          <Input label={S.report.email} type="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} maxLength={254} autoComplete="email" />
          <div aria-hidden="true" className="absolute left-[-10000px] h-px w-px overflow-hidden">
            <label htmlFor="report-website">Website</label>
            <input id="report-website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={close}>{S.report.cancel}</Button>
            <Button type="submit" loading={report.isPending}>{S.report.submit}</Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
