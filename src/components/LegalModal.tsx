import React, { useEffect } from 'react';
import { FileText, ShieldCheck, X } from 'lucide-react';

export type LegalDocType = 'privacy' | 'terms' | null;

interface LegalModalProps {
  activeDoc: LegalDocType;
  onClose: () => void;
  onSwitchDoc: (doc: 'privacy' | 'terms') => void;
}

export const LegalModal: React.FC<LegalModalProps> = ({ activeDoc, onClose, onSwitchDoc }) => {
  useEffect(() => {
    if (!activeDoc) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeDoc, onClose]);

  if (!activeDoc) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1025]/70 px-4 py-6 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={onClose}
    >
      <div
        className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-[#E1E3EA] bg-white text-[#1A1759] shadow-xl dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#E1E3EA] bg-[#211D70] px-6 py-4 text-white dark:border-[#24284A]">
          <div className="flex items-center gap-2.5">
            {activeDoc === 'privacy' ? (
              <ShieldCheck className="h-5 w-5 text-[#FBBF24]" />
            ) : (
              <FileText className="h-5 w-5 text-[#FBBF24]" />
            )}
            <h2 id="legal-modal-title" className="font-display text-base font-bold tracking-tight">
              {activeDoc === 'privacy' ? 'Privacy & Data Security Policy' : 'Terms & Conditions of Service'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close legal document"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-indigo-100 hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex border-b border-[#E1E3EA] bg-[#F7F8FC] px-6 dark:border-[#24284A] dark:bg-[#0D1025]">
          <button
            type="button"
            onClick={() => onSwitchDoc('privacy')}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
              activeDoc === 'privacy'
                ? 'border-[#D9232E] text-[#211D70] dark:text-white'
                : 'border-transparent text-slate-500 hover:text-[#211D70] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Privacy Policy
          </button>
          <button
            type="button"
            onClick={() => onSwitchDoc('terms')}
            className={`border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
              activeDoc === 'terms'
                ? 'border-[#D9232E] text-[#211D70] dark:text-white'
                : 'border-transparent text-slate-500 hover:text-[#211D70] dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            Terms & Conditions
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {activeDoc === 'privacy' ? (
            <div className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Effective Date: December 2026 · SunMedX Biomedical Engineering Platform
              </p>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  1. Clinical Equipment Scope & Non-PHI Boundary
                </h3>
                <p>
                  SunMedX is purpose-built for medical equipment lifecycle management, preventive maintenance,
                  NABL calibration traceability, and accreditation readiness. The platform stores asset
                  identifiers, engineering maintenance records, and business contact details provided via demo
                  requests. SunMedX does not require or process patient health records (PHI).
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  2. Information Collected on Public Consultation Forms
                </h3>
                <p>
                  When you submit a Book a Demo or Contact request, we collect your name, work email, hospital
                  or organization name, role, optional phone number, and selected operational modules solely to
                  coordinate technical demonstrations, compliance architecture reviews, and deployment quotes.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  3. Authentication, Credential Protection & Role Isolation
                </h3>
                <p>
                  Staff portal accounts enforce salted password hashing, HMAC-signed session tokens, strict
                  role-based access control (RBAC) separating internal biomedical engineers from third-party
                  AMC/CMC vendors, and rate-limited login protection. Public visitors never receive internal
                  staff account directories or administrative identifiers.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  4. Retention & Hospital Data Governance
                </h3>
                <p>
                  Audit logs, 5-Why CAPA records, and calibration certificates are retained in accordance with
                  NABH, JCI, TJC, and CDSCO inspection windows. Hospital administrators may request export or
                  deletion of demo consultation records at any time through their assigned implementation lead.
                </p>
              </section>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Effective Date: December 2026 · SunMedX Biomedical Engineering Platform
              </p>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  1. Authorized Use & Hospital Responsibilities
                </h3>
                <p>
                  Access to the SunMedX Staff Portal is restricted to authorized hospital biomedical engineering
                  personnel, quality compliance officers, medical directors, and credentialed AMC/CMC service
                  partners. Credentials may not be shared across individuals or automated scraping tools.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  2. Clinical Lockout & Safety Decision Support
                </h3>
                <p>
                  SunMedX provides automated risk scoring, overdue preventive maintenance escalations, and
                  out-of-tolerance calibration lockout flags to support hospital safety protocols. Final
                  clinical release or quarantine of medical devices remains the responsibility of certified
                  biomedical engineers and the Hospital BME Head.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  3. Demo Environments & Sandbox Notice
                </h3>
                <p>
                  Public evaluation and sandbox deployments are intended strictly for workflow validation and
                  technical demonstration. Production hospital deployments must utilize dedicated environment
                  secrets, TLS transport encryption, and verified administrative credentials.
                </p>
              </section>

              <section className="space-y-1.5">
                <h3 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                  4. Intellectual Property & Compliance Documentation
                </h3>
                <p>
                  All software workflows, structured compliance templates, and brand assets remain the property
                  of SunMedX. Hospitals retain full ownership of all uploaded equipment registries, service
                  histories, CAPA records, and NABL calibration certificates.
                </p>
              </section>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end border-t border-[#E1E3EA] bg-[#F7F8FC] px-6 py-3.5 dark:border-[#24284A] dark:bg-[#0D1025]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1A1759]"
          >
            Close Document
          </button>
        </div>
      </div>
    </div>
  );
};
