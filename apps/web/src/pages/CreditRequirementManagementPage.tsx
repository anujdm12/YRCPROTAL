import { useEffect, useState } from 'react';
import { Check, Clock3, Save, Send } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { GlassCard, PageHeader, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls } from '../components/ui/GlassUI';

type Config = { minApprovedActivities: number };
type Slot = {
  batch_semester_id: string; batch_code: string; batch_name: string; semester_label: string;
  semester_number: number; academic_year: string; is_current: boolean; semester_status: string;
  legacy_minimum: number | null; legacy_is_active: boolean;
  published_version_id: string | null; published_version_number: number | null;
  effective_minimum: number;
  effective_minimum_source: 'PUBLISHED' | 'ACTIVE_LEGACY' | 'INSTITUTIONAL_DEFAULT';
  published_configuration: Config | null; draft_version_id: string | null;
  draft_version_number: number | null; draft_configuration: Config | null;
};

export function CreditRequirementManagementPage() {
  const [slots, setSlots] = useState<Slot[]>([]);
  const [slotId, setSlotId] = useState('');
  const [minimum, setMinimum] = useState(0);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const slot = slots.find((item) => item.batch_semester_id === slotId) ?? null;

  const load = async (preferredSlotId?: string) => {
    setLoading(true);
    try {
      const data = await api.get<Slot[]>('/eligibility/requirements');
      setSlots(data);
      const nextId = preferredSlotId && data.some((item) => item.batch_semester_id === preferredSlotId)
        ? preferredSlotId : slotId && data.some((item) => item.batch_semester_id === slotId)
          ? slotId : data[0]?.batch_semester_id ?? '';
      setSlotId(nextId);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not load semester requirements.');
    } finally { setLoading(false); }
  };

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!slot) return;
    setMinimum(slot.draft_configuration?.minApprovedActivities ?? slot.effective_minimum);
    setDraftId(slot.draft_version_id);
    setError(''); setMessage('');
  }, [slotId, slots]);

  const saveDraft = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!slot) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const result = await api.post<{ versionId: string; versionNumber: number }>('/eligibility/requirements/drafts', {
        batchSemesterId: slot.batch_semester_id, minApprovedActivities: Number(minimum),
      });
      setDraftId(result.versionId);
      setMessage(`Draft version ${result.versionNumber} saved. The active requirements are unchanged until you publish.`);
      await load(slot.batch_semester_id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save the draft.');
    } finally { setSaving(false); }
  };

  const publish = async () => {
    if (!slot || !draftId) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const result = await api.post<{ versionNumber: number; recalculatedCount: number }>(`/eligibility/requirements/versions/${draftId}/publish`, {});
      setMessage(`Version ${result.versionNumber} published. Eligibility recalculated for ${result.recalculatedCount} students in this batch-semester.`);
      setDraftId(null);
      await load(slot.batch_semester_id);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not publish requirements.');
    } finally { setSaving(false); }
  };

  return <div className="space-y-6">
    <PageHeader title="Credit Requirement Management" subtitle="Configure and publish independent activity requirements for each batch and academic semester." />
    {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
    {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-3 text-sm text-emerald-200">{message}</div>}
    <GlassCard>
      <label className="block text-xs text-zinc-400">Batch and semester
        <select value={slotId} onChange={(event) => setSlotId(event.target.value)} className={`${inputCls} mt-1`} disabled={loading}>
          {slots.map((item) => <option key={item.batch_semester_id} value={item.batch_semester_id} className="bg-zinc-900">{item.batch_code} · Semester {item.semester_number} · {item.semester_label} · {item.academic_year}{item.is_current ? ' · Current' : ''}</option>)}
        </select>
      </label>
      {loading && <p role="status" className="mt-3 text-sm text-zinc-400">Loading semester configurations…</p>}
      {!loading && slots.length === 0 && <p className="mt-3 text-sm text-zinc-400">No semester slots are available in your department scope.</p>}
    </GlassCard>
    {slot && <>
      <GlassCard className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="text-xs uppercase tracking-wider text-zinc-400">Currently active requirements</p><h2 className="mt-1 text-lg font-semibold text-white">{slot.batch_code} · Semester {slot.semester_number}</h2>
          <p className="mt-1 text-sm text-zinc-300">Effective minimum: {slot.effective_minimum} verified activity participations. Eligibility also follows the configured category and compulsory-event checks.</p>
          {slot.legacy_is_active && slot.published_configuration && slot.published_configuration.minApprovedActivities !== slot.legacy_minimum && <p role="status" className="mt-2 text-xs text-amber-200">The published version specifies {slot.published_configuration.minApprovedActivities}, while the active legacy requirement is {slot.legacy_minimum}. Existing eligibility continues to use the active legacy value until an administrator explicitly publishes a synchronized version.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {slot.published_version_id && <StatusBadge status={`PUBLISHED v${slot.published_version_number}`} />}
          {slot.legacy_is_active && <StatusBadge status="ACTIVE LEGACY" />}
          {!slot.published_version_id && !slot.legacy_is_active && <StatusBadge status="INSTITUTIONAL DEFAULT" />}
          {slot.draft_version_id && <StatusBadge status={`DRAFT v${slot.draft_version_number}`} />}
        </div>
      </GlassCard>
      <form onSubmit={saveDraft} className="space-y-5">
        <GlassCard className="space-y-4">
          <h2 className="font-display text-lg font-bold text-white">Edit semester requirements</h2>
          <label className="block max-w-xs text-xs text-zinc-300">Minimum required participations
            <input type="number" min={0} max={20} maxLength={2} value={minimum} onChange={(event) => setMinimum(Number(event.target.value))} className={`${inputCls} mt-1`} />
          </label>
          <p className="text-sm text-zinc-400">Eligibility uses verified activity participations and retains the existing configured category and compulsory-event checks.</p>
          {slot.draft_version_id && <div className="flex items-center gap-2 text-xs text-amber-200"><Clock3 className="h-4 w-4" /> Draft version {slot.draft_version_number} saved and awaiting publication.</div>}
          <div className="flex flex-wrap gap-2"><button type="submit" disabled={saving || !slotId} className={btnSecondaryCls}><Save className="h-4 w-4" /> {saving ? 'Saving…' : 'Save draft'}</button><button type="button" disabled={saving || !draftId} onClick={() => void publish()} className={btnPrimaryCls}><Send className="h-4 w-4" /> {saving ? 'Publishing…' : 'Publish requirements'}</button></div>
        </GlassCard>
      </form>
      <GlassCard><h3 className="mb-2 flex items-center gap-2 font-semibold text-white"><Check className="h-4 w-4 text-emerald-300" />Semester separation</h3><p className="text-sm text-zinc-400">This configuration belongs to {slot.batch_code}, Semester {slot.semester_number}, {slot.academic_year}. Publishing it recalculates only students enrolled in this batch-semester; other semester configurations remain unchanged.</p></GlassCard>
    </>}
  </div>;
}
