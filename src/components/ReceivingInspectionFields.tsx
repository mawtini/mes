import type { RawMaterialLot, ReceivingInspectionInput } from '../types';

/**
 * Fields from the RECEIVING INSPECTION RECORD sheet (ML-PD-FRM-15).
 * Labels follow the sheet's column names.
 */

/** Today's date on this PC (not UTC), as YYYY-MM-DD. */
export function localTodayIso(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

export function emptyReceivingInspection(): ReceivingInspectionInput {
  return {
    receivedDate: localTodayIso(),
    batchNumber: '',
    manufacturer: '',
    halalCert: false,
    halalCertBody: '',
    truckCleanliness: true,
    exteriorPackaging: true,
    physicalAppearance: true,
    coa: false,
    allergenStatus: '',
    checkedBy: '',
    approvedBy: '',
    lorryPlateNo: '',
    remark: '',
  };
}

export function receivingInspectionFromLot(lot: RawMaterialLot): ReceivingInspectionInput {
  const createdDay =
    lot.createdAt !== undefined ? new Date(lot.createdAt).toISOString().slice(0, 10) : '';
  return {
    receivedDate: lot.receivedDate || createdDay || localTodayIso(),
    batchNumber: lot.batchNumber ?? '',
    manufacturer: lot.manufacturer ?? '',
    halalCert: lot.halalCert ?? false,
    halalCertBody: lot.halalCertBody ?? '',
    truckCleanliness: lot.truckCleanliness ?? true,
    exteriorPackaging: lot.exteriorPackaging ?? true,
    physicalAppearance: lot.physicalAppearance ?? true,
    coa: lot.coa ?? false,
    allergenStatus: lot.allergenStatus ?? '',
    checkedBy: lot.checkedBy ?? '',
    approvedBy: lot.approvedBy ?? '',
    lorryPlateNo: lot.lorryPlateNo ?? '',
    remark: lot.remark ?? '',
  };
}

/** Names of checklist items marked X on a lot (only lots received with the checklist). */
export function failedInspectionItems(lot: RawMaterialLot): string[] {
  const items: Array<[string, boolean | null | undefined]> = [
    ['Truck Cleanliness', lot.truckCleanliness],
    ['Exterior packaging', lot.exteriorPackaging],
    ['Physical Appearance', lot.physicalAppearance],
    ['COA', lot.coa],
  ];
  return items.filter(([, v]) => v === false).map(([name]) => name);
}

export function hasInspectionRecord(lot: RawMaterialLot): boolean {
  return lot.truckCleanliness !== null && lot.truckCleanliness !== undefined;
}

const labelCls = 'block text-xs font-medium text-slate-700 mb-1';
const inputCls = 'w-full border border-slate-200 rounded px-2.5 py-1.5 text-sm';

export function TickToggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div>
      <div className={labelCls}>{label}</div>
      <div className="inline-flex rounded border border-slate-200 overflow-hidden" role="group" aria-label={label}>
        <button
          type="button"
          aria-pressed={value}
          onClick={() => onChange(true)}
          className={`px-3 py-1 text-sm font-semibold ${
            value ? 'bg-emerald-600 text-white' : 'bg-white text-slate-400 hover:bg-slate-50'
          }`}
          title="√ (OK)"
        >
          √
        </button>
        <button
          type="button"
          aria-pressed={!value}
          onClick={() => onChange(false)}
          className={`px-3 py-1 text-sm font-semibold border-l border-slate-200 ${
            !value ? 'bg-red-600 text-white' : 'bg-white text-slate-400 hover:bg-slate-50'
          }`}
          title="X (Not OK)"
        >
          X
        </button>
      </div>
    </div>
  );
}

type Patch = (patch: Partial<ReceivingInspectionInput>) => void;

/** Halal Cert., Halal Cert Certified Body. */
export function HalalFields({ value, onChange }: { value: ReceivingInspectionInput; onChange: Patch }) {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-3 items-end">
      <TickToggle
        label="Halal Cert."
        value={value.halalCert}
        onChange={(halalCert) => onChange({ halalCert })}
      />
      <div>
        <label className={labelCls}>Halal Cert Certified Body</label>
        <input
          type="text"
          disabled={!value.halalCert}
          value={value.halalCert ? value.halalCertBody : ''}
          onChange={(e) => onChange({ halalCertBody: e.target.value })}
          placeholder={value.halalCert ? 'e.g. JAKIM' : 'Only when Halal Cert. is √'}
          className={`${inputCls} disabled:bg-slate-50 disabled:text-slate-400`}
        />
      </div>
    </div>
  );
}

/** Inspection Checklist (√ OR X): Truck Cleanliness … Allergen Status. */
export function InspectionChecklistFields({
  value,
  onChange,
}: {
  value: ReceivingInspectionInput;
  onChange: Patch;
}) {
  return (
    <fieldset className="border border-slate-200 rounded-md p-3">
      <legend className="px-1 text-xs font-semibold text-slate-800">
        Inspection Checklist (√ OR X)
      </legend>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <TickToggle
          label="Truck Cleanliness"
          value={value.truckCleanliness}
          onChange={(truckCleanliness) => onChange({ truckCleanliness })}
        />
        <TickToggle
          label="Exterior packaging"
          value={value.exteriorPackaging}
          onChange={(exteriorPackaging) => onChange({ exteriorPackaging })}
        />
        <TickToggle
          label="Physical Appearance"
          value={value.physicalAppearance}
          onChange={(physicalAppearance) => onChange({ physicalAppearance })}
        />
        <TickToggle label="COA" value={value.coa} onChange={(coa) => onChange({ coa })} />
        <div className="col-span-2 sm:col-span-2">
          <label className={labelCls}>Allergen Status (A-Allergen)</label>
          <select
            value={value.allergenStatus}
            onChange={(e) => onChange({ allergenStatus: e.target.value })}
            className={`${inputCls} bg-white`}
          >
            <option value="">— (no allergen)</option>
            <option value="A">A (Allergen)</option>
          </select>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">
        Truck cleanliness: √ clean, no odour · X dirty, off odour. Exterior packaging: √ good,
        not broken or dented · X bad. Physical appearance: √ good, powdered, not hardened · X
        bad, hardened.
      </p>
    </fieldset>
  );
}

/** Checked by, Approved by. */
export function SignOffFields({
  value,
  onChange,
  checkedByRequired = true,
}: {
  value: ReceivingInspectionInput;
  onChange: Patch;
  checkedByRequired?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-3">
      <div>
        <label className={labelCls}>Checked by</label>
        <input
          type="text"
          required={checkedByRequired}
          value={value.checkedBy}
          onChange={(e) => onChange({ checkedBy: e.target.value })}
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>Approved by</label>
        <input
          type="text"
          value={value.approvedBy}
          onChange={(e) => onChange({ approvedBy: e.target.value })}
          className={inputCls}
        />
      </div>
    </div>
  );
}
