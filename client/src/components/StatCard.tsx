import React from 'react';
import { LucideIcon } from 'lucide-react';

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'navy' | 'blue' | 'green' | 'amber' | 'red' | 'slate';
  onClick?: () => void;
}

const toneClasses: Record<NonNullable<StatCardProps['tone']>, string> = {
  navy: 'bg-[#172554]/10 text-[#172554]',
  blue: 'bg-blue-50 text-[#2563EB]',
  green: 'bg-emerald-50 text-[#16A34A]',
  amber: 'bg-amber-50 text-[#F59E0B]',
  red: 'bg-red-50 text-[#DC2626]',
  slate: 'bg-slate-100 text-slate-700',
};

export function StatCard({ title, value, subtitle, icon: Icon, tone = 'blue', onClick }: StatCardProps) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`w-full text-left bg-white rounded-xl border border-slate-200/80 p-4 sm:p-5 shadow-sm transition-all ${
        onClick ? 'hover:border-[#2563EB]/40 hover:shadow-md cursor-pointer' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium text-slate-500 truncate">{title}</p>
          <p className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 break-words">
            {value}
          </p>
          {subtitle && <p className="mt-1 text-xs text-slate-500 truncate">{subtitle}</p>}
        </div>
        <div className={`shrink-0 p-2.5 rounded-lg ${toneClasses[tone]}`}>
          <Icon className="w-5 h-5" />
        </div>
      </div>
    </Wrapper>
  );
}
