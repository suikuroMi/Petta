import { z } from 'zod';

export const DAYS_OF_WEEK = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export const PHONE_REGEX = /^[+\d][\d\s\-()]{6,20}$/;

const optionalPhoneSchema = z
  .union([z.string().trim(), z.null(), z.undefined()])
  .transform((v) => (!v || v === '' ? undefined : v))
  .refine((v) => v === undefined || PHONE_REGEX.test(v), {
    message: 'Enter a valid phone number (7-21 digits, spaces, +, -, or parentheses)',
  });

const nullableOptionalPhoneSchema = z
  .union([z.string().trim(), z.null(), z.undefined()])
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v))
  .refine((v) => v === undefined || v === null || PHONE_REGEX.test(v), {
    message: 'Enter a valid phone number (7-21 digits, spaces, +, -, or parentheses)',
  });

const nullableOptionalEmailSchema = z
  .union([z.string().trim(), z.null(), z.undefined()])
  .transform((v) => (v === undefined ? undefined : v === null || v === '' ? null : v))
  .refine((v) => v === undefined || v === null || z.string().email().safeParse(v).success, {
    message: 'Enter a valid email address',
  });

const optionalEmailSchema = z
  .union([z.string().trim(), z.null(), z.undefined()])
  .transform((v) => (!v || v === '' ? undefined : v))
  .refine((v) => v === undefined || z.string().email().safeParse(v).success, {
    message: 'Enter a valid email address',
  });

function isNotFutureDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = Date.parse(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed)) return false;
  const todayUtc = new Date();
  const todayMidnight = Date.UTC(
    todayUtc.getUTCFullYear(),
    todayUtc.getUTCMonth(),
    todayUtc.getUTCDate()
  );
  return parsed <= todayMidnight;
}

export const registerSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required (at least 2 characters)'),
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  phone_number: optionalPhoneSchema,
  role: z.enum(['owner']).default('owner'),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required'),
});

export const petSchema = z.object({
  name: z.string().trim().min(1, 'Pet name is required').max(80, 'Pet name is too long'),
  species: z.string().trim().min(1, 'Species is required'),
  breed: z.string().trim().min(1, 'Breed is required').max(80, 'Breed is too long'),
  sex: z.enum(['Male', 'Female', 'Unknown']).default('Unknown'),
  date_of_birth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth (YYYY-MM-DD) is required')
    .refine(isNotFutureDate, 'Date of birth cannot be in the future'),
  current_weight_kg: z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? undefined : v),
    z.coerce
      .number({ invalid_type_error: 'Weight must be a valid number' })
      .refine((v) => Number.isFinite(v) && v > 0 && v <= 500, {
        message: 'Weight must be between 0.01 and 500 kg',
      })
      .optional()
  ),
  allergies: z.string().trim().max(300).optional(),
  microchip_id: z.string().trim().max(64).optional(),
});

export const weightRecordCreateSchema = z.object({
  weight_kg: z.coerce
    .number({ invalid_type_error: 'Weight in kg must be a valid number' })
    .positive('Weight must be greater than 0 kg')
    .max(500, 'Weight cannot exceed 500 kg'),
  measured_at: z
    .string()
    .trim()
    .min(10, 'Measurement date & time is required')
    .refine((v) => !Number.isNaN(Date.parse(v)), 'Enter a valid measurement date and time'),
  clinic_id: z.coerce.number().int().positive().optional().nullable(),
  notes: z.string().trim().max(400, 'Notes must be at most 400 characters').optional(),
});

export const healthRecordSchema = z
  .object({
    pet_id: z.coerce.number().int().positive('Pet is required'),
    appt_id: z.coerce.number().int().positive().optional().nullable(),
    record_type: z.enum(['vaccine', 'deworming', 'note']),
    date_administered: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date administered (YYYY-MM-DD) is required'),
    weight_kg: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : v),
      z.coerce
        .number({ invalid_type_error: 'Weight must be a valid number' })
        .refine((v) => Number.isFinite(v) && v > 0 && v <= 500, {
          message: 'Weight must be between 0.01 and 500 kg',
        })
        .optional()
    ),
    temperature_c: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : v),
      z.coerce
        .number({ invalid_type_error: 'Temperature must be a valid number' })
        .refine((v) => Number.isFinite(v) && v >= 30 && v <= 45, {
          message: 'Temperature must be between 30°C and 45°C',
        })
        .optional()
    ),
    clinical_findings: z.string().trim().optional(),
    diagnosis: z.string().trim().optional(),
    treatment_plan: z.string().trim().optional(),
    notes: z.string().trim().optional(),
    vaccine_name: z.string().trim().optional(),
    manufacturer: z.string().trim().optional(),
    batch_lot_number: z.string().trim().optional(),
    dosage_info: z.string().trim().optional(),
    next_due_date: z
      .union([z.string().trim(), z.literal(''), z.null(), z.undefined()])
      .transform((v) => (!v || v === '' ? undefined : v))
      .refine((v) => v === undefined || /^\d{4}-\d{2}-\d{2}$/.test(v), {
        message: 'Next due date must be YYYY-MM-DD',
      })
      .optional(),
    complete_appointment: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.record_type === 'vaccine') {
      if (!data.vaccine_name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Vaccine name is required for vaccination records',
          path: ['vaccine_name'],
        });
      }
      if (!data.batch_lot_number) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Batch / Lot number is required for vaccine traceability',
          path: ['batch_lot_number'],
        });
      }
    }
    if (data.record_type === 'deworming' && !data.vaccine_name && !data.notes) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Product name or treatment notes are required for deworming records',
        path: ['vaccine_name'],
      });
    }
  });

export const appointmentBookingSchema = z
  .object({
    pet_id: z.coerce.number().int().positive().optional(),
    pet_ids: z
      .array(z.coerce.number().int().positive())
      .max(10, 'You can select up to 10 pets per appointment')
      .optional(),
    clinic_id: z.coerce.number().int().positive('Please select a clinic'),
    attending_vet_id: z.coerce.number().int().positive().optional().nullable(),
    service_type: z.string().trim().min(1, 'Please select a service type'),
    custom_service_type: z.string().trim().max(120).optional(),
    schedule_date: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date (YYYY-MM-DD) is required'),
    time_slot: z
      .string()
      .regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Valid time slot (HH:MM) is required'),
    chief_complaint: z.string().trim().max(1000).optional(),
    idempotency_key: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(128, 'Idempotency key must be at most 128 characters')
      .optional(),
  })
  .superRefine((data, ctx) => {
    const resolvedPets = [
      ...(data.pet_ids ?? []),
      ...(data.pet_id ? [data.pet_id] : []),
    ];
    if (resolvedPets.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please select at least one pet',
        path: ['pet_ids'],
      });
    }
    if (data.service_type === 'Other' && (!data.custom_service_type || !data.custom_service_type.trim())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please specify the custom service name when selecting Other',
        path: ['custom_service_type'],
      });
    }
  });

export const appointmentRescheduleSchema = z.object({
  schedule_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid date is required'),
  time_slot: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Valid time slot is required'),
});

export const appointmentStatusSchema = z.object({
  status: z.enum([
    'Pending',
    'Confirmed',
    'Checked-In',
    'In-Consultation',
    'Completed',
    'Cancelled',
  ]),
});

export const appointmentVetAssignSchema = z.object({
  attending_vet_id: z.coerce.number().int().positive().nullable(),
});

export const scheduleDaySchema = z
  .object({
    day_of_week: z.enum(DAYS_OF_WEEK),
    is_open: z.boolean(),
    open_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Format must be HH:MM'),
    close_time: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Format must be HH:MM'),
    max_slots_per_hour: z.coerce
      .number({ invalid_type_error: 'Slot quota must be a whole number' })
      .int('Slot quota must be a whole number')
      .min(1, 'Slot quota must be at least 1 per window')
      .max(30, 'Slot quota cannot exceed 30 per window'),
  })
  .refine((d) => !d.is_open || d.open_time < d.close_time, {
    message: 'Closing time must be after opening time',
    path: ['close_time'],
  });

export const clinicConfigUpdateSchema = z.object({
  slot_duration_minutes: z.coerce
    .number({ invalid_type_error: 'Please select a slot duration' })
    .int()
    .refine((v) => [30, 45, 60].includes(v), {
      message: 'Slot duration must be 30, 45, or 60 minutes',
    }),
  concurrent_vets: z.coerce
    .number({ invalid_type_error: 'Concurrent vets must be a whole number' })
    .int('Concurrent vets must be a whole number')
    .min(1, 'At least 1 veterinarian on duty is required')
    .max(20, 'Concurrent vets cannot exceed 20'),
  default_max_per_slot: z.coerce
    .number({ invalid_type_error: 'Max patients per slot must be a whole number' })
    .int('Max patients per slot must be a whole number')
    .min(1, 'Max patients per slot must be at least 1')
    .max(30, 'Max patients per slot cannot exceed 30'),
  schedules: z.array(scheduleDaySchema).min(1),
});

export const clinicCreateSchema = z.object({
  clinic_name: z.string().trim().min(2, 'Clinic name is required'),
  location: z.string().trim().min(2, 'City / municipality is required'),
  address_detail: z.string().trim().optional(),
  contact_info: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Valid contact phone number is required'),
  email: optionalEmailSchema,
  operating_hours: z.string().trim().max(160).optional(),
  services_offered: z.string().trim().min(3, 'Services offered are required'),
  verified: z.boolean().optional(),
  is_active: z.boolean().optional(),
});

export const clinicUpdateSchema = z.object({
  clinic_name: z.string().trim().min(2, 'Clinic name is required').optional(),
  location: z.string().trim().min(2, 'City / municipality is required').optional(),
  address_detail: z.string().trim().optional().nullable(),
  contact_info: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Valid contact phone number is required')
    .optional(),
  email: nullableOptionalEmailSchema,
  operating_hours: z.string().trim().max(160).optional().nullable(),
  services_offered: z.string().trim().min(3, 'Services offered are required').optional(),
  verified: z.boolean().optional(),
  is_active: z.boolean().optional(),
});

export const adminCreatePersonnelSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Full name is required'),
    email: z.string().trim().email('Valid email address is required'),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    phone_number: z
      .string()
      .trim()
      .regex(PHONE_REGEX, 'Valid phone number is required'),
    role: z.enum(['vet', 'staff']),
    clinic_id: z.coerce.number().int().positive('Target clinic is required'),
    license_number: z.string().trim().optional(),
    specialization: z.string().trim().optional(),
    staff_permissions: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'vet' && !data.license_number) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Veterinary license number is required for veterinarians',
        path: ['license_number'],
      });
    }
  });

export const adminUpdatePersonnelSchema = z.object({
  full_name: z.string().trim().min(2, 'Full name is required').optional(),
  email: z.string().trim().email('Valid email address is required').optional(),
  phone_number: nullableOptionalPhoneSchema,
  role: z.enum(['vet', 'staff']).optional(),
  license_number: z.string().trim().optional().nullable(),
  specialization: z.string().trim().optional().nullable(),
  staff_permissions: z.string().trim().optional().nullable(),
  is_active: z.boolean().optional(),
});

export const adminAssignPersonnelSchema = z.object({
  clinic_id: z.coerce.number().int().positive().nullable(),
  is_primary: z.boolean().optional(),
  role_title: z.string().trim().max(100).optional(),
  permissions_json: z.string().trim().optional(),
  notes: z.string().trim().max(300).optional(),
});

export const aiFlagReviewSchema = z
  .object({
    decision_status: z.enum(['confirmed', 'dismissed', 'resolved']).optional(),
    review_classification: z
      .enum([
        'confirmed_accurate',
        'false_positive',
        'needs_further_review',
        'unverified',
        'resolved',
      ])
      .optional(),
    review_notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.review_classification && !data.decision_status) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please select a review decision or classification',
        path: ['review_classification'],
      });
      return;
    }
    const requiresNotes =
      data.decision_status === 'dismissed' ||
      data.decision_status === 'resolved' ||
      data.review_classification === 'false_positive' ||
      data.review_classification === 'resolved';
    if (requiresNotes && (!data.review_notes || data.review_notes.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Please provide brief review notes (at least 3 characters)',
        path: ['review_notes'],
      });
    }
  });

export const alertActionSchema = z.object({
  action: z.enum(['read', 'acknowledge', 'dismiss', 'resolve']),
});

export function extractZodFieldErrors(error: z.ZodError): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.') || '_form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}

export type PetFormValues = z.input<typeof petSchema>;
export type HealthRecordFormValues = z.input<typeof healthRecordSchema>;
export type AppointmentBookingFormValues = z.input<typeof appointmentBookingSchema>;
export type ClinicConfigFormValues = z.input<typeof clinicConfigUpdateSchema>;
export type ClinicCreateFormValues = z.input<typeof clinicCreateSchema>;
export type WeightRecordCreateValues = z.input<typeof weightRecordCreateSchema>;
export type AiFlagReviewValues = z.input<typeof aiFlagReviewSchema>;
