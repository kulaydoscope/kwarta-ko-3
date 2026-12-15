interface KwartaKoEmblemProps {
  size?: number;
  className?: string;
}

/**
 * Minimalist flat green KwartaKo "K" emblem (strictly zero Peso sign).
 */
export function KwartaKoEmblem({ size = 36, className = '' }: KwartaKoEmblemProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect width="36" height="36" rx="8" fill="#00A651" />
      <path
        d="M11 8H14.2V16.6L21.2 8H25.2L17.4 17.5L25.5 28H21.3L14.2 18.7V28H11V8Z"
        fill="white"
      />
    </svg>
  );
}

export function KwartaKoBrand({
  size = 36,
  showWordmark = true,
}: {
  size?: number;
  showWordmark?: boolean;
  interactive?: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <KwartaKoEmblem size={size} />
      {showWordmark && (
        <span className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
          Kwarta<span className="text-[#00A651]">Ko</span>
        </span>
      )}
    </div>
  );
}
