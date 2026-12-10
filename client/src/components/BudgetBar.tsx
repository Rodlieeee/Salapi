import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import type { BudgetRow } from '../types';
import { money } from '../format';

const STATUS = {
  ok: { label: 'On track', Icon: CheckCircle2 },
  warning: { label: 'Near limit', Icon: AlertTriangle },
  over: { label: 'Over budget', Icon: XCircle },
  none: { label: '', Icon: CheckCircle2 },
};

export default function BudgetBar({ b }: { b: BudgetRow }) {
  const pct = b.pct ?? 0;
  const left = (b.monthly_limit ?? 0) - b.spent;
  const { label, Icon } = STATUS[b.status];
  return (
    <div className={`budget budget-${b.status}`}>
      <div className="budget-head">
        <span className="dot" style={{ background: b.color }} />
        <span className="budget-name">{b.name}</span>
        <span className="budget-figures">
          <strong>{money(b.spent)}</strong> / {money(b.monthly_limit ?? 0)}
        </span>
      </div>
      <div className="bar" role="progressbar" aria-valuenow={Math.round(pct * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${b.name} budget`}>
        <div className="bar-fill" style={{ width: `${Math.min(pct, 1) * 100}%` }} />
      </div>
      <div className="budget-foot">
        <span className="budget-status"><Icon size={13} /> {label} · {Math.round(pct * 100)}%</span>
        <span>{left >= 0 ? `${money(left)} left` : `${money(-left)} over`}</span>
      </div>
    </div>
  );
}
