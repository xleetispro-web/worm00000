import React, { useEffect, useId, useState } from 'react';
import { sanitizeLogoUrl } from '../shared/cryptoHelpers';

export const DEFAULT_BRAND_LOGO_URL = '/assets/aistudio/worm_f8ecd05b.jpeg';

interface TptLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  showWordmark?: boolean;
  brandName?: string;
  logoUrl?: string;
  layout?: 'horizontal' | 'stacked';
  className?: string;
}

/**
 * Precision 6-fold symmetric crimson hexagonal-knot emblem for WormGPT.
 * Infinite vector sharpness at every size (header 30px through hero/showcase 104px)
 * with zero JPEG artifacts or pixelation.
 */
const WormGptVectorEmblem: React.FC<{ size: number; glow?: boolean }> = ({ size, glow = false }) => {
  const uid = useId().replace(/:/g, '');
  const gradId = `worm-grad-${uid}`;
  const bgId = `worm-bg-${uid}`;
  const glowId = `worm-glow-${uid}`;

  // Six identical interlocking crimson loops rotated 60deg around (100, 100)
  // forming a crisp central hexagon and six smooth rounded outer petals.
  const angles = [0, 60, 120, 180, 240, 300];

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="WormGPT Emblem"
      className="shrink-0 overflow-visible"
      style={{
        width: size,
        height: size,
        filter: glow ? 'drop-shadow(0 0 18px rgba(239, 68, 68, 0.42))' : 'drop-shadow(0 0 8px rgba(239, 68, 68, 0.25))',
      }}
    >
      <defs>
        <linearGradient id={gradId} x1="20" y1="15" x2="180" y2="185" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FF3B53" />
          <stop offset="50%" stopColor="#EF4444" />
          <stop offset="100%" stopColor="#C81E2B" />
        </linearGradient>
        <radialGradient id={bgId} cx="50%" cy="45%" r="58%">
          <stop offset="0%" stopColor="#1A090D" />
          <stop offset="68%" stopColor="#0A0A0E" />
          <stop offset="100%" stopColor="#050507" />
        </radialGradient>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#EF4444" stopOpacity="0.24" />
          <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Precision rounded obsidian emblem housing */}
      <rect
        x="6"
        y="6"
        width="188"
        height="188"
        rx="44"
        fill={`url(#${bgId})`}
        stroke="#EF4444"
        strokeOpacity="0.38"
        strokeWidth="3"
      />
      <circle cx="100" cy="100" r="80" fill={`url(#${glowId})`} />

      {/* Mathematically exact 6-fold symmetric open hexagonal swirl knot */}
      <g
        stroke={`url(#${gradId})`}
        strokeWidth="10.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      >
        {angles.map((deg) => (
          <g key={deg} transform={`rotate(${deg} 100 100)`}>
            <path d="M 88.45 80 L 131.75 80 A 25 25 0 1 0 110.10 42.50 L 76.91 100" />
          </g>
        ))}
      </g>
    </svg>
  );
};

export const TptLogo: React.FC<TptLogoProps> = ({
  size = 'md',
  showWordmark = true,
  brandName = 'WormGPT',
  logoUrl = DEFAULT_BRAND_LOGO_URL,
  layout = 'horizontal',
  className = '',
}) => {
  const safeLogoUrl = sanitizeLogoUrl(logoUrl);
  const useCustomImage =
    Boolean(safeLogoUrl) &&
    safeLogoUrl !== DEFAULT_BRAND_LOGO_URL &&
    !safeLogoUrl.endsWith('/worm_f8ecd05b.jpeg');

  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [safeLogoUrl]);

  const iconDim =
    size === '2xl'
      ? 124
      : size === 'xl'
      ? 88
      : size === 'lg'
      ? 66
      : size === 'sm'
      ? 32
      : 40;

  const textClass =
    size === '2xl'
      ? 'text-4xl sm:text-6xl font-bold tracking-tight'
      : size === 'xl'
      ? 'text-3xl sm:text-5xl font-bold tracking-tight'
      : size === 'lg'
      ? 'text-3xl sm:text-4xl font-bold tracking-tight'
      : size === 'sm'
      ? 'text-base font-semibold tracking-tight'
      : 'text-lg font-semibold tracking-tight';

  const gapClass =
    layout === 'stacked'
      ? 'flex-col justify-center gap-4 text-center'
      : size === 'lg' || size === 'xl' || size === '2xl'
      ? 'gap-3.5 sm:gap-4'
      : 'gap-2.5';

  const displayBrand = brandName || 'WormGPT';
  const showGlow = size === 'lg' || size === 'xl' || size === '2xl';

  return (
    <span
      data-testid="wormgpt-brand-logo"
      className={`inline-flex items-center select-none whitespace-nowrap shrink-0 ${gapClass} ${className}`}
    >
      {useCustomImage && !imgFailed ? (
        <img
          src={safeLogoUrl}
          alt={`${displayBrand} logo`}
          width={iconDim}
          height={iconDim}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="shrink-0 rounded-xl border border-[#EF4444]/35 bg-[#060608] object-cover shadow-[0_0_24px_rgba(239,68,68,0.22)]"
          style={{ width: iconDim, height: iconDim }}
        />
      ) : (
        <WormGptVectorEmblem size={iconDim} glow={showGlow} />
      )}
      {showWordmark && (
        <span className={`font-display text-[#FAFAFA] ${textClass}`}>{displayBrand}</span>
      )}
    </span>
  );
};
