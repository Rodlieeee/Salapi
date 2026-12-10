import { monthLabel, shiftMonth, thisMonth } from '../format';

export default function MonthPicker({ value, onChange }: { value: string; onChange: (m: string) => void }) {
  return (
    <div className="month-picker">
      <button className="icon-btn" onClick={() => onChange(shiftMonth(value, -1))} aria-label="Previous month">‹</button>
      <span>{monthLabel(value)}</span>
      <button className="icon-btn" onClick={() => onChange(shiftMonth(value, 1))} aria-label="Next month">›</button>
      {value !== thisMonth() && <button className="link-btn" onClick={() => onChange(thisMonth())}>Today</button>}
    </div>
  );
}
