'use client';

import { Bird, Cat, Dog, PawPrint, Rabbit } from 'lucide-react';
import { cn } from '@/lib/utils';

export function SpeciesAvatar({
  species,
  size = 'md',
  className,
}: {
  species: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const s = (species || '').toLowerCase();
  const Icon =
    s.includes('canine') || s.includes('dog')
      ? Dog
      : s.includes('feline') || s.includes('cat')
      ? Cat
      : s.includes('rabbit') || s.includes('bunny')
      ? Rabbit
      : s.includes('avian') || s.includes('bird')
      ? Bird
      : PawPrint;

  const boxSize =
    size === 'lg' ? 'w-16 h-16 rounded-2xl' : size === 'sm' ? 'w-11 h-11 rounded-xl' : 'w-14 h-14 rounded-2xl';
  const iconSize = size === 'lg' ? 'h-8 w-8' : size === 'sm' ? 'h-5 w-5' : 'h-7 w-7';

  return (
    <div
      className={cn(
        boxSize,
        'bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0',
        className
      )}
      aria-hidden="true"
    >
      <Icon className={iconSize} />
    </div>
  );
}
