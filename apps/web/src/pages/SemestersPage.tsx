import React, { useEffect, useState } from 'react';
import { GraduationCap, Plus, SlidersHorizontal, Trash2 } from 'lucide-react';
import { PERMISSIONS } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import {
  GlassCard,
  Modal,
  PageHeader,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/ui/GlassUI';

export function SemestersPage() {
  const { hasPermission } = useAuth();
  const [batches, setBatches] = useState<any[]>([]);
  const [semesterDefinitions, setSemesterDefinitions] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [addTarget, setAddTarget] = useState<any | null>(null);
  const [addSemesterId, setAddSemesterId] = useState('');
  const [addAcademicYear, setAddAcademicYear] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [savingSlot, setSavingSlot] = useState(false);
  const [minActivities, setMinActivities] = useState(2);
  const [requireIcrc, setRequireIcrc] = useState(true);
  const [policyName, setPolicyName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api.get<{ batches: any[]; semesterDefinitions: any[] }>('/batches').then((d) => {
      setBatches(d.batches);
      setSemesterDefinitions(d.semesterDefinitions);
    });
  };

  useEffect(() => {
    load();
  }, []);

  const openConfig = (batch: any, bs: any) => {
    setEditing({ batch, bs });
    setPolicyName(`${batch.name} — ${bs.semester_label} Policy`);
    setMinActivities(bs.min_approved_activities ?? 2);
    setRequireIcrc(bs.require_icrc_certificate ?? true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError(null);
    setMessage(null);
    try {
      const res = await api.post<{ recalculatedCount: number }>('/eligibility/requirements', {
        name: policyName,
        batchSemesterId: editing.bs.id,
        minApprovedActivities: Number(minActivities),
        requireIcrcCertificate: requireIcrc,
      });
      setMessage(`Updated semester credit policy and recalculated ${res.recalculatedCount} enrollment(s).`);
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update semester rules.');
    }
  };

  const canConfigure = hasPermission(PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES);
  const canManageBatches = hasPermission(PERMISSIONS.BATCHES_MANAGE);

  const availableDefinitions = (batch: any) => {
    const existingIds = new Set((batch.semesters ?? []).map((semester: any) => semester.semester_id));
    return semesterDefinitions.filter((semester) => !existingIds.has(semester.id));
  };
  const batchesWithAvailableSlots = batches.filter((batch) => availableDefinitions(batch).length > 0);

  const openAdd = (batch: any) => {
    const available = availableDefinitions(batch);
    const first = available[0];
    setAddTarget(batch);
    setAddSemesterId(first?.id ?? '');
    const academicStart = first ? Number(batch.start_year) + Math.floor((first.semester_number - 1) / 2) : Number(batch.start_year);
    setAddAcademicYear(`${academicStart}-${academicStart + 1}`);
    setError(null);
  };

  const handleAddSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addTarget || !addSemesterId) return;
    setSavingSlot(true);
    setError(null);
    setMessage(null);
    try {
      await api.post(`/batches/${addTarget.id}/semesters`, { semesterId: addSemesterId, academicYear: addAcademicYear });
      setMessage(`Added a semester slot to ${addTarget.name}.`);
      setAddTarget(null);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add semester slot.');
    } finally {
      setSavingSlot(false);
    }
  };

  const handleDeleteSlot = async () => {
    if (!deleteTarget) return;
    setSavingSlot(true);
    setError(null);
    setMessage(null);
    try {
      await api.delete(`/batches/${deleteTarget.batch.id}/semesters/${deleteTarget.semester.id}`);
      setMessage(`Deleted ${deleteTarget.semester.semester_label} from ${deleteTarget.batch.name}.`);
      setDeleteTarget(null);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete semester slot.');
    } finally {
      setSavingSlot(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Semester Management"
        subtitle="Batch-relative semester matrix showing concurrent active semesters and credit policies across cohorts"
        actions={canManageBatches && batches.length > 0 ? (
          <button type="button" disabled={batchesWithAvailableSlots.length === 0} onClick={() => openAdd(batchesWithAvailableSlots[0] ?? batches[0])} className={`${btnPrimaryCls} disabled:opacity-40`}>
            <Plus className="h-4 w-4" /> Add Semester Slot
          </button>
        ) : undefined}
      />

      {message && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 text-xs text-emerald-200">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <GlassCard className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Batch</th>
                <th className="px-4 py-3">Semester</th>
                <th className="px-4 py-3">Academic Year</th>
                <th className="px-4 py-3">State</th>
                <th className="px-4 py-3">Min Approved Activities</th>
                <th className="px-4 py-3">ICRC Certificate</th>
                {(canConfigure || canManageBatches) && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {batches.flatMap((b) =>
                (b.semesters ?? []).map((bs: any) => (
                  <tr key={bs.id} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-medium text-white">
                      <span className="font-mono text-amber-300 mr-1.5">{b.batch_code}</span>
                      {b.name}
                    </td>
                    <td className="px-4 py-3 flex items-center gap-2 text-zinc-200">
                      <GraduationCap className="w-3.5 h-3.5 text-[#FB7185]" />
                      {bs.semester_label}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-400">{bs.academic_year}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={bs.is_current ? 'ACTIVE' : bs.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-white">{bs.min_approved_activities ?? 2}</td>
                    <td className="px-4 py-3">
                      {bs.require_icrc_certificate === false ? 'Optional' : 'Required'}
                    </td>
                    {(canConfigure || canManageBatches) && (
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-2 whitespace-nowrap">
                          {canConfigure && (
                            <button
                              type="button"
                              onClick={() => openConfig(b, bs)}
                              className={`${btnSecondaryCls} py-1 px-2.5 text-xs`}
                            >
                              <SlidersHorizontal className="w-3 h-3" /> Configure
                            </button>
                          )}
                          {canManageBatches && (
                            <>
                              {bs.status === 'UPCOMING' && !bs.is_current && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget({ batch: b, semester: bs })}
                                  className={`${btnSecondaryCls} py-1 px-2.5 text-xs text-rose-300`}
                                  title="Delete this upcoming semester slot if it has no retained records"
                                >
                                  <Trash2 className="h-3 w-3" /> Delete
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <Modal open={Boolean(editing)} onClose={() => setEditing(null)} title="Configure Batch-Semester Credit Rules">
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs text-zinc-300 mb-1">Policy Title</label>
            <input required value={policyName} onChange={(e) => setPolicyName(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label className="block text-xs text-zinc-300 mb-1">Minimum Approved YRC Activities</label>
            <input type="number" min={0} max={20} required value={minActivities} onChange={(e) => setMinActivities(Number(e.target.value))} className={inputCls} />
          </div>
          <label className="flex items-center gap-2.5 text-xs text-zinc-200 cursor-pointer">
            <input type="checkbox" checked={requireIcrc} onChange={(e) => setRequireIcrc(e.target.checked)} className="accent-[#C8102E]" />
            Require Verified ICRC Certificate for this semester
          </label>
          <button type="submit" className={`${btnPrimaryCls} w-full`}>
            Save Policy & Recalculate Eligibility
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(addTarget)} onClose={() => !savingSlot && setAddTarget(null)} title="Add Semester Slot">
        {addTarget && (
          <form onSubmit={handleAddSlot} className="space-y-4">
            <p className="text-xs text-zinc-400">Add an unused semester definition to {addTarget.name}. New slots start as upcoming.</p>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Batch</label>
              <select
                value={addTarget.id}
                onChange={(e) => {
                  const selectedBatch = batches.find((batch) => batch.id === e.target.value);
                  if (selectedBatch) openAdd(selectedBatch);
                }}
                className={inputCls}
              >
                {batches.map((batch) => (
                  <option key={batch.id} value={batch.id} className="bg-zinc-900">{batch.name}</option>
                ))}
              </select>
            </div>
            {availableDefinitions(addTarget).length === 0 ? (
              <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">This batch already has every available semester.</p>
            ) : (
              <>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Semester</label>
                  <select required value={addSemesterId} onChange={(e) => {
                    const selected = availableDefinitions(addTarget).find((definition) => definition.id === e.target.value);
                    setAddSemesterId(e.target.value);
                    if (selected) {
                      const year = Number(addTarget.start_year) + Math.floor((selected.semester_number - 1) / 2);
                      setAddAcademicYear(`${year}-${year + 1}`);
                    }
                  }} className={inputCls}>
                    {availableDefinitions(addTarget).map((definition) => (
                      <option key={definition.id} value={definition.id} className="bg-zinc-900">{definition.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs text-zinc-300">Academic Year</label>
                  <input required value={addAcademicYear} onChange={(e) => setAddAcademicYear(e.target.value)} className={inputCls} placeholder="2026-2027" />
                </div>
                <button type="submit" disabled={savingSlot} className={`${btnPrimaryCls} w-full`}><Plus className="h-4 w-4" /> Add Semester</button>
              </>
            )}
          </form>
        )}
      </Modal>

      <Modal open={Boolean(deleteTarget)} onClose={() => !savingSlot && setDeleteTarget(null)} title="Delete Upcoming Semester Slot">
        {deleteTarget && (
          <div className="space-y-4">
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-100">
              Delete {deleteTarget.semester.semester_label} ({deleteTarget.semester.academic_year}) from {deleteTarget.batch.name}? This only works when the upcoming slot has no retained records. Existing records are protected.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={savingSlot} onClick={() => setDeleteTarget(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="button" disabled={savingSlot} onClick={() => void handleDeleteSlot()} className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-50">
                <Trash2 className="h-4 w-4" /> {savingSlot ? 'Deleting…' : 'Delete Semester Slot'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
