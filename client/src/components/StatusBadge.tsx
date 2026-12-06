import React from 'react';

interface BadgeProps {
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  children: React.ReactNode;
}

const variants: Record<NonNullable<BadgeProps['variant']>, string> = {
  success: 'bg-emerald-50 text-[#16A34A] border-emerald-200',
  warning: 'bg-amber-50 text-amber-700 border-amber-200',
  danger: 'bg-red-50 text-[#DC2626] border-red-200',
  info: 'bg-blue-50 text-[#2563EB] border-blue-200',
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
};

export function StatusBadge({ variant = 'neutral', children }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap ${variants[variant]}`}
    >
      {children}
    </span>
  );
}
