import { useId } from 'react';
import { Area, AreaChart, ResponsiveContainer, YAxis } from 'recharts';

/** Decorative trend inside a KPI card. Values are also stated in the card text. */
export default function Sparkline({ data, color }: { data: number[]; color: string }) {
  const id = useId().replace(/:/g, '');
  const points = data.map((v, i) => ({ i, v }));
  return (
    <div className="sparkline" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <YAxis hide domain={['dataMin', 'dataMax']} />
          <Area type="monotone" dataKey="v" stroke={color} strokeWidth={2} fill={`url(#g${id})`}
            isAnimationActive={false} dot={false} style={{ filter: `drop-shadow(0 0 6px ${color}88)` }} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
