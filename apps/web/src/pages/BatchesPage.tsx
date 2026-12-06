import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Pencil, Plus, Users } from 'lucide-react';
import { PERMISSIONS } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import { GlassCard, Modal, PageHeader, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls } from '../components/ui/GlassUI';

type Batch = {
  id: string; batch_code: string; name: string; start_year: number; end_year: number;
  status: string; total_students: number; currentSemester: { semester_number: number } | null;
};
const semesters = [1, 2, 3, 4, 5, 6];

export function BatchesPage() {
  const { hasPermission, user } = useAuth();
  const navigate = useNavigate();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Batch | null>(null);
  const [creating, setCreating] = useState(false);
  const [saving, setSaving] = useState(false);
  const canManage = user?.role === 'SUPER_ADMIN' || hasPermission(PERMISSIONS.BATCHES_MANAGE);
  const canViewStudents = hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_ALL) || hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_DEPT);

  const load = async (): Promise<Batch[] | null> => {
    try {
      const result = await api.get<{ batches: Batch[] }>('/batches');
      setBatches(result.batches);
      setError('');
      return result.batches;
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Unable to load batches.'); }
    return null;
  };
  useEffect(() => { void load(); }, []);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true); setError('');
    try {
      if (creating) {
        const year = Number(data.get('startYear'));
        if (batches.some((batch) => batch.batch_code === String(year))) {
          setError(`A ${year} admission batch already exists. Edit that batch to change its semester.`);
          return;
        }
        await api.post('/batches', {
          batchCode: String(year), name: String(data.get('name')), startYear: year,
          endYear: year + 2, totalSemesters: 6, initialSemesterNumber: Number(data.get('semester')),
        });
      } else if (editing) {
        const semester = Number(data.get('semester'));
        const status = data.get('active') === 'on' ? 'ACTIVE' : editing.status === 'GRADUATED' ? 'GRADUATED' : 'ARCHIVED';
        const updateBatch = () => api.patch(`/batches/${editing.id}`, { name: data.get('name'), status });
        if (status === 'ACTIVE') await updateBatch();
        if (semester !== Number(editing.currentSemester?.semester_number)) {
          await api.post(`/batches/${editing.id}/set-semester`, { semesterNumber: semester });
        }
        if (status !== 'ACTIVE') await updateBatch();
      }
      setEditing(null); setCreating(false); await load();
    } catch (e) {
      const saveError = e instanceof ApiError ? e.message : 'Unable to save batch.';
      const persistedBatches = await load();
      if (editing) {
        setEditing(persistedBatches?.find((batch) => batch.id === editing.id) ?? null);
      }
      setError(persistedBatches ? saveError : `${saveError} Unable to reload persisted batch state.`);
    }
    finally { setSaving(false); }
  };

  return <div className="space-y-6">
    <PageHeader title="Batch Management" subtitle="Manage admission batches, student counts, and current semesters. Semester changes apply to every student in the batch." actions={canManage ? <button type="button" onClick={() => { setCreating(true); setError(''); }} className={btnPrimaryCls}><Plus className="h-4 w-4"/> Add Batch</button> : undefined}/>
    {error && !editing && !creating && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
    <GlassCard className="overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-white/10 bg-white/[.03] text-xs uppercase tracking-wider text-zinc-400">
            <tr><th className="px-5 py-4">Batch name</th><th className="px-5 py-4">Students</th><th className="px-5 py-4">Current semester</th><th className="px-5 py-4">Status</th><th className="px-5 py-4 text-right">Actions</th></tr>
          </thead>
          <tbody className="divide-y divide-white/[.07]">
            {batches.map((batch) => <tr key={batch.id} className="text-zinc-200 hover:bg-white/[.025]">
              <td className="px-5 py-4"><div className="font-semibold text-white">{batch.name}</div><div className="mt-1 text-xs text-zinc-500">Admission year {batch.start_year}</div></td>
              <td className="px-5 py-4">{Number(batch.total_students ?? 0).toLocaleString()}</td>
              <td className="px-5 py-4"><span className="rounded-lg border border-[#C8102E]/30 bg-[#C8102E]/10 px-2.5 py-1 text-xs font-medium text-rose-200">Semester {batch.currentSemester?.semester_number ?? '—'}</span></td>
              <td className="px-5 py-4"><StatusBadge status={batch.status === 'ARCHIVED' || batch.status === 'GRADUATED' ? 'INACTIVE' : 'ACTIVE'}/></td>
              <td className="px-5 py-4"><div className="flex justify-end gap-2">
                {canViewStudents && <button type="button" className={btnSecondaryCls} onClick={() => navigate(`/volunteers?batchId=${encodeURIComponent(batch.id)}`)}><Users className="h-4 w-4"/><span className="hidden sm:inline">Students</span></button>}
                {canManage && <button type="button" className={btnSecondaryCls} onClick={() => { setEditing(batch); setError(''); }}><Pencil className="h-4 w-4"/><span>Edit</span></button>}
              </div></td>
            </tr>)}
            {batches.length === 0 && <tr><td colSpan={5} className="px-5 py-12 text-center text-sm text-zinc-400">{error || 'No batches are available in your department.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </GlassCard>
    {(creating || editing) && <Modal open onClose={() => { if (!saving) { setCreating(false); setEditing(null); } }} title={creating ? 'Add admission batch' : 'Edit batch'} maxWidth="max-w-lg">
      <form key={editing?.id ?? 'create'} onSubmit={save} className="space-y-4">
        {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
        <label className="block text-sm text-zinc-300">Batch name<input name="name" required minLength={2} defaultValue={editing?.name ?? `${new Date().getFullYear()} Batch`} className={inputCls}/></label>
        {creating && <label className="block text-sm text-zinc-300">Admission year<input name="startYear" type="number" min="2000" max="2100" required defaultValue={new Date().getFullYear()} className={inputCls}/></label>}
        <label className="block text-sm text-zinc-300">Current semester<select name="semester" className={inputCls} defaultValue={editing?.currentSemester?.semester_number ?? 2}>{semesters.map((n) => <option key={n} value={n}>Semester {n}</option>)}</select></label>
        {!creating && <label className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[.03] p-3 text-sm text-zinc-300">Active batch<input name="active" type="checkbox" defaultChecked={!['ARCHIVED', 'GRADUATED'].includes(editing?.status ?? '')} className="h-4 w-4 accent-[#C8102E]"/></label>}
        <p className="text-xs text-zinc-500">Each batch has six semesters. Saving a semester change updates every student in this batch and keeps recorded history intact.</p>
        <div className="flex justify-end gap-2"><button type="button" disabled={saving} className={btnSecondaryCls} onClick={() => { if (!saving) { setCreating(false); setEditing(null); } }}>Cancel</button><button disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving…' : creating ? 'Add Batch' : 'Save Changes'}</button></div>
      </form>
    </Modal>}
  </div>;
}
