export type PmStepType = 'instruction' | 'text' | 'number' | 'pass_fail' | 'photo';

export interface PmChecklistStep {
  id: string;
  order: number;
  title: string;
  instruction: string;
  type: PmStepType;
  mandatory: boolean;
  toleranceMin?: number;
  toleranceMax?: number;
  unit?: string;
  placeholder?: string;
}

export interface PmStepResponse {
  stepId: string;
  value: string;
  comment?: string;
  photoDataUrl?: string;
  photoName?: string;
}

export type MeasurementZone = 'empty' | 'out_of_range' | 'near_limit' | 'normal';

export interface ChecklistProgressSummary {
  totalSteps: number;
  completedSteps: number;
  mandatoryTotal: number;
  mandatoryCompleted: number;
  percent: number;
  allMandatoryComplete: boolean;
  outOfToleranceStepIds: string[];
  failedStepIds: string[];
  hasOutOfTolerance: boolean;
  hasFailure: boolean;
}

export type PmUrgencyLevel = 'OVERDUE' | 'DUE_THIS_WEEK' | 'UPCOMING' | 'COMPLETED';

export interface PmUrgencyInfo {
  urgency: PmUrgencyLevel;
  daysRemaining: number;
  countdownLabel: string;
}

const TEMPLATE_STEPS: Record<string, PmChecklistStep[]> = {
  'CHK-VENT-800': [
    {
      id: 'vent-1',
      order: 1,
      title: 'Safety Pre-Check & Patient Circuit Isolation',
      instruction:
        'Power off ventilator and disconnect from patient circuit. Confirm with nursing staff before proceeding.',
      type: 'instruction',
      mandatory: true,
    },
    {
      id: 'vent-2',
      order: 2,
      title: 'Tidal Volume delivery at 500mL setting',
      instruction:
        'Connect VT900A gas flow analyzer to expiratory limb and measure delivered tidal volume at 500 mL VTe setting.',
      type: 'number',
      mandatory: true,
      toleranceMin: 480,
      toleranceMax: 520,
      unit: 'mL',
      placeholder: 'e.g. 500',
    },
    {
      id: 'vent-3',
      order: 3,
      title: 'Peak inspiratory pressure at 20cmH2O setting',
      instruction:
        'Verify peak inspiratory airway pressure stability on test lung at 20 cmH2O control pressure.',
      type: 'number',
      mandatory: true,
      toleranceMin: 18,
      toleranceMax: 22,
      unit: 'cmH2O',
      placeholder: 'e.g. 20.0',
    },
    {
      id: 'vent-4',
      order: 4,
      title: 'Apnoea alarm functional test',
      instruction:
        'Simulate 20-second apnoea condition on test lung and confirm high-priority visual/audible alarm and backup ventilation.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'vent-5',
      order: 5,
      title: 'Battery backup test — minimum 4 hours',
      instruction:
        'Disconnect AC mains and verify internal + auxiliary battery state-of-health supports minimum 4-hour autonomy.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'vent-6',
      order: 6,
      title: 'Attach photo of filter condition',
      instruction:
        'Capture or upload a clear photo of the inspiratory/expiratory HEPA filter cartridge and water trap.',
      type: 'photo',
      mandatory: false,
    },
    {
      id: 'vent-7',
      order: 7,
      title: 'Additional observations',
      instruction:
        'Document filter lot numbers, firmware checks, or follow-up clinical engineering observations.',
      type: 'text',
      mandatory: false,
      placeholder: 'e.g. HEPA filter #F-2026-11A replaced; firmware v2.1.0 nominal',
    },
  ],
  'CHK-DEFIB-ALS': [
    {
      id: 'defib-0',
      order: 1,
      title: 'Safety Pre-Check & High-Voltage Discharge Precaution',
      instruction:
        'Ensure crash cart area is clear, attach 50-ohm defibrillator analyzer load, and confirm charge isolation.',
      type: 'instruction',
      mandatory: true,
    },
    {
      id: 'defib-1',
      order: 2,
      title: 'Paddle / Multifunction Pad Cable & Connector Inspection',
      instruction:
        'Inspect therapy cable strain reliefs, shock button contacts, and paddle gel surfaces.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'defib-2',
      order: 3,
      title: '200J Biphasic Delivered Energy Output',
      instruction:
        'Discharge 200J into 50-ohm defibrillator analyzer and record delivered energy.',
      type: 'number',
      mandatory: true,
      toleranceMin: 185,
      toleranceMax: 215,
      unit: 'J',
      placeholder: 'e.g. 201',
    },
    {
      id: 'defib-3',
      order: 4,
      title: 'Capacitor Charge Time (200J on Battery)',
      instruction: 'Measure charge duration to 200J under battery power only.',
      type: 'number',
      mandatory: true,
      toleranceMin: 1.5,
      toleranceMax: 7.0,
      unit: 'sec',
      placeholder: 'e.g. 4.8',
    },
    {
      id: 'defib-4',
      order: 5,
      title: 'Synchronized Cardioversion Trigger Test',
      instruction:
        'Verify R-wave sync marker alignment and discharge within 60 ms on ECG simulator.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'defib-5',
      order: 6,
      title: 'Battery Pack State-of-Health & Pad Expiry Note',
      instruction:
        'Document Li-Ion battery impedance check and adult/pediatric pad expiration dates.',
      type: 'text',
      mandatory: true,
      placeholder: 'e.g. Battery SOH 94% · Pads exp 2027-08',
    },
    {
      id: 'defib-6',
      order: 7,
      title: 'Analyzer Waveform / Self-Test Strip Photo',
      instruction: 'Attach photo of 200J discharge test strip or analyzer display.',
      type: 'photo',
      mandatory: true,
    },
  ],
  'CHK-CT-64': [
    {
      id: 'ct-1',
      order: 1,
      title: 'Gantry Slip-Ring & Cooling Oil Level Check',
      instruction:
        'Inspect gantry brushes, blower filters, and heat exchanger coolant sight glass.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'ct-2',
      order: 2,
      title: 'CTDIvol Dose Accuracy (120 kVp Phantom)',
      instruction:
        'Verify phantom CTDIvol reading against calibrated ion chamber reference.',
      type: 'number',
      mandatory: true,
      toleranceMin: 18.0,
      toleranceMax: 22.0,
      unit: 'mGy',
      placeholder: 'e.g. 20.1',
    },
    {
      id: 'ct-3',
      order: 3,
      title: 'Water Phantom Hounsfield Unit (HU) Accuracy',
      instruction: 'Measure mean CT number inside water phantom ROI.',
      type: 'number',
      mandatory: true,
      toleranceMin: -4,
      toleranceMax: 4,
      unit: 'HU',
      placeholder: 'e.g. 0.4',
    },
    {
      id: 'ct-4',
      order: 4,
      title: 'Laser Alignment & Table Indexing Precision',
      instruction:
        'Confirm gantry laser bridge and ±0.5 mm table travel repeatability.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'ct-5',
      order: 5,
      title: 'Tube Heat Units & Calibration Log Reference',
      instruction:
        'Record tube cumulative mAs / scan seconds and daily air calibration status.',
      type: 'text',
      mandatory: true,
      placeholder: 'e.g. Air cal passed · Tube load 14,500 slices',
    },
    {
      id: 'ct-6',
      order: 6,
      title: 'QA Phantom ROI Snapshot',
      instruction: 'Attach QA water phantom measurement screenshot.',
      type: 'photo',
      mandatory: false,
    },
  ],
  'CHK-ANAES-500': [
    {
      id: 'an-0',
      order: 1,
      title: 'Pre-Service OT Isolation & Scavenging Line Check',
      instruction:
        'Confirm theatre room is clear of patients and verify central O2/N2O/Air pipeline shutoff pressures.',
      type: 'instruction',
      mandatory: true,
    },
    {
      id: 'an-1',
      order: 2,
      title: 'Breathing Circuit & Vaporizer Interlock Check',
      instruction:
        'Verify dual vaporizer interlock mechanism and soda-lime absorber seal.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'an-2',
      order: 3,
      title: 'Low-Flow Breathing System Leak Rate',
      instruction: 'Measure circuit leak at 30 cmH2O test pressure.',
      type: 'number',
      mandatory: true,
      toleranceMin: 0,
      toleranceMax: 50,
      unit: 'mL/min',
      placeholder: 'e.g. 18',
    },
    {
      id: 'an-3',
      order: 4,
      title: 'Sevoflurane Vaporizer Output at 2.0% Dial',
      instruction: 'Verify anesthetic agent analyzer output at 2.0% setting.',
      type: 'number',
      mandatory: true,
      toleranceMin: 1.8,
      toleranceMax: 2.2,
      unit: '%',
      placeholder: 'e.g. 2.02',
    },
    {
      id: 'an-4',
      order: 5,
      title: 'AGSS Scavenging Flow & Hypoxic Guard Verification',
      instruction:
        'Confirm N2O cut-off activates when O2 pressure drops below safety threshold.',
      type: 'pass_fail',
      mandatory: true,
    },
    {
      id: 'an-5',
      order: 6,
      title: 'O2 Flush & Service Notes',
      instruction:
        'Record O2 sensor replacement due month and technician observations.',
      type: 'text',
      mandatory: true,
      placeholder: 'e.g. Hypoxic guard & AGSS nominal',
    },
    {
      id: 'an-6',
      order: 7,
      title: 'Workstation System Test Confirmation Photo',
      instruction: 'Attach photo of Perseus self-test completion display.',
      type: 'photo',
      mandatory: false,
    },
  ],
};

const DEFAULT_STEPS: PmChecklistStep[] = [
  {
    id: 'std-0',
    order: 1,
    title: 'Clinical Isolation & Pre-PM Safety Lockout Check',
    instruction:
      'Verify device is disconnected from clinical use and confirm with department nurse-in-charge before testing.',
    type: 'instruction',
    mandatory: true,
  },
  {
    id: 'std-1',
    order: 2,
    title: 'Visual Chassis, Connectors & Safety Labels Inspection',
    instruction:
      'Verify enclosure integrity, strain reliefs, cooling vents, and asset QR/warning labels.',
    type: 'pass_fail',
    mandatory: true,
  },
  {
    id: 'std-2',
    order: 3,
    title: 'Protective Earth Ground Resistance',
    instruction:
      'Measure protective earth resistance between mains ground pin and exposed metal chassis.',
    type: 'number',
    mandatory: true,
    toleranceMin: 0,
    toleranceMax: 0.2,
    unit: 'ohm',
    placeholder: 'e.g. 0.08',
  },
  {
    id: 'std-3',
    order: 4,
    title: 'Chassis Leakage Current (IEC 60601-1)',
    instruction:
      'Measure chassis leakage current in normal and reverse mains polarity.',
    type: 'number',
    mandatory: true,
    toleranceMin: 0,
    toleranceMax: 100,
    unit: 'uA',
    placeholder: 'e.g. 38',
  },
  {
    id: 'std-4',
    order: 5,
    title: 'Functional Output & Alarm Verification',
    instruction:
      'Confirm primary therapeutic/diagnostic output accuracy and audible/visual alarm triggers.',
    type: 'pass_fail',
    mandatory: true,
  },
  {
    id: 'std-5',
    order: 6,
    title: 'Preventive Service Findings & Consumables Replaced',
    instruction:
      'Document parts/filters replaced, firmware check, and clinical readiness notes.',
    type: 'text',
    mandatory: true,
    placeholder: 'e.g. Cleaned intake filter, verified battery hold 100%',
  },
  {
    id: 'std-6',
    order: 7,
    title: 'Equipment Safety Tag / Analyzer Photo',
    instruction: 'Upload photo of completed PM sticker or electrical safety analyzer screen.',
    type: 'photo',
    mandatory: false,
  },
];

export function getChecklistStepsForTemplate(templateId: string): PmChecklistStep[] {
  const found = TEMPLATE_STEPS[templateId];
  if (found) return found.map((s) => ({ ...s }));
  return DEFAULT_STEPS.map((s) => ({ ...s }));
}

export function isStepOutOfTolerance(step: PmChecklistStep, value: string): boolean {
  if (step.type !== 'number') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return false;
  if (step.toleranceMin !== undefined && parsed < step.toleranceMin) return true;
  if (step.toleranceMax !== undefined && parsed > step.toleranceMax) return true;
  return false;
}

export function getMeasurementZone(step: PmChecklistStep, value: string): MeasurementZone {
  if (step.type !== 'number') return 'empty';
  const trimmed = value.trim();
  if (!trimmed) return 'empty';
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return 'empty';

  if (isStepOutOfTolerance(step, value)) {
    return 'out_of_range';
  }

  if (step.toleranceMin !== undefined && step.toleranceMax !== undefined) {
    const span = step.toleranceMax - step.toleranceMin;
    if (span > 0) {
      const margin = span * 0.1;
      const nearUpper = parsed >= step.toleranceMax - margin;
      const nearLower = step.toleranceMin > 0 ? parsed <= step.toleranceMin + margin : false;
      if (nearUpper || nearLower) {
        return 'near_limit';
      }
    }
  }
  return 'normal';
}

export function isStepCompleted(step: PmChecklistStep, response?: PmStepResponse): boolean {
  if (!response) return false;
  switch (step.type) {
    case 'instruction':
      return response.value === 'CONFIRMED';
    case 'pass_fail':
      if (response.value === 'PASS') return true;
      if (response.value === 'FAIL') {
        return Boolean(response.comment && response.comment.trim().length > 0);
      }
      return false;
    case 'number': {
      const trimmed = response.value.trim();
      return trimmed.length > 0 && Number.isFinite(Number(trimmed));
    }
    case 'text':
      return response.value.trim().length > 0;
    case 'photo':
      return Boolean(response.photoDataUrl && response.photoDataUrl.startsWith('data:image/'));
    default:
      return false;
  }
}

export function evaluateChecklistProgress(
  steps: PmChecklistStep[],
  responses: Record<string, PmStepResponse>
): ChecklistProgressSummary {
  const totalSteps = steps.length;
  let completedSteps = 0;
  let mandatoryTotal = 0;
  let mandatoryCompleted = 0;
  const outOfToleranceStepIds: string[] = [];
  const failedStepIds: string[] = [];

  for (const step of steps) {
    const resp = responses[step.id];
    const done = isStepCompleted(step, resp);
    if (done) completedSteps += 1;
    if (step.mandatory) {
      mandatoryTotal += 1;
      if (done) mandatoryCompleted += 1;
    }
    const outOfTol = Boolean(resp && isStepOutOfTolerance(step, resp.value));
    if (outOfTol) {
      outOfToleranceStepIds.push(step.id);
      failedStepIds.push(step.id);
    } else if (step.type === 'pass_fail' && resp?.value === 'FAIL') {
      failedStepIds.push(step.id);
    }
  }

  const percent = totalSteps === 0 ? 0 : Math.round((completedSteps / totalSteps) * 100);
  return {
    totalSteps,
    completedSteps,
    mandatoryTotal,
    mandatoryCompleted,
    percent,
    allMandatoryComplete: mandatoryCompleted === mandatoryTotal,
    outOfToleranceStepIds,
    failedStepIds,
    hasOutOfTolerance: outOfToleranceStepIds.length > 0,
    hasFailure: failedStepIds.length > 0,
  };
}

function toUtcDayStartMs(isoOrDate: Date | string): number {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

export function getPmUrgency(
  nextDueAtIso: string,
  status: string,
  nowMs: number = Date.now()
): PmUrgencyInfo {
  const dueDayMs = toUtcDayStartMs(nextDueAtIso);
  const nowDayMs = toUtcDayStartMs(new Date(nowMs));
  const daysRemaining = Math.round((dueDayMs - nowDayMs) / 86_400_000);

  if (daysRemaining < 0) {
    const overdueDays = Math.abs(daysRemaining);
    return {
      urgency: 'OVERDUE',
      daysRemaining,
      countdownLabel: `${overdueDays}d overdue`,
    };
  }
  if (daysRemaining === 0) {
    return {
      urgency: 'DUE_THIS_WEEK',
      daysRemaining: 0,
      countdownLabel: 'Due today',
    };
  }
  if (daysRemaining <= 7) {
    return {
      urgency: 'DUE_THIS_WEEK',
      daysRemaining,
      countdownLabel: `${daysRemaining}d left`,
    };
  }
  return {
    urgency: status === 'COMPLETED' ? 'COMPLETED' : 'UPCOMING',
    daysRemaining,
    countdownLabel: `${daysRemaining}d left`,
  };
}

export function formatDaysCountdown(targetIso: string | null | undefined, nowMs: number = Date.now()): {
  days: number | null;
  label: string;
  isOverdue: boolean;
  isSoon: boolean;
} {
  if (!targetIso) {
    return { days: null, label: 'Not scheduled', isOverdue: false, isSoon: false };
  }
  const targetDayMs = toUtcDayStartMs(targetIso);
  const nowDayMs = toUtcDayStartMs(new Date(nowMs));
  const days = Math.round((targetDayMs - nowDayMs) / 86_400_000);
  if (days < 0) {
    return {
      days,
      label: `Overdue by ${Math.abs(days)}d`,
      isOverdue: true,
      isSoon: false,
    };
  }
  if (days === 0) {
    return { days: 0, label: 'Due today', isOverdue: false, isSoon: true };
  }
  return {
    days,
    label: `${days}d remaining`,
    isOverdue: false,
    isSoon: days <= 14,
  };
}
