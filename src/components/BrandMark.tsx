import { useState } from 'react';

interface BrandMarkProps {
  logoUrl?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

export const OFFICIAL_LOGO_WEBP = '/logo-192.webp';
export const OFFICIAL_LOGO_PNG = '/pwa-192x192.png';

export function BrandMark({
  logoUrl = OFFICIAL_LOGO_WEBP,
  size = 'md',
  className = '',
}: BrandMarkProps) {
  const [src, setSrc] = useState(logoUrl || OFFICIAL_LOGO_WEBP);
  const [imgError, setImgError] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-9 h-9'
      : size === 'lg'
        ? 'w-20 h-20'
        : size === 'xl'
          ? 'w-28 h-28'
          : 'w-11 h-11';

  const activeSrc = logoUrl && logoUrl !== OFFICIAL_LOGO_WEBP && !imgError ? logoUrl : src;

  return (
    <div
      className={`${dims} rounded-xl overflow-hidden border border-[#C59B27]/50 bg-[#090B10] flex items-center justify-center shrink-0 shadow-sm ${className}`}
    >
      {!imgError ? (
        <img
          src={activeSrc}
          alt="MUZAMMIL COLLECTION Official Logo"
          referrerPolicy="no-referrer"
          onError={() => {
            if (activeSrc !== OFFICIAL_LOGO_PNG) {
              setSrc(OFFICIAL_LOGO_PNG);
            } else {
              setImgError(true);
            }
          }}
          className="w-full h-full object-contain bg-[#090B10]"
        />
      ) : (
        <svg viewBox="0 0 64 64" className="w-3/4 h-3/4 text-[#D4AF37]" fill="none">
          <path d="M19 21L22 14L27 18L32 12L37 18L42 14L45 21H19Z" fill="currentColor" />
          <rect x="18" y="25" width="28" height="24" rx="4" stroke="currentColor" strokeWidth="2.5" />
          <path d="M24 42V31L32 38L40 31V42" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </div>
  );
}
