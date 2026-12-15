import { useEffect, useState } from 'react';
import { Banknote, Landmark, Wallet } from 'lucide-react';
import { CATEGORY_ICON_MAP, type CategoryIconKey } from '../lib/categoryIcons';
import type { InstitutionKey } from '../types/finance';

interface InstitutionLogoProps {
  institutionKey?: InstitutionKey;
  name: string;
  iconKey?: string;
  color?: string;
  customImageUrl?: string;
  customImageDataUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

const OFFICIAL_LOGO_ASSETS: Partial<Record<InstitutionKey, { src: string; wide?: boolean }>> = {
  bpi: { src: '/logos/bpi.svg', wide: true },
  bdo: { src: '/logos/bdo.svg', wide: true },
  gcash: { src: '/logos/gcash.svg', wide: true },
  gotyme: { src: '/logos/gotyme.svg', wide: true },
  maribank: { src: '/logos/maribank-icon.png', wide: false },
  shopee: { src: '/logos/shopee.svg', wide: false },
  tiktok: { src: '/logos/tiktok.svg', wide: false },
};

export function InstitutionLogo({
  institutionKey,
  name,
  iconKey,
  color = '#0F766E',
  customImageUrl,
  customImageDataUrl,
  size = 'md',
}: InstitutionLogoProps) {
  const imageSrc = customImageUrl || customImageDataUrl;
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [imageSrc]);

  const heightCls = size === 'sm' ? 'h-7' : size === 'lg' ? 'h-11' : 'h-9';
  const squareWidthCls = size === 'sm' ? 'w-7' : size === 'lg' ? 'w-11' : 'w-9';
  const wideWidthCls =
    size === 'sm'
      ? 'min-w-[44px] max-w-[60px]'
      : size === 'lg'
        ? 'min-w-[64px] max-w-[84px]'
        : 'min-w-[54px] max-w-[72px]';
  const iconCls = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';

  if (imageSrc && !imgError) {
    return (
      <div
        className={`${squareWidthCls} ${heightCls} rounded-lg bg-white border border-slate-200 dark:border-slate-700 p-1 flex items-center justify-center shrink-0 overflow-hidden`}
      >
        <img
          src={imageSrc}
          alt={`${name} logo`}
          onError={() => setImgError(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  const asset = institutionKey ? OFFICIAL_LOGO_ASSETS[institutionKey] : undefined;
  if (asset) {
    return (
      <div
        className={`${asset.wide ? `${wideWidthCls} px-1.5 py-1` : `${squareWidthCls} p-1`} ${heightCls} rounded-lg bg-white border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0 overflow-hidden`}
      >
        <img src={asset.src} alt={`${name} official logo`} className="max-h-full max-w-full object-contain" />
      </div>
    );
  }

  if (institutionKey === 'cash') {
    return (
      <div
        aria-hidden="true"
        className={`${squareWidthCls} ${heightCls} rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 text-[#00A651] flex items-center justify-center shrink-0`}
      >
        <Banknote className={iconCls} strokeWidth={1.85} />
      </div>
    );
  }

  if (institutionKey === 'loan') {
    return (
      <div
        aria-hidden="true"
        className={`${squareWidthCls} ${heightCls} rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/70 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0`}
      >
        <Landmark className={iconCls} strokeWidth={1.85} />
      </div>
    );
  }

  const mappedIcon = iconKey && iconKey in CATEGORY_ICON_MAP ? CATEGORY_ICON_MAP[iconKey as CategoryIconKey] : Wallet;
  const IconComp = mappedIcon;

  return (
    <div
      aria-hidden="true"
      className={`${squareWidthCls} ${heightCls} rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0`}
      style={{ color, backgroundColor: `${color}18` }}
    >
      <IconComp className={iconCls} strokeWidth={1.85} />
    </div>
  );
}
