import type { ComboboxOption } from '@/components/ui/combobox';

export const PET_SPECIES_OPTIONS: ComboboxOption[] = [
  { value: 'Canine', label: 'Canine (Dog)', subLabel: 'Dogs & puppies' },
  { value: 'Feline', label: 'Feline (Cat)', subLabel: 'Cats & kittens' },
  { value: 'Avian', label: 'Avian (Bird)', subLabel: 'Parrots, cockatiels, budgies' },
  { value: 'Rabbit', label: 'Rabbit', subLabel: 'Domestic & dwarf rabbits' },
  { value: 'Rodent', label: 'Small Mammal / Rodent', subLabel: 'Hamsters, guinea pigs' },
  { value: 'Reptile', label: 'Reptile', subLabel: 'Turtles, geckos, bearded dragons' },
  { value: 'Other', label: 'Other Companion Animal', subLabel: 'Custom species' },
];

export const PET_BREEDS_BY_SPECIES: Record<string, string[]> = {
  Canine: [
    'Aspin',
    'Shih Tzu',
    'Golden Retriever',
    'Labrador Retriever',
    'Poodle',
    'Pomeranian',
    'Siberian Husky',
    'French Bulldog',
    'Beagle',
    'Chihuahua',
    'Dachshund',
    'German Shepherd',
    'Pug',
    'Maltese',
    'Corgi',
    'Jack Russell Terrier',
    'Rottweiler',
    'Chow Chow',
    'Mixed Breed',
  ],
  Feline: [
    'Puspin',
    'Domestic Shorthair',
    'Domestic Longhair',
    'Persian',
    'Siamese',
    'British Shorthair',
    'Ragdoll',
    'Scottish Fold',
    'Bengal',
    'Maine Coon',
    'Russian Blue',
    'Himalayan',
    'Mixed Breed',
  ],
  Avian: [
    'Cockatiel',
    'Budgerigar',
    'Lovebird',
    'African Grey Parrot',
    'Sun Conure',
    'Canary',
    'Finch',
  ],
  Rabbit: [
    'Holland Lop',
    'Netherland Dwarf',
    'Lionhead',
    'Mini Rex',
    'New Zealand White',
    'Mixed Rabbit',
  ],
  Rodent: ['Syrian Hamster', 'Dwarf Hamster', 'Guinea Pig', 'Chinchilla', 'Hedgehog'],
  Reptile: ['Red-Eared Slider', 'Leopard Gecko', 'Bearded Dragon', 'Ball Python', 'Sulcata Tortoise'],
  Other: ['Mixed / Unknown'],
};

export function getBreedOptionsForSpecies(species: string): ComboboxOption[] {
  const list = PET_BREEDS_BY_SPECIES[species] ?? PET_BREEDS_BY_SPECIES.Other;
  return list.map((breed) => ({ value: breed, label: breed }));
}

export const COMMON_PET_ALLERGIES: string[] = [
  'Penicillin / Beta-lactams',
  'Chicken / Poultry',
  'Beef',
  'Dairy',
  'Flea Saliva',
  'Pollen / Dust Mites',
  'Sulfa Drugs',
  'NSAIDs',
  'Vaccine Adjuvant Sensitivity',
  'None Known',
];

export const VACCINE_PRESETS: ComboboxOption[] = [
  { value: 'Anti-Rabies Vaccine', label: 'Anti-Rabies Vaccine', subLabel: 'Core • Annual booster' },
  { value: '5-in-1 (DHPPi+L)', label: '5-in-1 (DHPPi+L)', subLabel: 'Canine Core' },
  { value: '6-in-1 / 8-in-1 Canine Core', label: '6-in-1 / 8-in-1 Canine Core', subLabel: 'Canine Core + Lepto' },
  { value: 'Kennel Cough (Bordetella)', label: 'Kennel Cough (Bordetella)', subLabel: 'Respiratory protection' },
  { value: '4-in-1 (FVRCP)', label: '4-in-1 (FVRCP)', subLabel: 'Feline Core' },
  { value: 'Feline Leukemia (FeLV)', label: 'Feline Leukemia (FeLV)', subLabel: 'Feline lifestyle vaccine' },
  { value: 'Leptospirosis Booster', label: 'Leptospirosis Booster', subLabel: 'Canine 4-serovar' },
];

export const DEWORMER_PRESETS: ComboboxOption[] = [
  { value: 'Pyrantel Pamoate', label: 'Pyrantel Pamoate', subLabel: 'Roundworm & hookworm' },
  { value: 'Drontal Plus (Praziquantel/Pyrantel/Febantel)', label: 'Drontal Plus', subLabel: 'Broad-spectrum dewormer' },
  { value: 'Fenbendazole', label: 'Fenbendazole', subLabel: 'Nematodes & Giardia' },
  { value: 'Milbemycin Oxime + Praziquantel', label: 'Milbemycin + Praziquantel', subLabel: 'Heartworm & intestinal' },
  { value: 'Ivermectin + Pyrantel', label: 'Ivermectin + Pyrantel', subLabel: 'Heartworm preventive' },
  { value: 'NexGard Spectra', label: 'NexGard Spectra', subLabel: 'Flea, tick & endoparasite' },
  { value: 'Bravecto Chew / Spot-On', label: 'Bravecto Chew / Spot-On', subLabel: '12-week ectoparasite' },
];

export const MANUFACTURER_PRESETS: ComboboxOption[] = [
  { value: 'Zoetis', label: 'Zoetis' },
  { value: 'Boehringer Ingelheim', label: 'Boehringer Ingelheim' },
  { value: 'Virbac', label: 'Virbac' },
  { value: 'MSD Animal Health', label: 'MSD Animal Health' },
  { value: 'Elanco', label: 'Elanco' },
  { value: 'Ceva Animal Health', label: 'Ceva Animal Health' },
  { value: 'Biocan / Bioveta', label: 'Biocan / Bioveta' },
];

export const DOSAGE_PRESETS: ComboboxOption[] = [
  { value: '1.0 mL SC (Subcutaneous)', label: '1.0 mL SC', subLabel: 'Standard single-dose vaccine' },
  { value: '1.0 mL IM (Intramuscular)', label: '1.0 mL IM', subLabel: 'Intramuscular single dose' },
  { value: '0.5 mL SC (Toy / Kitten)', label: '0.5 mL SC', subLabel: 'Small breed / pediatric dose' },
  { value: '1 Tablet PO (Weight-adjusted)', label: '1 Tablet PO', subLabel: 'Oral tablet per weight band' },
  { value: '0.5 Tablet PO', label: '0.5 Tablet PO', subLabel: 'Half oral tablet' },
  { value: 'Spot-On Topical Pipette', label: 'Spot-On Topical', subLabel: 'Interscapular dermal application' },
];

export const CLINIC_SERVICE_PRESETS: string[] = [
  'General Consultation',
  'Annual Vaccination',
  'Anti-Rabies Vaccination',
  'Deworming & Parasite Control',
  'Wellness & Preventive Checkup',
  'Surgery & Spay/Neuter',
  'Dental Prophylaxis',
  'Diagnostics & Lab Panel',
  'Emergency Triage',
  'Grooming & Hygiene',
  'Microchipping',
];

export const APPOINTMENT_SERVICE_TYPES: ComboboxOption[] = [
  { value: 'General Checkup', label: 'General Checkup', subLabel: 'Routine physical & wellness exam' },
  { value: 'Vaccination', label: 'Vaccination', subLabel: 'Core or booster immunization' },
  { value: 'Deworming', label: 'Deworming', subLabel: 'Internal & external parasite control' },
  { value: 'Consultation', label: 'Consultation', subLabel: 'Specific symptom or care consultation' },
  { value: 'Grooming', label: 'Grooming', subLabel: 'Coat, nail & hygiene service' },
  { value: 'Dental Checkup', label: 'Dental Checkup', subLabel: 'Oral assessment & prophylaxis' },
  { value: 'Laboratory Test', label: 'Laboratory Test', subLabel: 'Blood panel, urinalysis or diagnostics' },
  { value: 'Follow-up Checkup', label: 'Follow-up Checkup', subLabel: 'Post-treatment re-evaluation' },
  { value: 'Emergency Consultation', label: 'Emergency Consultation', subLabel: 'Urgent triage evaluation' },
  { value: 'Other', label: 'Other', subLabel: 'Specify a custom service name' },
];

export const STAFF_PERMISSION_PRESETS: string[] = [
  'appointments:manage',
  'patients:read',
  'patients:weight',
  'records:read',
  'alerts:triage',
  'schedule:manage',
];

export const OPERATING_HOURS_PRESETS: ComboboxOption[] = [
  { value: 'Mon-Sat 8:00 AM - 6:00 PM', label: 'Mon-Sat 8:00 AM - 6:00 PM' },
  { value: 'Mon-Sun 8:00 AM - 8:00 PM', label: 'Mon-Sun 8:00 AM - 8:00 PM' },
  { value: 'Mon-Fri 9:00 AM - 6:00 PM', label: 'Mon-Fri 9:00 AM - 6:00 PM' },
  { value: 'Tue-Sun 9:00 AM - 7:00 PM', label: 'Tue-Sun 9:00 AM - 7:00 PM' },
  { value: '24/7 Emergency & Clinic', label: '24/7 Emergency & Clinic' },
];
