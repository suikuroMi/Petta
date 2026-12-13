'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, PawPrint, Search, X } from 'lucide-react';
import type { Pet } from '@/types';
import { cn } from '@/lib/utils';

interface PetMultiSelectProps {
  pets: Pet[];
  selectedPetIds: number[];
  onChange: (petIds: number[]) => void;
  placeholder?: string;
  emptyText?: string;
  maxSelection?: number;
  disabled?: boolean;
  invalid?: boolean;
  showOwnerSubLabel?: boolean;
  className?: string;
}

export function formatAppointmentPetNames(appt: {
  pet_id: number;
  pet_name?: string;
  pet_names?: string[];
}): string {
  if (appt.pet_names && appt.pet_names.length > 0) {
    return appt.pet_names.join(', ');
  }
  return appt.pet_name || `Pet #${appt.pet_id}`;
}

export function PetMultiSelect({
  pets,
  selectedPetIds,
  onChange,
  placeholder = 'Select one or more pets...',
  emptyText = 'No matching pets found.',
  maxSelection = 10,
  disabled = false,
  invalid = false,
  showOwnerSubLabel = false,
  className,
}: PetMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const uniqueSelectedIds = useMemo(() => {
    const validIds = new Set(pets.map((p) => p.pet_id));
    return Array.from(new Set(selectedPetIds)).filter((id) => validIds.has(id));
  }, [pets, selectedPetIds]);

  const selectedPets = useMemo(
    () =>
      uniqueSelectedIds
        .map((id) => pets.find((p) => p.pet_id === id))
        .filter((p): p is Pet => Boolean(p)),
    [pets, uniqueSelectedIds]
  );

  const filteredPets = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return pets;
    return pets.filter((p) => {
      const hay = `${p.name} ${p.species} ${p.breed} ${p.owner_name ?? ''} #${p.pet_id}`.toLowerCase();
      return hay.includes(q);
    });
  }, [pets, query]);

  const togglePet = (petId: number) => {
    if (disabled) return;
    if (uniqueSelectedIds.includes(petId)) {
      onChange(uniqueSelectedIds.filter((id) => id !== petId));
      return;
    }
    if (uniqueSelectedIds.length >= maxSelection) return;
    onChange([...uniqueSelectedIds, petId]);
  };

  return (
    <div className={cn('space-y-1.5', className)}>
      <div
        className={cn(
          'rounded-lg border bg-white px-2.5 py-2 shadow-2xs transition-colors',
          invalid ? 'border-red-400' : 'border-slate-200',
          disabled && 'opacity-60 cursor-not-allowed bg-slate-50'
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex flex-1 flex-wrap items-center gap-1.5 min-w-0">
            {selectedPets.length === 0 ? (
              <span className="text-xs text-slate-400 px-0.5">{placeholder}</span>
            ) : (
              selectedPets.map((pet) => (
                <span
                  key={pet.pet_id}
                  data-testid={`selected-pet-chip-${pet.pet_id}`}
                  className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-900"
                >
                  <PawPrint className="h-3 w-3 text-emerald-700 shrink-0" />
                  <span className="truncate max-w-[14rem]">
                    {pet.name} ({pet.species})
                  </span>
                  {!disabled && (
                    <button
                      type="button"
                      aria-label={`Remove ${pet.name}`}
                      onClick={() => togglePet(pet.pet_id)}
                      className="rounded hover:bg-emerald-100 p-0.5 text-emerald-700 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => setOpen((prev) => !prev)}
            aria-expanded={open}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <span>
              {open
                ? 'Done'
                : selectedPets.length > 0
                ? `${selectedPets.length} Selected`
                : 'Select Pets'}
            </span>
            <ChevronDown className={cn('h-3 w-3 transition-transform', open && 'rotate-180')} />
          </button>
        </div>

        {open && !disabled && (
          <div className="mt-2 border-t border-slate-100 pt-2 space-y-2">
            <div className="flex items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2 py-1">
              <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pets by name, species, or breed..."
                className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 outline-none"
              />
              {uniqueSelectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChange([])}
                  className="text-[11px] text-slate-500 hover:text-red-600 cursor-pointer shrink-0"
                >
                  Clear all
                </button>
              )}
            </div>

            {filteredPets.length === 0 ? (
              <p className="py-2 text-center text-[11px] text-slate-500">{emptyText}</p>
            ) : (
              <div className="max-h-48 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1">
                {filteredPets.map((pet) => {
                  const isSelected = uniqueSelectedIds.includes(pet.pet_id);
                  const limitReached = !isSelected && uniqueSelectedIds.length >= maxSelection;
                  return (
                    <button
                      key={pet.pet_id}
                      type="button"
                      disabled={limitReached}
                      onClick={() => togglePet(pet.pet_id)}
                      className={cn(
                        'flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
                        isSelected
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-950 font-medium'
                          : 'border-transparent text-slate-700 hover:bg-slate-50',
                        limitReached && 'opacity-50 cursor-not-allowed'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">
                          {pet.name}{' '}
                          <span className="text-[10px] text-slate-500 font-normal">
                            ({pet.species} • {pet.breed})
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {showOwnerSubLabel && pet.owner_name
                            ? `Owner: ${pet.owner_name}`
                            : pet.current_weight_kg
                            ? `Latest weight: ${pet.current_weight_kg} kg`
                            : `DOB: ${pet.date_of_birth}`}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'h-4 w-4 rounded border flex items-center justify-center shrink-0',
                          isSelected
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'border-slate-300 bg-white'
                        )}
                      >
                        {isSelected && <Check className="h-3 w-3" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
