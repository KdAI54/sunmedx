import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarCheck,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Lock,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import calibrationLabJpg from '../assets/images/calibration_metrology_lab_opt.jpg';
import calibrationLabWebp from '../assets/images/calibration_metrology_lab.webp';
import heroClinicalJpg from '../assets/images/hero_clinical_bme_opt.jpg';
import heroClinicalWebp from '../assets/images/hero_clinical_bme.webp';
import { LegalModal, type LegalDocType } from '../components/LegalModal';
import { SunMedXLogo } from '../components/SunMedXLogo';
import { useAuth } from '../context/AuthContext';

interface LandingPageProps {
  initialLegalDoc?: LegalDocType;
}

interface DemoRequestResponse {
  ok: boolean;
  referenceId: string;
  submittedAt: string;
  demoCredentials?: {
    email: string;
    password: string;
    role: string;
  };
}

const ROLE_OPTIONS = [
  { value: 'BME_HEAD', label: 'Biomedical Engineering Head / Director' },
  { value: 'BIOMEDICAL_ENGINEER', label: 'Senior Biomedical Engineer / Technician' },
  { value: 'HOSPITAL_ADMIN', label: 'Hospital / Medical Superintendent' },
  { value: 'QUALITY_COMPLIANCE', label: 'Quality & NABH / JCI Accreditation Lead' },
  { value: 'CLINICAL_OPS', label: 'ICU / OT Clinical Operations Lead' },
  { value: 'VENDOR_PARTNER', label: 'OEM / AMC / CMC Service Partner' },
  { value: 'IT_SECURITY', label: 'Healthcare IT & Information Security' },
];

const FLEET_SIZE_OPTIONS = [
  { value: 'UNDER_100', label: 'Under 100 clinical assets' },
  { value: '100_500', label: '100 – 500 clinical assets' },
  { value: '500_2000', label: '500 – 2,000 assets (Tertiary Care)' },
  { value: '2000_PLUS', label: '2,000+ assets (Multi-Hospital Network)' },
];

const CONSULTATION_OPTIONS = [
  {
    value: 'LIVE_DEMO',
    title: 'Live Guided Demo',
    detail: 'Instant sandbox login credentials + guided walkthrough',
  },
  {
    value: 'AUDIT_WALKTHROUGH',
    title: 'NABH / JCI Audit Brief',
    detail: 'Clause mapping & evidence binder review',
  },
  {
    value: 'SECURITY_REVIEW',
    title: 'Security & Architecture',
    detail: 'RBAC, encryption & deployment options',
  },
  {
    value: 'ENTERPRISE_QUOTE',
    title: 'Enterprise Rollout Contact',
    detail: 'Multi-hospital licensing & migration scope',
  },
];

const MODULE_OPTIONS = [
  { id: 'NABH_JCI_AUDIT', label: 'NABH / JCI Audit Readiness Binder' },
  { id: 'PREDICTIVE_PM', label: 'Multi-Condition Predictive PM' },
  { id: 'CALIBRATION_LOCKOUT', label: 'NABL Calibration & Clinical Lockout' },
  { id: 'CAPA_WORK_ORDERS', label: '5-Why CAPA & SLA Work Orders' },
  { id: 'VENDOR_AMC_PORTAL', label: 'AMC / CMC Vendor SLA Portal' },
  { id: 'API_HL7_INTEGRATION', label: 'OpenAPI & Hospital Integration' },
];

const CAPABILITIES = [
  {
    num: '01.',
    title: 'Risk-Scored UMDNS & ECRI Asset Registry',
    body: 'Track life-support, diagnostic, and therapeutic fleets across ICU beds, operating theatres, and imaging suites with automated age, failure, and criticality scoring.',
    detail: '20+ clinical classifications · QR & RFID Asset Tags',
  },
  {
    num: '02.',
    title: 'Calibration Traceability & Clinical Lockout',
    body: 'Automatically quarantine out-of-tolerance or overdue life-support equipment before unsafe bedside use, linked directly to NABL ISO/IEC 17025 certificates.',
    detail: 'Zero uncalibrated deployment · Immediate BME alerts',
  },
  {
    num: '03.',
    title: 'Multi-Condition Preventive Maintenance',
    body: 'Trigger PM schedules using calendar intervals, equipment run-hours, or sterilization cycle counters with step-level quantitative tolerance verification.',
    detail: 'Calendar + Run-Hours + Cycle Triggers',
  },
  {
    num: '04.',
    title: 'Mandatory 5-Why CAPA Closure Gates',
    body: 'Enforce structured root-cause analysis and supervisor digital sign-off on high-severity work orders before critical equipment returns to clinical duty.',
    detail: 'Digital Sign-Offs · SLA Escalation Tiers',
  },
];

const COMPLIANCE_MATRIX = [
  {
    standard: 'NABH 5th Ed.',
    clause: 'FMS.3.7 & FMS.3.8',
    control: 'Preventive maintenance execution logs, NABL traceable calibration certificates, and real-time clinical lockout tags.',
    artifact: '12-Month PM & Calibration Binder',
  },
  {
    standard: 'JCI 8th Ed.',
    clause: 'FMS.4 & FMS.8.1',
    control: 'High-risk life-support inventory scoring, scheduled safety testing, and documented interim risk measures.',
    artifact: 'Life-Safety Risk Register',
  },
  {
    standard: 'TJC',
    clause: 'EC.02.04.03',
    control: '100% completion verification on high-risk life-support devices including defibrillator discharge & ventilator flow checks.',
    artifact: 'Signed Work Order Audit Trail',
  },
  {
    standard: 'CDSCO MDR',
    clause: 'Rule 41 & Registry',
    control: 'IEC 60601 electrical leakage verification logs paired with UMDNS/ECRI model serial traceability.',
    artifact: 'Medical Device Compliance Ledger',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ initialLegalDoc = null }) => {
  const { apiFetch, navigate, darkMode, toggleDarkMode } = useAuth();
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(initialLegalDoc);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [labImgFailed, setLabImgFailed] = useState(false);

  // Demo & contact form state
  const [fullName, setFullName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState('BME_HEAD');
  const [fleetSize, setFleetSize] = useState('100_500');
  const [preferredContact, setPreferredContact] = useState('LIVE_DEMO');
  const [selectedOptions, setSelectedOptions] = useState<string[]>([
    'NABH_JCI_AUDIT',
    'CALIBRATION_LOCKOUT',
  ]);
  const [notes, setNotes] = useState('');
  const [websiteTrap, setWebsiteTrap] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<DemoRequestResponse | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  const toggleModuleOption = (optionId: string) => {
    setSelectedOptions((prev) =>
      prev.includes(optionId) ? prev.filter((item) => item !== optionId) : [...prev, optionId]
    );
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleDemoSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (fullName.trim().length < 2) {
      setFormError('Please enter your full name.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workEmail.trim())) {
      setFormError('Please enter a valid work or institutional email address.');
      return;
    }
    if (organization.trim().length < 2) {
      setFormError('Please enter your hospital or healthcare organization name.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<DemoRequestResponse>('/demo-requests', {
        method: 'POST',
        body: {
          fullName: fullName.trim(),
          workEmail: workEmail.trim(),
          organization: organization.trim(),
          phone: phone.trim(),
          role,
          fleetSize,
          preferredContact,
          selectedOptions,
          notes: notes.trim(),
          website: websiteTrap,
        },
      });
      setConfirmation(res);
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to submit demo request. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const resetForm = () => {
    setConfirmation(null);
    setFormError(null);
    setCopiedCreds(false);
    setFullName('');
    setWorkEmail('');
    setOrganization('');
    setPhone('');
    setNotes('');
  };

  const handleCopyCredentials = async () => {
    if (!confirmation?.demoCredentials) return;
    const text = `Email: ${confirmation.demoCredentials.email}\nPassword: ${confirmation.demoCredentials.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCreds(true);
      setTimeout(() => setCopiedCreds(false), 3000);
    } catch {
      // clipboard blocked in non-focused context; credentials remain selectable inline
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
      {/* Top Bar: 3 clean zones (Brand, 4 single-line nav links, 1 CTA) */}
      <header className="sticky top-0 z-40 border-b border-[#E1E3EA] bg-white/95 backdrop-blur-sm dark:border-[#24284A] dark:bg-[#0D1025]/95">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#platform"
            onClick={(e) => {
              e.preventDefault();
              scrollToSection('platform');
            }}
            className="shrink-0 focus:outline-none"
          >
            <SunMedXLogo darkText={!darkMode} />
          </a>

          <nav aria-label="Primary navigation" className="hidden items-center gap-7 md:flex">
            <a
              href="#platform"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('platform');
              }}
              className="whitespace-nowrap shrink-0 text-sm font-semibold text-slate-600 transition-colors hover:text-[#211D70] dark:text-slate-300 dark:hover:text-white"
            >
              Platform
            </a>
            <a
              href="#capabilities"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('capabilities');
              }}
              className="whitespace-nowrap shrink-0 text-sm font-semibold text-slate-600 transition-colors hover:text-[#211D70] dark:text-slate-300 dark:hover:text-white"
            >
              Capabilities
            </a>
            <a
              href="#compliance"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('compliance');
              }}
              className="whitespace-nowrap shrink-0 text-sm font-semibold text-slate-600 transition-colors hover:text-[#211D70] dark:text-slate-300 dark:hover:text-white"
            >
              Compliance
            </a>
            <a
              href="#book-demo"
              onClick={(e) => {
                e.preventDefault();
                scrollToSection('book-demo');
              }}
              className="whitespace-nowrap shrink-0 text-sm font-semibold text-slate-600 transition-colors hover:text-[#211D70] dark:text-slate-300 dark:hover:text-white"
            >
              Contact
            </a>
          </nav>

          <button
            type="button"
            onClick={() => scrollToSection('book-demo')}
            className="whitespace-nowrap shrink-0 rounded-md bg-[#D9232E] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C]"
          >
            Book a Demo
          </button>
        </div>
      </header>

      {/* Section 1: Hero Split Band (Deep Royal Indigo inspired by BITS Pilani institutional header) */}
      <section
        id="platform"
        className="border-b border-[#24284A] bg-[#211D70] text-white"
      >
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-stretch gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:gap-12 lg:px-8 lg:py-20">
          <div className="flex flex-col justify-center lg:col-span-6">
            <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#FBBF24]">
              Clinical Asset Governance & Biomedical CMMS
            </p>
            <h1
              className="mt-4 font-display font-bold tracking-tight text-white"
              style={{ fontSize: 'clamp(2.15rem, 3.8vw, 3.35rem)', lineHeight: 1.08, textWrap: 'balance' }}
            >
              Medical-Grade Biomedical Engineering & Audit Readiness
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-indigo-100 sm:text-lg">
              Preventive maintenance, NABL calibration clinical lockout, and mandatory 5-Why CAPA
              enforcement in one unified hospital engineering workspace.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => scrollToSection('book-demo')}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-md bg-[#D9232E] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C]"
              >
                <CalendarCheck className="h-4 w-4" />
                <span>Book a Demo</span>
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('compliance')}
                className="inline-flex items-center gap-2 whitespace-nowrap rounded-md border border-indigo-300/40 bg-[#1A1759] px-5 py-3 text-sm font-semibold text-white transition-colors hover:border-white/70 hover:bg-[#15124A]"
              >
                <span>Accreditation Matrix</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-7 font-mono text-xs tracking-wide text-indigo-200/90">
              NABH 5th Ed. · JCI FMS.4 · TJC EC.02 · CDSCO MDR 2017 · ISO/IEC 17025
            </p>
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] overflow-hidden rounded-xl border border-indigo-400/25 bg-[#15124A] shadow-2xl">
              {!heroImgFailed ? (
                <picture className="block h-full w-full">
                  <source srcSet={heroClinicalWebp} type="image/webp" />
                  <img
                    src={heroClinicalJpg}
                    alt="Biomedical engineer inspecting ICU ventilation and patient monitoring instrumentation"
                    width={1200}
                    height={670}
                    loading="eager"
                    decoding="sync"
                    fetchPriority="high"
                    onError={() => setHeroImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                </picture>
              ) : (
                <div className="flex h-full min-h-[320px] flex-col items-center justify-center bg-[#15124A] p-8 text-center">
                  <Activity className="h-12 w-12 text-[#FBBF24]" />
                  <p className="mt-3 font-display text-lg font-bold text-white">
                    Clinical Engineering Command Suite
                  </p>
                  <p className="mt-1 text-sm text-indigo-200">
                    Real-time ICU & OT instrumentation telemetry
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Full-Width Clinical Benchmark Strip */}
        <div className="border-t border-indigo-400/20 bg-[#1A1759]">
          <div className="mx-auto grid max-w-7xl grid-cols-2 divide-x divide-indigo-400/15 sm:grid-cols-4">
            <div className="px-4 py-5 sm:px-6">
              <div className="font-mono text-2xl font-bold tabular-nums text-white sm:text-3xl">
                99.4%
              </div>
              <div className="mt-1 text-xs font-medium text-indigo-200">
                Life-Support Uptime Target
              </div>
            </div>
            <div className="px-4 py-5 sm:px-6">
              <div className="font-mono text-2xl font-bold tabular-nums text-[#FBBF24] sm:text-3xl">
                100%
              </div>
              <div className="mt-1 text-xs font-medium text-indigo-200">
                5-Why CAPA Closure Enforcement
              </div>
            </div>
            <div className="px-4 py-5 sm:px-6">
              <div className="font-mono text-2xl font-bold tabular-nums text-white sm:text-3xl">
                4 Standards
              </div>
              <div className="mt-1 text-xs font-medium text-indigo-200">
                NABH · JCI · TJC · CDSCO Mapped
              </div>
            </div>
            <div className="px-4 py-5 sm:px-6">
              <div className="font-mono text-2xl font-bold tabular-nums text-white sm:text-3xl">
                Zero
              </div>
              <div className="mt-1 text-xs font-medium text-indigo-200">
                Uncalibrated Device Releases
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Core Biomedical Architecture & Metrology Lab */}
      <section id="capabilities" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#D9232E]">
            Engineered For Clinical Reliability
          </p>
          <h2
            className="mt-2.5 font-display text-3xl font-bold tracking-tight text-[#211D70] dark:text-white sm:text-4xl"
            style={{ textWrap: 'balance' }}
          >
            Built around biomedical workflows, not generic facilities spreadsheets
          </h2>
          <p className="mt-3 text-base leading-relaxed text-slate-600 dark:text-slate-300">
            Every workflow mirrors hospital accreditation controls—from UMDNS hazard scoring at intake
            to dual-signature supervisor clearance after repair.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:col-span-7">
            {CAPABILITIES.map((item) => (
              <div
                key={item.num}
                className="flex flex-col justify-between rounded-xl border border-[#E1E3EA] bg-white p-6 shadow-xs dark:border-[#24284A] dark:bg-[#141836]"
              >
                <div>
                  <span className="font-mono text-sm font-bold text-[#D9232E]">{item.num}</span>
                  <h3 className="mt-2 font-display text-lg font-bold text-[#211D70] dark:text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.body}
                  </p>
                </div>
                <p className="mt-5 border-t border-slate-100 pt-3 font-mono text-[11px] font-medium text-slate-500 dark:border-[#24284A] dark:text-slate-400">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>

          <div className="overflow-hidden rounded-xl border border-[#E1E3EA] bg-white shadow-xs dark:border-[#24284A] dark:bg-[#141836] lg:col-span-5">
            <div className="aspect-[4/3] w-full overflow-hidden bg-[#1A1759]">
              {!labImgFailed ? (
                <picture className="block h-full w-full">
                  <source srcSet={calibrationLabWebp} type="image/webp" />
                  <img
                    src={calibrationLabJpg}
                    alt="Biomedical metrology workbench conducting infusion pump and defibrillator calibration"
                    width={960}
                    height={717}
                    loading="lazy"
                    decoding="async"
                    onError={() => setLabImgFailed(true)}
                    className="h-full w-full object-cover"
                  />
                </picture>
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-6 text-center text-white">
                  <ShieldCheck className="h-10 w-10 text-[#FBBF24]" />
                  <p className="mt-3 font-display text-base font-bold">
                    ISO/IEC 17025 Metrology Traceability
                  </p>
                </div>
              )}
            </div>
            <div className="p-6">
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#211D70] dark:text-[#FBBF24]">
                Closed-Loop Clinical Lockout
              </p>
              <h3 className="mt-1.5 font-display text-xl font-bold text-[#211D70] dark:text-white">
                Out-of-tolerance instruments never slip back to ICU wards
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                When a pre/post calibration check exceeds reference tolerances—or exceeds PM grace
                windows—SunMedX automatically flips the asset to{' '}
                <span className="font-mono text-xs font-semibold text-[#D9232E]">CLINICALLY_BLOCKED</span>{' '}
                and notifies both department leads and the BME Head.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Accreditation & Audit Proof Matrix */}
      <section
        id="compliance"
        className="border-y border-[#E1E3EA] bg-white py-16 dark:border-[#24284A] dark:bg-[#141836] lg:py-20"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#D9232E]">
                Audit-Ready Documentation
              </p>
              <h2
                className="mt-2 font-display text-3xl font-bold tracking-tight text-[#211D70] dark:text-white"
                style={{ textWrap: 'balance' }}
              >
                Inspection clauses mapped directly to digital evidence
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Export clause-indexed compliance binders in minutes before assessor visits.
            </p>
          </div>

          <div className="mt-8 overflow-x-auto rounded-xl border border-[#E1E3EA] dark:border-[#24284A]">
            <table className="w-full min-w-[680px] border-collapse text-left text-sm">
              <thead>
                <tr className="bg-[#211D70] text-white">
                  <th className="px-5 py-3.5 font-display text-xs font-bold uppercase tracking-wider">
                    Standard
                  </th>
                  <th className="px-5 py-3.5 font-display text-xs font-bold uppercase tracking-wider">
                    Clause Scope
                  </th>
                  <th className="px-5 py-3.5 font-display text-xs font-bold uppercase tracking-wider">
                    Automated System Control
                  </th>
                  <th className="px-5 py-3.5 font-display text-xs font-bold uppercase tracking-wider">
                    Exportable Artifact
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E1E3EA] bg-white dark:divide-[#24284A] dark:bg-[#0D1025]">
                {COMPLIANCE_MATRIX.map((row) => (
                  <tr
                    key={row.standard}
                    className="transition-colors hover:bg-[#F7F8FC] dark:hover:bg-[#141836]"
                  >
                    <td className="px-5 py-4 font-display font-bold text-[#211D70] dark:text-white whitespace-nowrap">
                      {row.standard}
                    </td>
                    <td className="px-5 py-4 font-mono text-xs font-semibold text-[#D9232E] whitespace-nowrap">
                      {row.clause}
                    </td>
                    <td className="px-5 py-4 text-slate-600 dark:text-slate-300">{row.control}</td>
                    <td className="px-5 py-4 font-mono text-xs font-medium text-[#1A1759] dark:text-indigo-200 whitespace-nowrap">
                      {row.artifact}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 4: Book a Demo + Contact Form (BITS Pilani WILP inspired clean structured inquiry card) */}
      <section
        id="book-demo"
        className="bg-[#F7F8FC] py-16 dark:bg-[#0D1025] lg:py-24"
      >
        <div className="mx-auto grid max-w-7xl grid-cols-1 gap-12 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
          {/* Left Context & Assurance Column */}
          <div className="flex flex-col justify-between lg:col-span-5">
            <div>
              <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#D9232E]">
                Schedule A Clinical Walkthrough
              </p>
              <h2
                className="mt-3 font-display text-3xl font-bold tracking-tight text-[#211D70] dark:text-white sm:text-4xl"
                style={{ textWrap: 'balance' }}
              >
                Book a tailored SunMedX demo for your hospital team
              </h2>
              <p className="mt-4 text-base leading-relaxed text-slate-600 dark:text-slate-300">
                Select your role, equipment fleet scale, and compliance priorities. A biomedical
                systems architect will configure a focused walkthrough—never a generic sales pitch.
              </p>

              <div className="mt-8 space-y-5">
                <div className="flex items-start gap-3.5">
                  <ClipboardCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#D9232E]" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                      Role-Specific Sandbox Walkthrough
                    </h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      See views tailored for BME Heads, Senior Technicians, Quality Officers, and AMC Vendors.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#211D70] dark:text-[#FBBF24]" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                      Hospital Security & Data Governance Brief
                    </h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Zero-PHI equipment telemetry boundary, strict RBAC permissions, and audit log retention.
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-3.5">
                  <Activity className="mt-0.5 h-5 w-5 shrink-0 text-[#1D9E75]" />
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                      Rapid Fleet Onboarding Blueprint
                    </h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                      Migrate existing UMDNS/ECRI spreadsheets, PM calendars, and vendor contracts cleanly.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-10 rounded-xl border border-[#E1E3EA] bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <p className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Existing Hospital Staff & Partners
              </p>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
                Already onboarded to a SunMedX clinical workspace? Access your hospital portal from the
                footer sign-in control below.
              </p>
            </div>
          </div>

          {/* Right Form Card */}
          <div className="lg:col-span-7">
            <div className="overflow-hidden rounded-xl border border-[#E1E3EA] bg-white shadow-sm dark:border-[#24284A] dark:bg-[#141836]">
              <div className="h-1.5 w-full bg-[#211D70]" />
              <div className="p-6 sm:p-8">
                {confirmation ? (
                  <div className="py-6">
                    <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-6 w-6" />
                    </div>
                    <h3 className="mt-4 font-display text-2xl font-bold text-[#211D70] dark:text-white">
                      Demo Consultation Scheduled
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                      Thank you, <span className="font-semibold">{fullName}</span>. Our biomedical systems
                      specialist has logged your request for{' '}
                      <span className="font-semibold">{organization}</span> and will reach out at{' '}
                      <span className="font-mono text-xs">{workEmail}</span> within 1 business day.
                    </p>
                    <div className="mt-5 rounded-lg border border-[#E1E3EA] bg-[#F7F8FC] p-4 dark:border-[#24284A] dark:bg-[#0D1025]">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">Reference ID</span>
                        <span className="font-mono font-bold text-[#211D70] dark:text-[#FBBF24]">
                          {confirmation.referenceId}
                        </span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400">Selected Track</span>
                        <span className="font-semibold text-[#1A1759] dark:text-slate-200">
                          {CONSULTATION_OPTIONS.find((c) => c.value === preferredContact)?.title}
                        </span>
                      </div>
                    </div>

                    {confirmation.demoCredentials && (
                      <div className="mt-5 rounded-lg border border-indigo-200 bg-indigo-50/70 p-4 dark:border-[#2D325A] dark:bg-[#0D1025]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#211D70] dark:text-[#FBBF24]">
                            Your Live Demo Credentials
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyCredentials}
                            className="inline-flex items-center gap-1 rounded border border-[#CACDD8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#2D325A] dark:bg-[#141836] dark:text-slate-200"
                          >
                            <Copy className="h-3 w-3" />
                            <span>{copiedCreds ? 'Copied' : 'Copy Credentials'}</span>
                          </button>
                        </div>

                        <div className="mt-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-400">Demo Login Email</span>
                            <span className="select-all font-mono font-semibold text-[#1A1759] dark:text-white">
                              {confirmation.demoCredentials.email}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-400">One-Time Password</span>
                            <span className="select-all font-mono font-semibold text-[#D9232E] dark:text-rose-300">
                              {confirmation.demoCredentials.password}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-400">Assigned Demo Role</span>
                            <span className="font-mono text-[11px] font-semibold text-[#211D70] dark:text-indigo-300">
                              {confirmation.demoCredentials.role}
                            </span>
                          </div>
                        </div>

                        <p className="mt-3 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          Copy these credentials now—for security, the sign-in form is not pre-filled and this password will not be shown again. Sample data only, with no real clinical or patient records.
                        </p>
                      </div>
                    )}

                    <div className="mt-6 flex flex-wrap items-center gap-3">
                      {confirmation.demoCredentials && (
                        <button
                          type="button"
                          onClick={() => navigate('/login')}
                          className="inline-flex items-center gap-1.5 rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          <span>Go to Demo Sign In</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={resetForm}
                        className="rounded-md border border-[#CACDD8] px-4 py-2 text-xs font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#2D325A] dark:text-slate-200 dark:hover:bg-[#1E234B]"
                      >
                        Submit Another Inquiry
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleDemoSubmit} className="space-y-5" noValidate>
                    <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 pb-4 dark:border-[#24284A]">
                      <div>
                        <h3 className="font-display text-xl font-bold text-[#211D70] dark:text-white">
                          Book a Demo & Contact Team
                        </h3>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Configure your clinical consultation track and operational priorities
                        </p>
                      </div>
                      <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#211D70] dark:text-[#FBBF24]">
                        Response &lt; 24h
                      </span>
                    </div>

                    {/* Honeypot field for automated bot filtering */}
                    <div className="sr-only" aria-hidden="true">
                      <label htmlFor="demo-website">Website</label>
                      <input
                        id="demo-website"
                        type="text"
                        tabIndex={-1}
                        autoComplete="off"
                        value={websiteTrap}
                        onChange={(e) => setWebsiteTrap(e.target.value)}
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="demo-full-name"
                          className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                        >
                          Full Name *
                        </label>
                        <input
                          id="demo-full-name"
                          type="text"
                          required
                          maxLength={120}
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Dr. Ananya Sharma"
                          className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="demo-work-email"
                          className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                        >
                          Work Email *
                        </label>
                        <input
                          id="demo-work-email"
                          type="email"
                          required
                          maxLength={160}
                          value={workEmail}
                          onChange={(e) => setWorkEmail(e.target.value)}
                          placeholder="name@hospital.org"
                          className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="demo-org"
                          className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                        >
                          Hospital / Healthcare Network *
                        </label>
                        <input
                          id="demo-org"
                          type="text"
                          required
                          maxLength={160}
                          value={organization}
                          onChange={(e) => setOrganization(e.target.value)}
                          placeholder="Apex Tertiary Care Hospital"
                          className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="demo-phone"
                          className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                        >
                          Direct Phone (Optional)
                        </label>
                        <input
                          id="demo-phone"
                          type="tel"
                          maxLength={32}
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+91 98200 00000"
                          className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="demo-role"
                          className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                        >
                          Your Role *
                        </label>
                        <select
                          id="demo-role"
                          value={role}
                          onChange={(e) => setRole(e.target.value)}
                          className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="demo-fleet-size"
                          className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                        >
                          Medical Equipment Fleet Size
                        </label>
                        <select
                          id="demo-fleet-size"
                          value={fleetSize}
                          onChange={(e) => setFleetSize(e.target.value)}
                          className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        >
                          {FLEET_SIZE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Consultation Option Selector */}
                    <div>
                      <span className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Consultation Option *
                      </span>
                      <div className="mt-2 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {CONSULTATION_OPTIONS.map((option) => {
                          const selected = preferredContact === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              onClick={() => setPreferredContact(option.value)}
                              className={`flex flex-col rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                                selected
                                  ? 'border-[#211D70] bg-indigo-50/70 dark:border-[#FBBF24] dark:bg-[#1E234B]'
                                  : 'border-[#E1E3EA] bg-[#F7F8FC]/60 hover:border-[#211D70]/40 dark:border-[#24284A] dark:bg-[#0D1025]'
                              }`}
                            >
                              <span className="text-xs font-bold text-[#211D70] dark:text-white">
                                {option.title}
                              </span>
                              <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                {option.detail}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Modules / Areas of Interest (Multi-select Options) */}
                    <div>
                      <span className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Modules & Priorities to Cover
                      </span>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {MODULE_OPTIONS.map((mod) => {
                          const checked = selectedOptions.includes(mod.id);
                          return (
                            <button
                              key={mod.id}
                              type="button"
                              onClick={() => toggleModuleOption(mod.id)}
                              aria-pressed={checked}
                              className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-left text-xs font-medium transition-colors ${
                                checked
                                  ? 'border-[#211D70] bg-[#211D70] text-white dark:border-[#FBBF24] dark:bg-[#211D70]'
                                  : 'border-[#CACDD8] bg-white text-slate-700 hover:bg-slate-50 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-300'
                              }`}
                            >
                              <span
                                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                  checked
                                    ? 'border-white bg-white text-[#211D70]'
                                    : 'border-slate-300 dark:border-slate-600'
                                }`}
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <span className="leading-snug">{mod.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="demo-notes"
                        className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                      >
                        Accreditation Timeline or Specific Requirements (Optional)
                      </label>
                      <textarea
                        id="demo-notes"
                        rows={2}
                        maxLength={1000}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="e.g., Preparing for NABH assessment in Q2; migrating 450 ICU & OT devices..."
                        className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                      />
                    </div>

                    {formError && (
                      <div
                        role="alert"
                        className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
                      >
                        {formError}
                      </div>
                    )}

                    <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-[11px] leading-normal text-slate-500 dark:text-slate-400">
                        By submitting, you agree to our{' '}
                        <button
                          type="button"
                          onClick={() => setLegalDoc('privacy')}
                          className="font-semibold text-[#211D70] underline hover:text-[#D9232E] dark:text-indigo-300"
                        >
                          Privacy Policy
                        </button>{' '}
                        and{' '}
                        <button
                          type="button"
                          onClick={() => setLegalDoc('terms')}
                          className="font-semibold text-[#211D70] underline hover:text-[#D9232E] dark:text-indigo-300"
                        >
                          Terms & Conditions
                        </button>
                        .
                      </p>
                      <button
                        type="submit"
                        disabled={submitting}
                        className="whitespace-nowrap shrink-0 rounded-md bg-[#D9232E] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C] disabled:opacity-60"
                      >
                        {submitting ? 'Submitting Request...' : 'Request Demo Consultation'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Institutional Footer with Legal Links & Small Staff Login Entry Button */}
      <footer className="border-t border-[#24284A] bg-[#15124A] text-indigo-100">
        <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
          <div className="flex flex-col justify-between gap-6 border-b border-indigo-400/20 pb-8 md:flex-row md:items-center">
            <div>
              <SunMedXLogo subtitle="Biomedical Engineering CMMS" />
              <p className="mt-2.5 max-w-md text-xs leading-relaxed text-indigo-200/80">
                Hospital biomedical asset governance, preventive maintenance scheduling, NABL calibration
                lockout, and accreditation readiness.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={toggleDarkMode}
                aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-indigo-400/30 bg-[#1A1759] px-3 text-xs font-medium text-indigo-100 hover:border-indigo-300/60 hover:text-white"
              >
                {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span>{darkMode ? 'Light' : 'Dark'}</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/login')}
                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-indigo-300/40 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
              >
                <Lock className="h-3.5 w-3.5 text-[#FBBF24]" />
                <span>Staff Portal Login</span>
              </button>
            </div>
          </div>

          <div className="mt-6 flex flex-col justify-between gap-4 text-xs text-indigo-200/75 sm:flex-row sm:items-center">
            <p>© {new Date().getFullYear()} SunMedX Biomedical Systems · NABH · JCI · TJC · CDSCO</p>

            <div className="flex flex-wrap items-center gap-5">
              <button
                type="button"
                onClick={() => setLegalDoc('privacy')}
                className="font-medium hover:text-white hover:underline"
              >
                Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => setLegalDoc('terms')}
                className="font-medium hover:text-white hover:underline"
              >
                Terms & Conditions
              </button>
              <a
                href="#book-demo"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToSection('book-demo');
                }}
                className="font-medium hover:text-white hover:underline"
              >
                Book a Demo
              </a>
            </div>
          </div>
        </div>
      </footer>

      <LegalModal
        activeDoc={legalDoc}
        onClose={() => setLegalDoc(null)}
        onSwitchDoc={(doc) => setLegalDoc(doc)}
      />
    </div>
  );
};
