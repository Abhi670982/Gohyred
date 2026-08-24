import { cn } from '@/lib/utils';

type BadgeVariant = 'popular' | 'savings' | 'enterprise' | 'new';

interface PricingBadgeProps {
  label: string;
  variant?: BadgeVariant;
  className?: string;
}

const variantStyles: Record<BadgeVariant, string> = {
  popular:    'bg-primary/10 dark:bg-primary/15 text-primary border-primary/30 dark:border-primary/25 hover:bg-primary/20 hover:border-primary/50 hover:shadow-2xs transition-all duration-200',
  savings:    'bg-emerald-500/10 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/35 dark:border-emerald-500/25 hover:bg-emerald-500/20 hover:border-emerald-500/50 hover:shadow-2xs transition-all duration-200',
  enterprise: 'bg-purple-500/10 dark:bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/35 dark:border-purple-500/25 hover:bg-purple-500/20 hover:border-purple-500/50 hover:shadow-2xs transition-all duration-200',
  new:        'bg-amber-500/10 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/35 dark:border-amber-500/25 hover:bg-amber-500/20 hover:border-amber-500/50 hover:shadow-2xs transition-all duration-200',
};

export function PricingBadge({ label, variant = 'popular', className }: PricingBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border',
        variantStyles[variant],
        className
      )}
    >
      {label}
    </span>
  );
}
