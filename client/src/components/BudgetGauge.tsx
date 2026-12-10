import { Link } from 'react-router-dom';
import { useApi } from '../hooks';
import { moneyShort, thisMonth } from '../format';
import type { BudgetRow } from '../types';

/** Semicircle gauge: total spent vs total budgeted this month. */
export default function BudgetGauge({ refreshKey }: { refreshKey: string }) {
  const { data } = useApi<BudgetRow[]>(`/budgets?month=${thisMonth()}&r=${refreshKey}`);
  const budgeted = (data ?? []).filter((b) => b.monthly_limit);
  const limit = budgeted.reduce((s, b) => s + (b.monthly_limit ?? 0), 0);
  const spent = budgeted.reduce((s, b) => s + b.spent, 0);
  const pct = limit ? spent / limit : 0;
  const status = pct > 1 ? 'over' : pct >= 0.8 ? 'warning' : 'ok';

  // Arc from 180° to 0°, radius 70, centered at (80, 80)
  const r = 70;
  const len = Math.PI * r;
  const shown = Math.min(pct, 1);

  return (
    <div className="gauge">
      <svg viewBox="0 0 160 88" aria-hidden="true">
        <path d={`M 10 80 A ${r} ${r} 0 0 1 150 80`} className="gauge-track" />
        {limit > 0 && (
          <path d={`M 10 80 A ${r} ${r} 0 0 1 150 80`} className={`gauge-fill ${status}`}
            strokeDasharray={`${len * shown} ${len}`} />
        )}
      </svg>
      {limit > 0 ? (
        <div className="gauge-text">
          <strong>{moneyShort(spent)} <span>/ {moneyShort(limit)}</span></strong>
          <span>
            {status === 'over' ? 'Over budget this month' : status === 'warning' ? 'Near your monthly budget' : `${Math.round(pct * 100)}% of monthly budget used`}
          </span>
        </div>
      ) : (
        <div className="gauge-text">
          <strong>No budget yet</strong>
          <Link to="/budgets">Set monthly limits</Link>
        </div>
      )}
    </div>
  );
}
