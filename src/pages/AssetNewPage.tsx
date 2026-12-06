import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { Asset, AssetCriticality, Department } from '../types/cmms';

interface DraftAssetForm {
  name: string;
  make: string;
  model: string;
  serialNumber: string;
  umdnsCode: string;
  ecriCode: string;
  departmentId: string;
  criticality: AssetCriticality;
  currentLocation: string;
  purchaseDate: string;
  installationDate: string;
  warrantyExpiry: string;
  expectedLifespanYears: string;
  purchaseCost: string;
  firmwareVersion: string;
}

const INITIAL_FORM: DraftAssetForm = {
  name: '',
  make: '',
  model: '',
  serialNumber: '',
  umdnsCode: '14-361',
  ecriCode: 'ECRI-14361',
  departmentId: 'dept-icu',
  criticality: 'LIFE_SUPPORT',
  currentLocation: '',
  purchaseDate: '2026-12-01',
  installationDate: '2026-12-02',
  warrantyExpiry: '2029-12-01',
  expectedLifespanYears: '8',
  purchaseCost: '1250000',
  firmwareVersion: 'v1.0.0',
};

let cachedDraft: DraftAssetForm | null = null;

export const AssetNewPage: React.FC = () => {
  const { apiFetch, navigate } = useAuth();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState<DraftAssetForm>(() => cachedDraft ?? INITIAL_FORM);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    apiFetch<Department[]>('/departments').then(setDepartments).catch(() => {});
  }, [apiFetch]);

  const updateField = <K extends keyof DraftAssetForm>(key: K, value: DraftAssetForm[K]) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      cachedDraft = next;
      return next;
    });
  };

  const markTouched = (key: string) => setTouched((prev) => ({ ...prev, [key]: true }));

  const step1Valid =
    form.name.trim().length >= 2 &&
    form.make.trim().length >= 2 &&
    form.model.trim().length >= 1 &&
    form.serialNumber.trim().length >= 3;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!step1Valid) {
      setStep(1);
      setError('Complete all mandatory device identification fields.');
      return;
    }

    setSaving(true);
    try {
      const created = await apiFetch<Asset>('/assets', {
        method: 'POST',
        body: {
          ...form,
          expectedLifespanYears: Number(form.expectedLifespanYears) || 8,
          purchaseCost: Number(form.purchaseCost) || 0,
        },
      });
      cachedDraft = null;
      navigate(`/assets/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to onboard asset.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={() => navigate('/assets')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Register
        </button>
        <span className="text-xs text-slate-400">Draft auto-saved</span>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
          Onboard Medical Equipment
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Multi-step biomedical commissioning & risk classification
        </p>

        {/* Stepper */}
        <div className="mt-6 grid grid-cols-3 gap-2 border-b border-slate-100 pb-5 dark:border-slate-800">
          {[
            { num: 1, title: '1. Identification' },
            { num: 2, title: '2. Clinical Placement' },
            { num: 3, title: '3. Lifecycle & Cost' },
          ].map((s) => (
            <button
              key={s.num}
              type="button"
              onClick={() => setStep(s.num as 1 | 2 | 3)}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
                step === s.num
                  ? 'bg-[#1D9E75] text-white'
                  : step > s.num
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              {step > s.num && <Check className="h-3.5 w-3.5" />}
              {s.title}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-5">
          {step === 1 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="new-asset-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Equipment Name *
                </label>
                <input
                  id="new-asset-name"
                  type="text"
                  required
                  value={form.name}
                  onBlur={() => markTouched('name')}
                  onChange={(e) => updateField('name', e.target.value)}
                  placeholder="e.g., ICU Transport Ventilator"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                {touched.name && form.name.trim().length < 2 && (
                  <p className="mt-1 text-xs text-rose-600">Enter a descriptive equipment name.</p>
                )}
              </div>

              <div>
                <label htmlFor="new-asset-make" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Manufacturer (Make) *
                </label>
                <input
                  id="new-asset-make"
                  type="text"
                  required
                  value={form.make}
                  onBlur={() => markTouched('make')}
                  onChange={(e) => updateField('make', e.target.value)}
                  placeholder="e.g., Dräger"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label htmlFor="new-asset-model" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Model *
                </label>
                <input
                  id="new-asset-model"
                  type="text"
                  required
                  value={form.model}
                  onBlur={() => markTouched('model')}
                  onChange={(e) => updateField('model', e.target.value)}
                  placeholder="e.g., Oxylog 3000 Plus"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label htmlFor="new-asset-sn" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Serial Number *
                </label>
                <input
                  id="new-asset-sn"
                  type="text"
                  required
                  value={form.serialNumber}
                  onBlur={() => markTouched('serialNumber')}
                  onChange={(e) => updateField('serialNumber', e.target.value)}
                  placeholder="e.g., SN-OXY-9012"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                {touched.serialNumber && form.serialNumber.trim().length < 3 && (
                  <p className="mt-1 text-xs text-rose-600">Serial number must be at least 3 characters.</p>
                )}
              </div>

              <div>
                <label htmlFor="new-asset-umdns" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  UMDNS Code
                </label>
                <input
                  id="new-asset-umdns"
                  type="text"
                  value={form.umdnsCode}
                  onChange={(e) => updateField('umdnsCode', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="new-asset-dept" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Department
                </label>
                <select
                  id="new-asset-dept"
                  value={form.departmentId}
                  onChange={(e) => updateField('departmentId', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="new-asset-crit" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Criticality Class
                </label>
                <select
                  id="new-asset-crit"
                  value={form.criticality}
                  onChange={(e) => updateField('criticality', e.target.value as AssetCriticality)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="LIFE_SUPPORT">Life Support</option>
                  <option value="DIAGNOSTIC">Diagnostic</option>
                  <option value="THERAPEUTIC">Therapeutic</option>
                </select>
              </div>

              <div>
                <label htmlFor="new-asset-loc" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Current Location / Bed
                </label>
                <input
                  id="new-asset-loc"
                  type="text"
                  value={form.currentLocation}
                  onChange={(e) => updateField('currentLocation', e.target.value)}
                  placeholder="e.g., ICU Trauma Bay 2"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label htmlFor="new-asset-fw" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Firmware Version
                </label>
                <input
                  id="new-asset-fw"
                  type="text"
                  value={form.firmwareVersion}
                  onChange={(e) => updateField('firmwareVersion', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="new-asset-pdate" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Purchase Date
                </label>
                <input
                  id="new-asset-pdate"
                  type="date"
                  value={form.purchaseDate}
                  onChange={(e) => updateField('purchaseDate', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="new-asset-warranty" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Warranty Expiry
                </label>
                <input
                  id="new-asset-warranty"
                  type="date"
                  value={form.warrantyExpiry}
                  onChange={(e) => updateField('warrantyExpiry', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="new-asset-life" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Expected Lifespan (Years)
                </label>
                <input
                  id="new-asset-life"
                  type="number"
                  min={1}
                  max={25}
                  value={form.expectedLifespanYears}
                  onChange={(e) => updateField('expectedLifespanYears', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="new-asset-cost" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Purchase Cost (INR)
                </label>
                <input
                  id="new-asset-cost"
                  type="number"
                  min={0}
                  value={form.purchaseCost}
                  onChange={(e) => updateField('purchaseCost', e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between border-t border-slate-100 pt-5 dark:border-slate-800">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3) : s))}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 disabled:opacity-40 dark:border-slate-700 dark:text-slate-200"
            >
              Previous
            </button>

            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => ((s + 1) as 1 | 2 | 3))}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                Next Step
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-[#1D9E75] px-5 py-2 text-xs font-semibold text-white hover:bg-[#178562] disabled:opacity-60"
              >
                {saving ? 'Commissioning...' : 'Complete Onboarding'}
              </button>
            )}
          </div>
        </form>
      </div>
    </div>
  );
};
