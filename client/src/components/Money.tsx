import { money } from '../format';

/** ₱171,610.25 with the centavos dimmed, like the reference design. */
export default function Money({ value, className = '' }: { value: number; className?: string }) {
  const s = money(value);
  const dot = s.lastIndexOf('.');
  return (
    <span className={`money num ${className}`}>
      {dot > 0 ? <>{s.slice(0, dot)}<span className="cents">{s.slice(dot)}</span></> : s}
    </span>
  );
}
