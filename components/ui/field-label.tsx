'use client';

import * as React from 'react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';

interface FieldLabelProps extends React.ComponentPropsWithoutRef<typeof Label> {
  required?: boolean;
  optional?: boolean;
}

export function FieldLabel({
  children,
  required,
  optional,
  className,
  ...props
}: FieldLabelProps) {
  return (
    <Label
      className={cn('text-xs font-semibold text-slate-700 flex items-center gap-1', className)}
      {...props}
    >
      <span>{children}</span>
      {required && (
        <span className="text-red-600 font-bold" aria-hidden="true">
          *
        </span>
      )}
      {optional && (
        <span className="text-[10px] font-normal text-slate-400">(Optional)</span>
      )}
    </Label>
  );
}

export function FieldError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[11px] font-medium text-red-600 mt-1">
      {message}
    </p>
  );
}

export function fieldErrorClass(hasError: boolean): string {
  return hasError
    ? 'border-red-500 focus-visible:ring-red-500 bg-red-50/30'
    : '';
}
