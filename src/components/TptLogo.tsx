import React, { useEffect, useState } from 'react';
import { sanitizeLogoUrl } from '../shared/cryptoHelpers';

export const DEFAULT_BRAND_LOGO_URL = '/assets/aistudio/worm_f8ecd05b.jpeg';

interface TptLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  brandName?: string;
  logoUrl?: string;
  className?: string;
}

export const TptLogo: React.FC<TptLogoProps> = ({
  size = 'md',
  showWordmark = true,
  brandName = 'WormGPT',
  logoUrl = DEFAULT_BRAND_LOGO_URL,
  className = '',
}) => {
  const safeLogoUrl = sanitizeLogoUrl(logoUrl) || DEFAULT_BRAND_LOGO_URL;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [safeLogoUrl]);

  const iconDim = size === 'lg' ? 48 : size === 'sm' ? 26 : 32;
  const textClass =
    size === 'lg'
      ? 'text-3xl font-bold tracking-tight'
      : size === 'sm'
      ? 'text-base font-semibold tracking-tight'
      : 'text-lg font-semibold tracking-tight';

  const displayBrand = brandName || 'WormGPT';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0 ${className}`}>
      {safeLogoUrl && !imgFailed ? (
        <img
          src={safeLogoUrl}
          alt={`${displayBrand} logo`}
          width={iconDim}
          height={iconDim}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="shrink-0 rounded-lg border border-[#242429] bg-black object-cover"
          style={{ width: iconDim, height: iconDim }}
        />
      ) : (
        <svg
          width={iconDim}
          height={iconDim}
          viewBox="0 0 32 32"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="shrink-0"
        >
          <rect
            x="1"
            y="1"
            width="30"
            height="30"
            rx="7"
            fill="#111115"
            stroke="#222228"
            strokeWidth="1.5"
          />
          <path
            d="M8.5 10.5H23.5M16 10.5V22.5"
            stroke="#FAFAFA"
            strokeWidth="2.4"
            strokeLinecap="square"
          />
          <path
            d="M11 16.5H13.5M18.5 16.5H21"
            stroke="#EF4444"
            strokeWidth="2.4"
            strokeLinecap="square"
          />
        </svg>
      )}
      {showWordmark && (
        <span className={`font-display text-[#FAFAFA] ${textClass}`}>{displayBrand}</span>
      )}
    </span>
  );
};
