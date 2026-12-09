import React, { useEffect, useState } from 'react';

interface SunMedXMarkProps {
  className?: string;
  size?: number;
}

/**
 * Unique SunMedX "Helios Pulse Aperture" emblem:
 * Deep royal indigo housing (#1A1759) with dual institutional crimson (#D9232E) and clinical-teal (#14B8A6)
 * orbital arcs framing a precision biomedical cross and telemetry pulse node.
 */
export const SunMedXMark: React.FC<SunMedXMarkProps> = ({ className = '', size = 36 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <rect x="2" y="2" width="60" height="60" rx="16" fill="#1A1759" />
    <rect x="3" y="3" width="58" height="58" rx="15" stroke="#353096" strokeWidth="1.5" />
    {/* Dual orbital aperture arcs */}
    <path
      d="M16 24.5C18.9 16.9 26.2 12 34.5 12C41.8 12 48.2 15.9 51.6 21.8"
      stroke="#D9232E"
      strokeWidth="4.2"
      strokeLinecap="round"
    />
    <path
      d="M48 39.5C45.1 47.1 37.8 52 29.5 52C22.2 52 15.8 48.1 12.4 42.2"
      stroke="#14B8A6"
      strokeWidth="4.2"
      strokeLinecap="round"
    />
    {/* Precision orbital terminal nodes */}
    <circle cx="51.8" cy="22.2" r="3.2" fill="#D9232E" />
    <circle cx="12.2" cy="41.8" r="3.2" fill="#14B8A6" />
    {/* Central clinical cross + telemetry heartbeat aperture */}
    <path
      d="M28.5 19.5C28.5 18.4 29.4 17.5 30.5 17.5H33.5C34.6 17.5 35.5 18.4 35.5 19.5V28.5H44.5C45.6 28.5 46.5 29.4 46.5 30.5V33.5C46.5 34.6 45.6 35.5 44.5 35.5H35.5V44.5C35.5 45.6 34.6 46.5 33.5 46.5H30.5C29.4 46.5 28.5 45.6 28.5 44.5V35.5H19.5C18.4 35.5 17.5 34.6 17.5 33.5V30.5C17.5 29.4 18.4 28.5 19.5 28.5H28.5V19.5Z"
      fill="#FFFFFF"
    />
    <path
      d="M20.5 32H26.4L29.1 26.2L33.2 38.2L36.2 32H43.5"
      stroke="#1A1759"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const SunMedXLogo: React.FC<{
  compact?: boolean;
  darkText?: boolean;
  subtitle?: string;
  brandName?: string;
  logoUrl?: string;
  accentColor?: string;
}> = ({
  compact = false,
  darkText = false,
  subtitle,
  brandName,
  logoUrl,
  accentColor = '#D9232E',
}) => {
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [logoUrl]);

  const trimmedBrand = brandName?.trim() || '';
  const isCustomBrand = Boolean(trimmedBrand && trimmedBrand !== 'SunMedX');
  const markSize = compact ? 32 : 36;

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 min-w-0">
      {logoUrl && !imgFailed ? (
        <img
          src={logoUrl}
          alt={trimmedBrand || 'Tenant brand logo'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{ width: markSize, height: markSize }}
          className="shrink-0 rounded-lg bg-white/95 object-contain p-0.5"
        />
      ) : (
        <SunMedXMark size={markSize} />
      )}
      {!compact && (
        <div className="flex flex-col leading-none min-w-0">
          {isCustomBrand ? (
            <span
              className={`font-display text-[16px] font-bold tracking-tight truncate max-w-[165px] ${
                darkText ? 'text-[#211D70] dark:text-white' : 'text-white'
              }`}
            >
              {trimmedBrand}
            </span>
          ) : (
            <span
              className={`font-display text-[17px] font-bold tracking-tight whitespace-nowrap ${
                darkText ? 'text-[#211D70] dark:text-white' : 'text-white'
              }`}
            >
              SunMed<span style={{ color: accentColor }}>X</span>
            </span>
          )}
          {subtitle && (
            <span
              className={`mt-0.5 text-[10px] font-medium tracking-wide truncate max-w-[165px] ${
                darkText ? 'text-slate-500 dark:text-slate-400' : 'text-indigo-200/80'
              }`}
            >
              {subtitle}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
