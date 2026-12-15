import { getCategoryVisual } from '../lib/categoryIcons';
import type { CategoryRecord } from '../types/finance';

interface CategoryBadgeProps {
  category: string;
  categories?: CategoryRecord[];
  showLabel?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function CategoryBadge({
  category,
  categories = [],
  showLabel = true,
  size = 'sm',
  className = '',
}: CategoryBadgeProps) {
  const { Icon, color } = getCategoryVisual(category, categories);
  const boxSize = size === 'sm' ? 'w-6 h-6' : 'w-7 h-7';
  const iconSize = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <span className={`inline-flex items-center gap-2 min-w-0 ${className}`}>
      <span
        aria-hidden="true"
        className={`${boxSize} rounded-md flex items-center justify-center shrink-0 border border-slate-200/70 dark:border-slate-700/70`}
        style={{
          color,
          backgroundColor: `${color}16`,
        }}
      >
        <Icon className={iconSize} strokeWidth={1.85} />
      </span>
      {showLabel && (
        <span className="truncate text-slate-700 dark:text-slate-200 font-medium">{category}</span>
      )}
    </span>
  );
}
