import { useId } from 'react';

/**
 * Salapi mark: an "S" woven through the peso sign's double bar (₱),
 * so it reads as both the name and a currency symbol.
 * `tile` = glowing mark on the dark rounded tile (app icon); `flat` = mark only.
 */
export default function Logo({ size = 36, variant = 'tile', className }: { size?: number; variant?: 'tile' | 'flat'; className?: string }) {
  const id = useId().replace(/:/g, '');
  const bg = '#0b0f0d';
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" className={className} role="img" aria-label="Salapi">
      <defs>
        <linearGradient id={`g${id}`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#86f7bb" />
          <stop offset="1" stopColor="#22b366" />
        </linearGradient>
        <filter id={`f${id}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="1.4" result="b" />
          <feComponentTransfer in="b" result="b2"><feFuncA type="linear" slope="0.8" /></feComponentTransfer>
          <feMerge><feMergeNode in="b2" /><feMergeNode in="SourceGraphic" /></feMerge>
        </filter>
      </defs>
      {variant === 'tile' && <rect x="0.75" y="0.75" width="46.5" height="46.5" rx="12" fill={bg} stroke="#1f3a2e" strokeWidth="1.5" />}
      <g filter={variant === 'tile' ? `url(#f${id})` : undefined} fill="none" strokeLinecap="round">
        <path d="M31.2 13.6 A7.6 7.6 0 1 0 24 24 A7.6 7.6 0 1 1 16.8 34.4" stroke={`url(#g${id})`} strokeWidth="4" />
        {/* thin gaps where the bars cross the S, so they read as woven through it */}
        <path d="M12.5 18.6 H35.5 M12.5 29.4 H35.5" stroke={variant === 'tile' ? bg : 'var(--logo-gap, #070908)'} strokeWidth="4.6" />
        <path d="M12.5 18.6 H35.5 M12.5 29.4 H35.5" stroke={`url(#g${id})`} strokeWidth="2.4" />
      </g>
    </svg>
  );
}
