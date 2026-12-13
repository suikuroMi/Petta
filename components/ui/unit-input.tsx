'use client';

import * as React from 'react';
import { cn } from '@/lib/utils';

export interface UnitInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  unit: string;
}

export const UnitInput = React.forwardRef<HTMLInputElement, UnitInputProps>(
  ({ className, unit, type = 'number', ...props }, ref) => {
    return (
      <div className="relative flex items-center">
        <input
          ref={ref}
          type={type}
          className={cn(
            'flex h-11 lg:h-9 w-full rounded-lg border border-slate-200 bg-white pl-3 pr-14 py-1.5 text-sm text-slate-900 shadow-xs placeholder:text-slate-400 focus-visible:outline-none focus-visible:border-emerald-500 focus-visible:ring-2 focus-visible:ring-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50',
            className
          )}
          {...props}
        />
        <span className="pointer-events-none absolute right-2 rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-600">
          {unit}
        </span>
      </div>
    );
  }
);
UnitInput.displayName = 'UnitInput';
