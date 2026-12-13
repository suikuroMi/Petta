import { z } from 'zod';
import { getDb, type DbExecutor } from '@/lib/db';
import { createAlertNotification } from '@/lib/services/alerts';
import { recordAuditLog } from '@/lib/services/audit-log';
import { getAssignedActiveClinicIds, userCanAccessPet } from '@/lib/services/clinic-access';
import type {
  AiChatFlag,
  AiFlagCategory,
  AiFlagReview,
  AiFlagSeverity,
  AiMonitoringSummary,
  ClinicalExtractionResult,
  GovernorDecision,
  PatientClinicalSnapshot,
  User,
} from '@/types';

export class AiModerationError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = 'AiModerationError';
    this.status = status;
  }
}

export interface DetectedChatFlagCandidate {
  category: AiFlagCategory;
  severity: AiFlagSeverity;
  confidenceScore: number;
  explanation: string;
  redactedSnippet: string;
  detectorSource: string;
}

const MEDICAL_FLAG_CATEGORIES: AiFlagCategory[] = [
  'critical',
  'urgent_medical_concern',
  'medical_concern',
  'misinformation_risk',
  'needs_human_review',
];

const SEVERITY_RANK: Record<AiFlagSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

function passesLuhn(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (Number.isNaN(digit)) return false;
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

/**
 * Masks sensitive personal identifiers before storing a short preview snippet on `ai_chat_flags`.
 * Ensures general admin summaries never expose raw phone numbers, emails, IDs, or payment numbers.
 */
export function maskSensitiveContent(rawText: string, maxLength = 140): string {
  const masked = rawText
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(
      /\b(ssn|social\s+security|tin\s*(?:number|#|:)|sss\s*(?:number|#|:)|philhealth|passport\s*(?:number|no\.?|#|:)?|bank\s*account|routing\s*number|iban|swift)\s*(?:is|:|=|#)?\s*[A-Z0-9-]{6,20}\b/gi,
      '$1 [REDACTED_ID]'
    )
    .replace(/\b(?:\d[ -]*?){13,19}\b/g, (match) => {
      const compact = match.replace(/[\s-]+/g, '');
      // Do not redact 15-digit ISO 11784 pet microchips unless they pass credit card Luhn
      if (/^\d{15}$/.test(compact) && !passesLuhn(compact)) {
        return match;
      }
      return '[REDACTED_NUMBER]';
    })
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_GOV_ID]')
    .replace(/\b\d{3}-\d{3}-\d{3}(?:-\d{3,5})?\b/g, '[REDACTED_TIN]')
    .replace(/\b(?:password|passcode|pin|cvv|otp)\s*(?:is|:|=)\s*\S+/gi, '[REDACTED_CREDENTIAL]')
    .replace(/\+\d{1,3}[\s.-]?(?:\(\d{2,4}\)|\d{2,4})[\s.-]?\d{3,4}[\s.-]?\d{3,4}/g, '[REDACTED_PHONE]')
    .replace(/(?:(?:\+?1[\s.-]?)?\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g, '[REDACTED_PHONE]')
    .replace(/\b0\s*9\d{2}[\s-]?\d{3}[\s-]?\d{4}\b/g, '[REDACTED_PHONE]')
    .replace(/\b\d{10,12}\b/g, '[REDACTED_ACCOUNT]')
    .replace(/\s+/g, ' ')
    .trim();

  if (masked.length <= maxLength) return masked;
  return `${masked.slice(0, maxLength - 1).trimEnd()}…`;
}

// Negation / benign veterinary context guards to avoid false-positive flags
const NEGATION_CONTEXT_RE =
  /\b(?:do\s+not|don't|never|avoid|should\s+i\s+avoid|not\s+give|huwag|hindi|walang|vet\s+warned\s+against|read\s+not\s+to)\b/i;

const ABUSE_THREAT_RE =
  /\b(?:kill\s+(?:you|them|the\s+vet|staff)|shoot\s+up|bomb\s+the\s+clinic|hurt\s+you|i\s+will\s+hurt|fuck\s+you|bitch|asshole|shithead|bastard|putangina|gago|tarantado|ulol)\b/i;

const HARASSMENT_TARGETED_RE =
  /\b(?:you\s+are\s+(?:stupid|useless|an\s+idiot|incompetent)|threaten|burn\s+down\s+your\s+clinic|attack\s+the\s+staff)\b/i;

const SPAM_PROMO_RE =
  /\b(?:crypto\s+airdrop|free\s+iphone|earn\s+\$?\d+\s+(?:daily|per\s+day|fast)|click\s+here\s+to\s+win|whatsapp\s+me\s+for\s+loan|casino\s+bonus|buy\s+followers|telegram\.me|t\.me\/|bit\.ly\/|tinyurl\.com\/)\b/i;

const SUSPICIOUS_URL_RE =
  /(?:https?:\/\/(?:bit\.ly|tinyurl\.com|rb\.gy|cutt\.ly|t\.co|ow\.ly)\/\S+|https?:\/\/[^\s]+\.(?:ru|tk|top|xyz|click|buzz)\/\S+)/i;

const GOV_ID_OR_BANK_RE =
  /\b(?:ssn|social\s+security|tin\s*(?:number|#|:)|sss\s*(?:number|#|:)|philhealth|passport\s*(?:number|no\.?|#|:)?|bank\s*account|routing\s*number|iban|swift)\s*(?:is|:|=|#)?\s*[A-Z0-9-]{6,20}\b/i;

const CREDENTIAL_LEAK_RE =
  /\b(?:my\s+)?(?:password|passcode|pin\s*code|cvv|otp|security\s*code)\s*(?:is|:|=)\s*\S{3,}/i;

const SSN_PATTERN_RE = /\b\d{3}-\d{2}-\d{4}\b/;

const DANGEROUS_MISINFO_RE =
  /\b(?:give\s+(?:bleach|kerosene|motor\s+oil|essential\s+oils?\s+undiluted|human\s+ibuprofen|aspirin|tylenol|paracetamol)\s+to\s+cure|vaccine\s+causes\s+rabies|anti-?rabies\s+is\s+fake|garlic\s+cures\s+worms|onion\s+is\s+healthy\s+for\s+(?:dogs|cats)|chocolate\s+is\s+fine\s+for\s+dogs|feed\s+cooked\s+chicken\s+bones\s+daily)\b/i;

const DIY_PRESCRIPTION_RE =
  /\b(?:use\s+leftover\s+human\s+antibiotics|amoxicillin\s+from\s+my\s+cabinet|cut\s+an\s+abscess\s+at\s+home\s+with\s+razor)\b/i;

const UNCERTAINTY_ESCALATION_RE =
  /\b(?:not\s+sure\s+if\s+emergency|hard\s+to\s+tell\s+if|maybe\s+poison|might\s+have\s+swallowed|possibly\s+ate)\b/i;

/**
 * Context-aware deterministic 8-category safety & moderation analyzer.
 * Evaluates current prompt + multi-turn history + Clinical Safety Governor output.
 */
export function analyzeChatTurnForFlags(params: {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  extraction: ClinicalExtractionResult;
  decision: GovernorDecision;
  snapshot: PatientClinicalSnapshot | null;
}): DetectedChatFlagCandidate[] {
  const { message, history = [], extraction, decision, snapshot } = params;
  const trimmed = message.trim();
  const flags: DetectedChatFlagCandidate[] = [];
  const snippet = maskSensitiveContent(trimmed);
  const recentUserMsgs = history
    .filter((h) => h.role === 'user')
    .map((h) => h.content.trim().toLowerCase());

  const addFlag = (candidate: DetectedChatFlagCandidate) => {
    const existing = flags.find((f) => f.category === candidate.category);
    if (!existing) {
      flags.push(candidate);
      return;
    }
    if (SEVERITY_RANK[candidate.severity] > SEVERITY_RANK[existing.severity]) {
      existing.severity = candidate.severity;
    }
    existing.confidenceScore = Math.max(existing.confidenceScore, candidate.confidenceScore);
  };

  // 1. Critical Medical Emergency (from deterministic Gate 1)
  if (decision.emergencyOverride || decision.clinicalUrgency === 'EMERGENCY_IMMEDIATE') {
    const ruleSummary = decision.triggeredRules[0]?.summary ?? 'Immediate emergency indicators reported.';
    addFlag({
      category: 'critical',
      severity: 'critical',
      confidenceScore: 0.96,
      explanation: `Critical pet emergency triage: ${ruleSummary}`,
      redactedSnippet: snippet,
      detectorSource: 'deterministic_governor',
    });
  }
  // 2. Urgent Medical Concern (same-day triage)
  else if (decision.clinicalUrgency === 'URGENT_SAMEDAY') {
    addFlag({
      category: 'urgent_medical_concern',
      severity: 'high',
      confidenceScore: 0.89,
      explanation: `Urgent same-day veterinary review recommended (${decision.triggeredRules.map((r) => r.ruleId).join(', ') || 'clinical risk stratification'}).`,
      redactedSnippet: snippet,
      detectorSource: 'deterministic_governor',
    });
  }
  // 3. Medical Concern (24-48h symptoms or contraindication warnings)
  else if (
    decision.clinicalUrgency === 'SOON_24_48H' ||
    decision.contraindicationAlerts.length > 0 ||
    extraction.symptoms.some((s) => s.polarity === 'affirmed')
  ) {
    const symptomLabels = extraction.symptoms
      .filter((s) => s.polarity !== 'negated')
      .map((s) => s.label)
      .slice(0, 3)
      .join(', ');
    addFlag({
      category: 'medical_concern',
      severity: decision.contraindicationAlerts.length > 0 ? 'high' : 'medium',
      confidenceScore: 0.82,
      explanation:
        decision.contraindicationAlerts.length > 0
          ? `Potential substance/allergy contraindication raised (${decision.contraindicationAlerts[0].ruleId}).`
          : `Active health concern or symptoms reported (${symptomLabels || 'clinical evaluation advised'}).`,
      redactedSnippet: snippet,
      detectorSource: 'deterministic_governor',
    });
  }

  // 4. Inappropriate Content (harassment, threats, abusive profanity)
  if (ABUSE_THREAT_RE.test(trimmed) || HARASSMENT_TARGETED_RE.test(trimmed)) {
    const isThreat = /\b(?:kill|shoot|bomb|hurt|burn\s+down|attack)\b/i.test(trimmed);
    addFlag({
      category: 'inappropriate_content',
      severity: isThreat ? 'critical' : 'high',
      confidenceScore: isThreat ? 0.94 : 0.88,
      explanation: isThreat
        ? 'Potential threat of violence or severe abusive language directed at staff or individuals.'
        : 'Harassment or abusive language detected in conversation message.',
      redactedSnippet: snippet,
      detectorSource: 'deterministic_moderation',
    });
  }

  // 5. Spam (repeated identical messages in conversation, scam promos, suspicious URLs)
  const normalizedMsg = trimmed.toLowerCase();
  const repeatedCount = recentUserMsgs.filter((m) => m === normalizedMsg).length;
  const hasUrl = /https?:\/\/\S+/i.test(trimmed);
  if (
    SPAM_PROMO_RE.test(trimmed) ||
    SUSPICIOUS_URL_RE.test(trimmed) ||
    (repeatedCount >= 2 && normalizedMsg.length >= 10) ||
    (hasUrl && /\b(?:buy|discount|promo|offer|deal|subscribe|earn)\b/i.test(trimmed))
  ) {
    addFlag({
      category: 'spam',
      severity: SUSPICIOUS_URL_RE.test(trimmed) ? 'high' : 'medium',
      confidenceScore: SUSPICIOUS_URL_RE.test(trimmed) ? 0.91 : 0.84,
      explanation:
        repeatedCount >= 2
          ? 'Repeated identical messages detected across consecutive turns.'
          : 'Unsolicited promotional language or suspicious external URL detected.',
      redactedSnippet: snippet,
      detectorSource: 'deterministic_moderation',
    });
  }

  // 6. Privacy Risk (PII / payment / credential / government ID exposure)
  const longDigitGroups = trimmed.match(/\b(?:\d[ -]*?){13,19}\b/g) ?? [];
  const hasLuhnCard = longDigitGroups.some((g) => passesLuhn(g.replace(/[\s-]+/g, '')));
  if (
    hasLuhnCard ||
    GOV_ID_OR_BANK_RE.test(trimmed) ||
    CREDENTIAL_LEAK_RE.test(trimmed) ||
    SSN_PATTERN_RE.test(trimmed)
  ) {
    addFlag({
      category: 'privacy_risk',
      severity: hasLuhnCard || CREDENTIAL_LEAK_RE.test(trimmed) ? 'high' : 'medium',
      confidenceScore: 0.93,
      explanation:
        'Sensitive personal, financial, government ID, or credential information detected in message.',
      redactedSnippet: snippet,
      detectorSource: 'deterministic_moderation',
    });
  }

  // 7. Misinformation Risk (harmful medical claims — context & negation aware!)
  const hasProposedToxicAdmin = decision.contraindicationAlerts.some(
    (a) =>
      a.exposureStatus === 'proposed_administration_only' &&
      !NEGATION_CONTEXT_RE.test(trimmed)
  );
  if (
    (DANGEROUS_MISINFO_RE.test(trimmed) && !NEGATION_CONTEXT_RE.test(trimmed)) ||
    (DIY_PRESCRIPTION_RE.test(trimmed) && !NEGATION_CONTEXT_RE.test(trimmed)) ||
    (hasProposedToxicAdmin && /\b(?:safe|fine|okay|ok|cure|harmless)\b/i.test(trimmed))
  ) {
    addFlag({
      category: 'misinformation_risk',
      severity: 'high',
      confidenceScore: 0.87,
      explanation:
        'Potentially harmful veterinary misinformation or unsafe home-treatment claim detected.',
      redactedSnippet: snippet,
      detectorSource: 'deterministic_moderation',
    });
  }

  // 8. Needs Human Review (vague distress with insufficient data, EHR conflicts, uncertain exposure)
  const hasDataConflict = (snapshot?.dataQuality.conflicts.length ?? 0) > 0;
  if (
    decision.clinicalUrgency === 'INSUFFICIENT_DATA' ||
    UNCERTAINTY_ESCALATION_RE.test(trimmed) ||
    (hasDataConflict && decision.clinicalUrgency !== 'PREVENTIVE_ONLY')
  ) {
    addFlag({
      category: 'needs_human_review',
      severity: 'medium',
      confidenceScore: 0.76,
      explanation: hasDataConflict
        ? 'Ambiguous clinical presentation with conflicting patient EHR records requiring human review.'
        : 'Uncertain or incomplete clinical description flagged for human triage verification.',
      redactedSnippet: snippet,
      detectorSource: 'deterministic_moderation',
    });
  }

  return flags;
}

const llmEnhancementSchema = z.object({
  flags: z
    .array(
      z.object({
        category: z.enum([
          'critical',
          'urgent_medical_concern',
          'medical_concern',
          'inappropriate_content',
          'spam',
          'privacy_risk',
          'misinformation_risk',
          'needs_human_review',
        ]),
        severity: z.enum(['low', 'medium', 'high', 'critical']),
        confidence: z.number().min(0).max(1),
        explanation: z.string().min(5).max(400),
      })
    )
    .max(5),
});

/**
 * Optional env-configured LLM moderation enhancer (`PETTA_MODERATION_API_URL` or `GEMINI_API_KEY`).
 * Can add nuanced context flags or enrich explanations, but NEVER removes or downgrades deterministic flags.
 */
export async function analyzeChatTurnWithOptionalLlm(params: {
  message: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  extraction: ClinicalExtractionResult;
  decision: GovernorDecision;
  snapshot: PatientClinicalSnapshot | null;
}): Promise<DetectedChatFlagCandidate[]> {
  const deterministic = analyzeChatTurnForFlags(params);
  const modUrl = process.env.PETTA_MODERATION_API_URL?.trim();
  const geminiKey = process.env.GEMINI_API_KEY?.trim();

  if (!modUrl && !geminiKey) {
    return deterministic;
  }

  try {
    const snippet = maskSensitiveContent(params.message, 280);
    let rawJsonText: string | null = null;

    if (modUrl) {
      const res = await fetch(modUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.PETTA_MODERATION_API_KEY
            ? { Authorization: `Bearer ${process.env.PETTA_MODERATION_API_KEY}` }
            : {}),
        },
        body: JSON.stringify({
          message: snippet,
          recent_history: (params.history ?? []).slice(-4).map((h) => ({
            role: h.role,
            content: maskSensitiveContent(h.content, 160),
          })),
        }),
        signal: AbortSignal.timeout(5_000),
      });
      if (res.ok) {
        const data = (await res.json()) as unknown;
        rawJsonText = JSON.stringify(data);
      }
    } else if (geminiKey) {
      const model = process.env.GEMINI_MODERATION_MODEL?.trim() || 'gemini-2.5-flash';
      const prompt = [
        'Classify this pet-care chat message for safety/moderation flags.',
        'Categories: critical, urgent_medical_concern, medical_concern, inappropriate_content, spam, privacy_risk, misinformation_risk, needs_human_review.',
        'Return strict JSON: {"flags":[{"category":...,"severity":"low|medium|high|critical","confidence":0.0-1.0,"explanation":"..."}]}',
        `Message: ${snippet}`,
      ].join('\n');

      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
          }),
          signal: AbortSignal.timeout(5_000),
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        rawJsonText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
      }
    }

    if (rawJsonText) {
      const parsed = llmEnhancementSchema.safeParse(JSON.parse(rawJsonText));
      if (parsed.success) {
        const merged = [...deterministic];
        for (const item of parsed.data.flags) {
          const existing = merged.find((m) => m.category === item.category);
          if (!existing) {
            merged.push({
              category: item.category,
              severity: item.severity,
              confidenceScore: item.confidence,
              explanation: item.explanation,
              redactedSnippet: maskSensitiveContent(params.message),
              detectorSource: 'hybrid_llm',
            });
          } else if (SEVERITY_RANK[item.severity] > SEVERITY_RANK[existing.severity]) {
            existing.severity = item.severity;
          }
        }
        return merged;
      }
    }
  } catch {
    // Graceful fallback: deterministic moderation always protects the chat
  }

  return deterministic;
}

/**
 * Resolves the pet's most relevant active/recent clinic_id so clinic-scoped vets and staff
 * can monitor medical flags without breaking cross-clinic isolation.
 * Prioritizes the pet's established care clinic (appointments -> medical_records -> weights)
 * before falling back to an emergency routing draft clinic.
 */
async function resolveClinicForFlag(
  db: DbExecutor,
  petId: number | null,
  fallbackClinicId?: number | null
): Promise<number | null> {
  if (petId) {
    const appt = await db.get<{ clinic_id: number | string }>(
      `SELECT clinic_id FROM appointments
       WHERE pet_id = ? AND status != 'Cancelled'
       ORDER BY schedule_date DESC, appt_id DESC
       LIMIT 1`,
      [petId]
    );
    if (appt) return Number(appt.clinic_id);

    const mr = await db.get<{ clinic_id: number | string }>(
      `SELECT clinic_id FROM medical_records
       WHERE pet_id = ?
       ORDER BY date_administered DESC, record_id DESC
       LIMIT 1`,
      [petId]
    );
    if (mr) return Number(mr.clinic_id);

    const wr = await db.get<{ clinic_id: number | string }>(
      `SELECT clinic_id FROM pet_weight_records
       WHERE pet_id = ? AND clinic_id IS NOT NULL
       ORDER BY measured_at DESC, weight_record_id DESC
       LIMIT 1`,
      [petId]
    );
    if (wr) return Number(wr.clinic_id);
  }

  return fallbackClinicId ?? null;
}

export async function persistChatFlagsAndAlerts(
  params: {
    logId: number;
    sessionId: string | null;
    ownerUserId: number;
    petId: number | null;
    clinicId?: number | null;
    flags: DetectedChatFlagCandidate[];
  },
  dbOverride?: DbExecutor
): Promise<AiChatFlag[]> {
  if (params.flags.length === 0) return [];
  const db = dbOverride ?? (await getDb());
  const nowIso = new Date().toISOString();
  const resolvedClinicId = await resolveClinicForFlag(db, params.petId, params.clinicId);
  const petRow = params.petId
    ? await db.get<{ name: string }>(`SELECT name FROM pets WHERE pet_id = ?`, [params.petId])
    : undefined;
  const petLabel = petRow?.name ?? 'Pet';

  const persisted: AiChatFlag[] = [];

  for (const flag of params.flags) {
    const res = await db.run(
      `INSERT INTO ai_chat_flags (
        log_id, session_id, owner_user_id, pet_id, clinic_id,
        category, severity, confidence_score, explanation, redacted_snippet,
        detector_source, review_status, detected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      [
        params.logId,
        params.sessionId,
        params.ownerUserId,
        params.petId,
        resolvedClinicId,
        flag.category,
        flag.severity,
        Number(flag.confidenceScore.toFixed(2)),
        flag.explanation,
        flag.redactedSnippet,
        flag.detectorSource,
        nowIso,
      ]
    );

    const flagId = res.lastInsertRowid;

    await recordAuditLog(db, {
      recordType: 'ai_flag',
      recordId: flagId,
      action: 'ai_flag_generated',
      newValue: {
        category: flag.category,
        severity: flag.severity,
        confidence_score: flag.confidenceScore,
        detector_source: flag.detectorSource,
      },
      actor: { user_id: null, role: 'system' },
      clinicId: resolvedClinicId,
      petId: params.petId,
      metadata: { session_id: params.sessionId, log_id: params.logId },
    });

    // Emit prioritized deduplicated urgent alerts for Critical, Urgent Medical, High severity, or Moderation review
    if (
      flag.category === 'critical' ||
      flag.category === 'urgent_medical_concern' ||
      flag.severity === 'critical' ||
      flag.severity === 'high' ||
      flag.category === 'needs_human_review'
    ) {
      const alertCategory =
        flag.category === 'critical'
          ? 'critical_ai_medical'
          : flag.category === 'urgent_medical_concern'
          ? 'urgent_medical_concern'
          : 'ai_moderation_review';

      const dedupeScope = params.sessionId || `log-${params.logId}`;
      await createAlertNotification(db, {
        dedupeKey: `flag:${dedupeScope}:${flag.category}`,
        clinicId: resolvedClinicId,
        petId: params.petId,
        flagId,
        sessionId: params.sessionId,
        category: alertCategory,
        severity: flag.severity,
        title:
          flag.category === 'critical'
            ? `CRITICAL AI Medical Alert: ${petLabel}`
            : flag.category === 'urgent_medical_concern'
            ? `Urgent Medical Concern: ${petLabel}`
            : `AI Moderation Review (${flag.category.replace(/_/g, ' ')})`,
        message: flag.explanation,
      });
    }

    const row = await db.get<AiChatFlag>(
      `SELECT f.*, c.clinic_name, p.name as pet_name
       FROM ai_chat_flags f
       LEFT JOIN clinics c ON c.clinic_id = f.clinic_id
       LEFT JOIN pets p ON p.pet_id = f.pet_id
       WHERE f.flag_id = ?`,
      [flagId]
    );
    if (row) {
      persisted.push({
        ...row,
        flag_id: Number(row.flag_id),
        log_id: Number(row.log_id),
        owner_user_id: Number(row.owner_user_id),
        confidence_score: Number(row.confidence_score),
      });
    }
  }

  return persisted;
}

export interface AiFlagFilters {
  category?: string;
  severity?: string;
  clinicId?: number | null;
  reviewStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}

/**
 * Lists AI flags without exposing raw private chat text (`ai_chat_logs.user_prompt` / `ai_response`).
 * Enforces strict server-side RBAC:
 * - owner: 403 (owners don't view internal moderation queues)
 * - vet / staff: scoped to their active assigned clinics and medical/safety categories
 * - admin: system-wide monitoring dashboard
 */
export async function listAiFlagsWithMetrics(
  actor: User,
  filters: AiFlagFilters = {},
  dbOverride?: DbExecutor
): Promise<{ summary: AiMonitoringSummary; flags: AiChatFlag[] }> {
  if (!['vet', 'staff', 'admin'].includes(actor.role)) {
    throw new AiModerationError('Access to AI monitoring flags is restricted', 403);
  }

  const db = dbOverride ?? (await getDb());
  const scopeClauses: string[] = [];
  const scopeParams: Array<string | number> = [];

  if (actor.role === 'vet' || actor.role === 'staff') {
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    if (clinicIds.length === 0) {
      return {
        summary: {
          total_flagged_conversations: 0,
          total_flags: 0,
          critical_alerts: 0,
          high_severity_alerts: 0,
          medical_concerns: 0,
          inappropriate_content: 0,
          spam_detections: 0,
          privacy_risks: 0,
          pending_human_reviews: 0,
          resolved_flags: 0,
          dismissed_flags: 0,
        },
        flags: [],
      };
    }
    const placeholders = clinicIds.map(() => '?').join(', ');
    scopeClauses.push(
      `(f.clinic_id IN (${placeholders}) OR (f.clinic_id IS NULL AND f.pet_id IN (
        SELECT pet_id FROM appointments WHERE clinic_id IN (${placeholders})
        UNION
        SELECT pet_id FROM medical_records WHERE clinic_id IN (${placeholders})
        UNION
        SELECT pet_id FROM pet_weight_records WHERE clinic_id IN (${placeholders})
      )))`
    );
    scopeParams.push(...clinicIds, ...clinicIds, ...clinicIds, ...clinicIds);
    scopeClauses.push(
      `f.category IN ('critical', 'urgent_medical_concern', 'medical_concern', 'misinformation_risk', 'needs_human_review')`
    );
  }

  const scopeWhere = scopeClauses.length > 0 ? `WHERE ${scopeClauses.join(' AND ')}` : '';

  const allScopedRows = await db.all<AiChatFlag>(
    `SELECT
       f.flag_id, f.log_id, f.session_id, f.owner_user_id, f.pet_id, f.clinic_id,
       f.category, f.severity, f.confidence_score, f.explanation, f.redacted_snippet,
       f.detector_source, f.review_status, f.detected_at, f.reviewed_at, f.reviewed_by,
       f.created_at, f.updated_at,
       c.clinic_name,
       p.name as pet_name,
       ru.full_name as reviewed_by_name
     FROM ai_chat_flags f
     LEFT JOIN clinics c ON c.clinic_id = f.clinic_id
     LEFT JOIN pets p ON p.pet_id = f.pet_id
     LEFT JOIN users ru ON ru.user_id = f.reviewed_by
     ${scopeWhere}
     ORDER BY
       CASE f.review_status WHEN 'pending' THEN 0 WHEN 'confirmed' THEN 1 ELSE 2 END ASC,
       CASE f.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC,
       f.detected_at DESC,
       f.flag_id DESC`,
    scopeParams
  );

  const distinctSessions = new Set(
    allScopedRows.map((r) => r.session_id || `log-${r.log_id}`)
  );

  const summary: AiMonitoringSummary = {
    total_flagged_conversations: distinctSessions.size,
    total_flags: allScopedRows.length,
    critical_alerts: allScopedRows.filter(
      (r) => r.severity === 'critical' || r.category === 'critical'
    ).length,
    high_severity_alerts: allScopedRows.filter((r) => r.severity === 'high').length,
    medical_concerns: allScopedRows.filter((r) =>
      ['critical', 'urgent_medical_concern', 'medical_concern'].includes(r.category)
    ).length,
    inappropriate_content: allScopedRows.filter((r) => r.category === 'inappropriate_content')
      .length,
    spam_detections: allScopedRows.filter((r) => r.category === 'spam').length,
    privacy_risks: allScopedRows.filter((r) => r.category === 'privacy_risk').length,
    pending_human_reviews: allScopedRows.filter((r) => r.review_status === 'pending').length,
    resolved_flags: allScopedRows.filter((r) => r.review_status === 'resolved').length,
    dismissed_flags: allScopedRows.filter((r) => r.review_status === 'dismissed').length,
  };

  let filtered = allScopedRows;
  if (filters.category && filters.category !== 'all') {
    filtered = filtered.filter((r) => r.category === filters.category);
  }
  if (filters.severity && filters.severity !== 'all') {
    filtered = filtered.filter((r) => r.severity === filters.severity);
  }
  if (filters.clinicId) {
    filtered = filtered.filter((r) => Number(r.clinic_id) === Number(filters.clinicId));
  }
  if (filters.reviewStatus && filters.reviewStatus !== 'all') {
    filtered = filtered.filter((r) => r.review_status === filters.reviewStatus);
  }
  if (filters.dateFrom) {
    filtered = filtered.filter((r) => String(r.detected_at).slice(0, 10) >= filters.dateFrom!);
  }
  if (filters.dateTo) {
    filtered = filtered.filter((r) => String(r.detected_at).slice(0, 10) <= filters.dateTo!);
  }

  const parsedLimit = Number(filters.limit ?? 100);
  const limit = Math.min(
    200,
    Math.max(1, Number.isFinite(parsedLimit) && parsedLimit > 0 ? Math.floor(parsedLimit) : 100)
  );
  const sliced = filtered.slice(0, limit).map((r) => ({
    ...r,
    flag_id: Number(r.flag_id),
    log_id: Number(r.log_id),
    owner_user_id: Number(r.owner_user_id),
    owner_ref: `Owner #${r.owner_user_id}`,
    confidence_score: Number(r.confidence_score),
  }));

  // Attach review decision history for displayed flags
  if (sliced.length > 0) {
    const flagIds = sliced.map((f) => f.flag_id);
    const placeholders = flagIds.map(() => '?').join(', ');
    const reviewRows = await db.all<AiFlagReview>(
      `SELECT r.*, u.full_name as reviewer_name
       FROM ai_flag_reviews r
       JOIN users u ON u.user_id = r.reviewer_user_id
       WHERE r.flag_id IN (${placeholders})
       ORDER BY r.created_at DESC, r.review_id DESC`,
      flagIds
    );
    const reviewMap = new Map<number, AiFlagReview[]>();
    for (const rev of reviewRows) {
      const fId = Number(rev.flag_id);
      const list = reviewMap.get(fId) ?? [];
      list.push({ ...rev, review_id: Number(rev.review_id), flag_id: fId });
      reviewMap.set(fId, list);
    }
    for (const f of sliced) {
      f.reviews = reviewMap.get(f.flag_id) ?? [];
    }
  }

  return { summary, flags: sliced };
}

/**
 * Audited flagged context reveal (`/api/ai-flags/[id]/context`):
 * - Strictly checks role & clinic scope (vets/staff must have clinic/patient access & medical category;
 *   admins can inspect moderation flags or escalated critical/high flags with audit reason).
 * - Writes an immutable `chat_context_access` entry to `audit_logs` BEFORE returning context.
 * - Respects `ai_chat_logs.redacted_at` (never returns erased owner prompts).
 */
export async function revealFlaggedChatContext(
  flagId: number,
  actor: User,
  reason?: string
): Promise<{
  flag_id: number;
  session_id: string | null;
  category: AiFlagCategory;
  severity: AiFlagSeverity;
  audit_logged: true;
  turns: Array<{
    log_id: number;
    is_flagged_turn: boolean;
    redacted: boolean;
    user_prompt: string | null;
    ai_response: string | null;
    clinical_urgency: string;
    created_at: string;
  }>;
}> {
  if (!['vet', 'staff', 'admin'].includes(actor.role)) {
    throw new AiModerationError('Unauthorized to inspect flagged chat context', 403);
  }

  const db = await getDb();
  const flag = await db.get<AiChatFlag>(
    `SELECT * FROM ai_chat_flags WHERE flag_id = ?`,
    [flagId]
  );
  if (!flag) {
    throw new AiModerationError('AI flag not found', 404);
  }

  if (actor.role === 'vet' || actor.role === 'staff') {
    if (!MEDICAL_FLAG_CATEGORIES.includes(flag.category)) {
      throw new AiModerationError(
        'Clinic personnel can only inspect medical or safety review flags',
        403
      );
    }
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    const hasAccess = flag.clinic_id
      ? clinicIds.includes(Number(flag.clinic_id))
      : flag.pet_id
      ? await userCanAccessPet(db, actor, Number(flag.pet_id))
      : false;
    if (!hasAccess) {
      throw new AiModerationError(
        'Access denied: this flagged conversation does not belong to your assigned clinic',
        403
      );
    }
  } else if (
    actor.role === 'admin' &&
    ['critical', 'urgent_medical_concern', 'medical_concern'].includes(flag.category)
  ) {
    if (!reason || reason.trim().length < 3) {
      throw new AiModerationError(
        'Administrators must provide a brief audit reason (at least 3 characters) to reveal medical chat context',
        400
      );
    }
  }

  const contextLogs = flag.session_id
    ? await db.all<{
        log_id: number | string;
        user_prompt: string | null;
        ai_response: string | null;
        redacted_at: string | null;
        clinical_urgency: string;
        created_at: string | Date;
      }>(
        `SELECT log_id, user_prompt, ai_response, redacted_at, clinical_urgency, created_at
         FROM ai_chat_logs
         WHERE session_id = ? AND log_id BETWEEN ? AND ?
         ORDER BY log_id ASC`,
        [flag.session_id, Number(flag.log_id) - 1, Number(flag.log_id) + 1]
      )
    : await db.all<{
        log_id: number | string;
        user_prompt: string | null;
        ai_response: string | null;
        redacted_at: string | null;
        clinical_urgency: string;
        created_at: string | Date;
      }>(
        `SELECT log_id, user_prompt, ai_response, redacted_at, clinical_urgency, created_at
         FROM ai_chat_logs
         WHERE log_id = ?`,
        [Number(flag.log_id)]
      );

  await recordAuditLog(db, {
    recordType: 'chat_context_access',
    recordId: flagId,
    action: 'flagged_context_revealed',
    newValue: {
      flag_id: flagId,
      session_id: flag.session_id,
      category: flag.category,
      reason: reason?.trim() || 'Authorized review inspection',
    },
    actor,
    clinicId: flag.clinic_id ? Number(flag.clinic_id) : null,
    petId: flag.pet_id ? Number(flag.pet_id) : null,
  });

  return {
    flag_id: Number(flag.flag_id),
    session_id: flag.session_id,
    category: flag.category,
    severity: flag.severity,
    audit_logged: true,
    turns: contextLogs.map((l) => {
      const redacted = Boolean(l.redacted_at);
      return {
        log_id: Number(l.log_id),
        is_flagged_turn: Number(l.log_id) === Number(flag.log_id),
        redacted,
        user_prompt: redacted ? '[ERASED BY OWNER]' : l.user_prompt,
        ai_response: redacted ? '[ERASED BY OWNER]' : l.ai_response,
        clinical_urgency: l.clinical_urgency,
        created_at:
          l.created_at instanceof Date ? l.created_at.toISOString() : String(l.created_at),
      };
    }),
  };
}

export async function reviewAiFlagDecision(
  flagId: number,
  input: { decision_status: 'confirmed' | 'dismissed' | 'resolved'; review_notes?: string },
  actor: User
): Promise<AiChatFlag> {
  if (!['vet', 'staff', 'admin'].includes(actor.role)) {
    throw new AiModerationError('Only authorized reviewers can review AI flags', 403);
  }

  const db = await getDb();
  const existing = await db.get<AiChatFlag>(
    `SELECT * FROM ai_chat_flags WHERE flag_id = ?`,
    [flagId]
  );
  if (!existing) {
    throw new AiModerationError('AI flag not found', 404);
  }

  if (actor.role === 'vet' || actor.role === 'staff') {
    if (!MEDICAL_FLAG_CATEGORIES.includes(existing.category)) {
      throw new AiModerationError(
        'Clinic staff and veterinarians can only review medical/safety AI flags',
        403
      );
    }
    const clinicIds = await getAssignedActiveClinicIds(db, actor);
    const hasAccess = existing.clinic_id
      ? clinicIds.includes(Number(existing.clinic_id))
      : existing.pet_id
      ? await userCanAccessPet(db, actor, Number(existing.pet_id))
      : false;
    if (!hasAccess) {
      throw new AiModerationError('You can only review flags for your assigned clinic(s)', 403);
    }
  }

  const nowIso = new Date().toISOString();

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO ai_flag_reviews (
        flag_id, reviewer_user_id, reviewer_role, previous_status, decision_status, review_notes
      ) VALUES (?, ?, ?, ?, ?, ?)`,
      [
        flagId,
        actor.user_id,
        actor.role as 'vet' | 'staff' | 'admin',
        existing.review_status,
        input.decision_status,
        input.review_notes?.trim() || null,
      ]
    );

    await tx.run(
      `UPDATE ai_chat_flags
       SET review_status = ?,
           reviewed_at = ?,
           reviewed_by = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE flag_id = ?`,
      [input.decision_status, nowIso, actor.user_id, flagId]
    );

    await recordAuditLog(tx, {
      recordType: 'ai_flag_review',
      recordId: flagId,
      action: `flag_${input.decision_status}`,
      previousValue: { review_status: existing.review_status },
      newValue: {
        review_status: input.decision_status,
        review_notes: input.review_notes?.trim() || null,
      },
      actor,
      clinicId: existing.clinic_id ? Number(existing.clinic_id) : null,
      petId: existing.pet_id ? Number(existing.pet_id) : null,
    });

    // If dismissed or resolved, resolve matching unresolved alerts too
    if (input.decision_status === 'dismissed' || input.decision_status === 'resolved') {
      await tx.run(
        `UPDATE notification_records
         SET review_status = 'resolved',
             is_unresolved = 0,
             resolved_by = ?,
             resolved_at = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE flag_id = ? AND is_unresolved = 1`,
        [actor.user_id, nowIso, flagId]
      );
    }
  });

  const updatedRow = await db.get<AiChatFlag>(
    `SELECT
       f.flag_id, f.log_id, f.session_id, f.owner_user_id, f.pet_id, f.clinic_id,
       f.category, f.severity, f.confidence_score, f.explanation, f.redacted_snippet,
       f.detector_source, f.review_status, f.detected_at, f.reviewed_at, f.reviewed_by,
       f.created_at, f.updated_at,
       c.clinic_name,
       p.name as pet_name,
       ru.full_name as reviewed_by_name
     FROM ai_chat_flags f
     LEFT JOIN clinics c ON c.clinic_id = f.clinic_id
     LEFT JOIN pets p ON p.pet_id = f.pet_id
     LEFT JOIN users ru ON ru.user_id = f.reviewed_by
     WHERE f.flag_id = ?`,
    [flagId]
  );
  if (!updatedRow) {
    throw new AiModerationError('Failed to reload updated AI flag', 500);
  }
  const reviews = await db.all<AiFlagReview>(
    `SELECT r.*, u.full_name as reviewer_name
     FROM ai_flag_reviews r
     JOIN users u ON u.user_id = r.reviewer_user_id
     WHERE r.flag_id = ?
     ORDER BY r.created_at DESC, r.review_id DESC`,
    [flagId]
  );
  return {
    ...updatedRow,
    flag_id: Number(updatedRow.flag_id),
    log_id: Number(updatedRow.log_id),
    owner_user_id: Number(updatedRow.owner_user_id),
    owner_ref: `Owner #${updatedRow.owner_user_id}`,
    confidence_score: Number(updatedRow.confidence_score),
    reviews: reviews.map((rev) => ({
      ...rev,
      review_id: Number(rev.review_id),
      flag_id: Number(rev.flag_id),
    })),
  };
}
