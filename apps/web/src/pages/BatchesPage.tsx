import React, { useEffect, useRef, useState } from 'react';
import { ArrowRightCircle, Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { PERMISSIONS } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import { DepartmentPicker } from '../components/ui/DepartmentPicker';
import {
  GlassCard,
  Modal,
  PageHeader,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/ui/GlassUI';

export function BatchesPage() {
  const { hasPermission, user } = useAuth();
  const [batches, setBatches] = useState<any[]>([]);
  const [semDefs, setSemDefs] = useState<any[]>([]);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string; code?: string }>>([]);
  const [departmentId, setDepartmentId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteBatchTarget, setDeleteBatchTarget] = useState<any | null>(null);
  const [deletingBatch, setDeletingBatch] = useState(false);
  const [scheduleTarget, setScheduleTarget] = useState<{ batch: any; semester: any } | null>(null);
  const [scheduleForm, setScheduleForm] = useState({ academicYear: '', startDate: '', endDate: '' });
  const scheduleEditorGeneration = useRef(0);
  const scheduleSavesInProgress = useRef(new Set<string>());
  const [savingScheduleIds, setSavingScheduleIds] = useState<Set<string>>(new Set());
  const [progressTarget, setProgressTarget] = useState<{ batch: any; targetSemesterId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    batchCode: '2028',
    name: '2028 Cohort',
    startYear: 2028,
    endYear: 2030,
    totalSemesters: 4,
    initialSemesterNumber: 1,
  });

  const load = (selectedDepartmentId = departmentId) => {
    const query = selectedDepartmentId ? `?departmentId=${encodeURIComponent(selectedDepartmentId)}` : '';
    return api.get<{ batches: any[]; semesterDefinitions: any[] }>(`/batches${query}`).then((d) => {
      setBatches(d.batches);
      setSemDefs(d.semesterDefinitions);
    }).catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Unable to load batch summaries.'));
  };

  useEffect(() => {
    api.get<Array<{ id: string; name: string; code?: string; isAssignedScope?: boolean }>>('/departments')
      .then((rows) => setDepartments(
        rows
          .filter((department) => user?.role === 'SUPER_ADMIN' || department.isAssignedScope)
          .map(({ id, name, code }) => ({ id, name, code })),
      ))
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : 'Unable to load departments.'));
  }, [user?.role]);

  useEffect(() => {
    load(departmentId);
  }, [departmentId]);

  const handleDepartmentChange = (nextDepartmentId: string) => {
    setDepartmentId(nextDepartmentId);
  };

  const initialSemesterOptions = semDefs.filter((semester) => semester.semester_number <= form.totalSemesters);
  const hasInitialSemesterDefinition = initialSemesterOptions.some(
    (semester) => semester.semester_number === form.initialSemesterNumber,
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/batches', {
        ...form,
        startYear: Number(form.startYear),
        endYear: Number(form.endYear),
        totalSemesters: Number(form.totalSemesters),
        initialSemesterNumber: Number(form.initialSemesterNumber),
      });
      setCreateOpen(false);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create batch.');
    }
  };

  const handleProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressTarget) return;
    setError(null);
    try {
      await api.post(`/batches/${progressTarget.batch.id}/advance-semester`, {
        targetSemesterId: progressTarget.targetSemesterId,
      });
      setProgressTarget(null);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to advance semester.');
    }
  };

  const handleSemesterStatusChange = async (batch: any, semester: any, status: string) => {
    setError(null);
    try {
      if (status === 'ACTIVE') {
        await api.post(`/batches/${batch.id}/advance-semester`, { targetSemesterId: semester.semester_id });
      } else {
        await api.patch(`/batches/${batch.id}/semesters/${semester.semester_id}/status`, { status });
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update semester status.');
    }
  };

  const openScheduleEditor = (batch: any, semester: any) => {
    if (scheduleSavesInProgress.current.has(semester.id)) return;
    scheduleEditorGeneration.current += 1;
    setScheduleTarget({ batch, semester });
    setScheduleForm({
      academicYear: semester.academic_year ?? '',
      startDate: semester.start_date?.slice(0, 10) ?? '',
      endDate: semester.end_date?.slice(0, 10) ?? '',
    });
  };

  const handleScheduleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleTarget) return;
    const semesterId = scheduleTarget.semester.id;
    if (scheduleSavesInProgress.current.has(semesterId)) return;
    scheduleSavesInProgress.current.add(semesterId);
    setSavingScheduleIds(new Set(scheduleSavesInProgress.current));
    const editorGeneration = scheduleEditorGeneration.current;
    setError(null);
    try {
      const updatedSlot = await api.patch<{
        id: string;
        academic_year: string;
        start_date: string | null;
        end_date: string | null;
      }>(`/batches/${scheduleTarget.batch.id}/semesters/${semesterId}`, {
        academicYear: scheduleForm.academicYear,
        startDate: scheduleForm.startDate || null,
        endDate: scheduleForm.endDate || null,
      });
      setBatches((current) => current.map((batch) => batch.id === scheduleTarget.batch.id
        ? {
          ...batch,
          semesters: batch.semesters.map((semester: any) => semester.id === updatedSlot.id
            ? {
              ...semester,
              academic_year: updatedSlot.academic_year,
              start_date: updatedSlot.start_date,
              end_date: updatedSlot.end_date,
            }
            : semester),
        }
        : batch));
      if (scheduleEditorGeneration.current === editorGeneration) {
        setScheduleTarget(null);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update semester schedule.');
    } finally {
      scheduleSavesInProgress.current.delete(semesterId);
      setSavingScheduleIds(new Set(scheduleSavesInProgress.current));
    }
  };

  const handleDeleteBatch = async () => {
    if (!deleteBatchTarget) return;
    setError(null);
    setDeletingBatch(true);
    try {
      await api.delete(`/batches/${deleteBatchTarget.id}`);
      setDeleteBatchTarget(null);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to delete this batch.');
    } finally {
      setDeletingBatch(false);
    }
  };

  const canManage = hasPermission(PERMISSIONS.BATCHES_MANAGE);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic Batch Management"
        subtitle="Independent admission cohorts with isolated semester timelines and automatic snapshot preservation"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {departments.length > 1 && (
              <select
                value={departmentId}
                onChange={(event) => handleDepartmentChange(event.target.value)}
                className={`${inputCls} min-w-56`}
                aria-label="Filter batch summaries by department"
              >
                <option value="">
                  {departments.some((department) => department.code === 'CA')
                    && departments.some((department) => department.code === 'CSTD')
                    ? 'Both shared departments together'
                    : 'All authorized departments'}
                </option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id} className="bg-zinc-900">
                    {department.name}
                  </option>
                ))}
              </select>
            )}
            {canManage && (
              <button type="button" onClick={() => setCreateOpen(true)} className={btnPrimaryCls}>
                <Plus className="w-4 h-4" /> Create Academic Batch
              </button>
            )}
          </div>
        }
      />

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="space-y-5">
        {batches.map((b) => (
          <GlassCard key={b.id} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-[#C8102E]/15 text-[#FB7185] border border-[#C8102E]/30">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display font-bold text-lg text-white">{b.name}</h2>
                    <StatusBadge status={b.status} />
                  </div>
                  <p className="text-xs text-zinc-400">
                    Code: <span className="font-mono text-amber-300">{b.batch_code}</span> • {b.start_year}–{b.end_year} •{' '}
                    {b.active_volunteers} active volunteers
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
              {canManage && b.semesters?.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextSem =
                      b.semesters.find((s: any) => s.status === 'UPCOMING') ?? b.semesters[0];
                    setProgressTarget({ batch: b, targetSemesterId: nextSem.semester_id });
                  }}
                  className={btnSecondaryCls}
                >
                  <ArrowRightCircle className="w-4 h-4 text-amber-400" />
                  Progress Batch Semester
                </button>
              )}
              {canManage && (
                <button type="button" onClick={() => setDeleteBatchTarget(b)} className={`${btnSecondaryCls} border-rose-500/30 text-rose-300 hover:bg-rose-500/10`}>
                  <Trash2 className="h-4 w-4" /> Delete Batch
                </button>
              )}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {(b.semesters ?? []).map((bs: any) => (
                <div
                  key={bs.id}
                  className={`rounded-xl p-3 border text-xs transition-all ${
                    bs.is_current
                      ? 'bg-[#C8102E]/15 border-[#C8102E]/50 shadow-[0_0_20px_-10px_rgba(200,16,46,0.8)]'
                      : 'bg-white/[0.03] border-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-bold text-white">{bs.semester_label}</span>
                    <div className="flex items-center gap-1">
                      {canManage && (
                        <button
                          type="button"
                          disabled={savingScheduleIds.has(bs.id)}
                          onClick={() => openScheduleEditor(b, bs)}
                          className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                          aria-label={`Edit ${bs.semester_label} schedule for ${b.name}`}
                          title="Edit semester schedule"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      {canManage ? (
                        <select
                          value={bs.is_current ? 'ACTIVE' : bs.status}
                          onChange={(event) => void handleSemesterStatusChange(b, bs, event.target.value)}
                          className="rounded-md border border-white/10 bg-zinc-900 px-1.5 py-1 text-[10px] text-zinc-200"
                          aria-label={`Set ${bs.semester_label} status for ${b.name}`}
                        >
                          <option value="UPCOMING">Upcoming</option>
                          <option value="ACTIVE">Active</option>
                          <option value="COMPLETED">Completed</option>
                        </select>
                      ) : <StatusBadge status={bs.is_current ? 'ACTIVE' : bs.status} />}
                    </div>
                  </div>
                  <p className="text-zinc-400 font-mono text-[11px] mt-1">{bs.academic_year}</p>
                  {(bs.start_date || bs.end_date) && (
                    <p className="text-zinc-500 text-[10px] mt-1">
                      {bs.start_date?.slice(0, 10) ?? 'Start TBD'} – {bs.end_date?.slice(0, 10) ?? 'End TBD'}
                    </p>
                  )}
                  <p className="text-zinc-500 text-[11px] mt-1">
                    Min Acts: {bs.min_approved_activities ?? 2} • ICRC: {bs.require_icrc_certificate === false ? 'Opt' : 'Req'}
                  </p>
                </div>
              ))}
            </div>
          </GlassCard>
        ))}
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create New Academic Batch">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-zinc-300 mb-1">Batch Code *</label>
              <input required value={form.batchCode} onChange={(e) => setForm({ ...form, batchCode: e.target.value })} className={`${inputCls} font-mono`} />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1">Batch Display Name *</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1">Start Year *</label>
              <input type="number" required value={form.startYear} onChange={(e) => setForm({ ...form, startYear: Number(e.target.value) })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1">End Year *</label>
              <input type="number" required value={form.endYear} onChange={(e) => setForm({ ...form, endYear: Number(e.target.value) })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1">Total Semesters</label>
              <input type="number" min={1} max={4} value={form.totalSemesters} onChange={(e) => {
                const totalSemesters = Math.min(4, Math.max(1, Number(e.target.value) || 1));
                setForm({ ...form, totalSemesters, initialSemesterNumber: Math.min(form.initialSemesterNumber, totalSemesters) });
              }} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1">Initial Active Semester</label>
              <select
                required
                value={hasInitialSemesterDefinition ? form.initialSemesterNumber : ''}
                onChange={(e) => setForm({ ...form, initialSemesterNumber: Number(e.target.value) })}
                className={inputCls}
                disabled={!initialSemesterOptions.length}
              >
                {!hasInitialSemesterDefinition && (
                  <option value="">
                    {initialSemesterOptions.length ? 'Select initial semester' : 'No semester definitions available'}
                  </option>
                )}
                {initialSemesterOptions.map((semester) => (
                  <option key={semester.id} value={semester.semester_number} className="bg-zinc-900">
                    {semester.label ?? `Semester ${semester.semester_number}`}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" className={`${btnPrimaryCls} w-full`} disabled={!hasInitialSemesterDefinition}>
            Create Batch & Semester Timeline
          </button>
        </form>
      </Modal>

      <Modal open={Boolean(progressTarget)} onClose={() => setProgressTarget(null)} title="Advance Batch Semester">
        {progressTarget && (
          <form onSubmit={handleProgress} className="space-y-4">
            <p className="text-xs text-zinc-300">
              Advancing <strong>{progressTarget.batch.name}</strong> will automatically snapshot current semester eligibility records, close active enrollments, and enroll active volunteers into the selected semester.
            </p>
            <select
              value={progressTarget.targetSemesterId}
              onChange={(e) => setProgressTarget({ ...progressTarget, targetSemesterId: e.target.value })}
              className={inputCls}
            >
              {progressTarget.batch.semesters.map((s: any) => (
                <option key={s.semester_id} value={s.semester_id} className="bg-zinc-900">
                  {s.semester_label} ({s.academic_year}) — {s.status}
                </option>
              ))}
            </select>
            <button type="submit" className={`${btnPrimaryCls} w-full`}>
              Confirm Semester Progression & Snapshot
            </button>
          </form>
        )}
      </Modal>

      <Modal
        open={Boolean(scheduleTarget)}
        onClose={() => setScheduleTarget(null)}
        title={`Edit ${scheduleTarget?.semester.semester_label ?? 'Semester'} Schedule`}
      >
        {scheduleTarget && (
          <form onSubmit={handleScheduleSave} className="space-y-4">
            <p className="text-xs text-zinc-400">{scheduleTarget.batch.name} · Schedule fields only; semester progression status is managed with Progress Batch Semester.</p>
            <div>
              <label className="mb-1 block text-xs text-zinc-300">Academic Year</label>
              <input required value={scheduleForm.academicYear} onChange={(e) => setScheduleForm({ ...scheduleForm, academicYear: e.target.value })} className={inputCls} placeholder="2026-2027" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-300">Start Date</label>
                <input type="date" value={scheduleForm.startDate} onChange={(e) => setScheduleForm({ ...scheduleForm, startDate: e.target.value })} className={inputCls} />
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-300">End Date</label>
                <input type="date" value={scheduleForm.endDate} onChange={(e) => setScheduleForm({ ...scheduleForm, endDate: e.target.value })} className={inputCls} />
              </div>
            </div>
            <button type="submit" className={`${btnPrimaryCls} w-full`}>Save Semester Schedule</button>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(deleteBatchTarget)} onClose={() => !deletingBatch && setDeleteBatchTarget(null)} title="Permanently Delete Batch">
        {deleteBatchTarget && (
          <div className="space-y-4">
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-100">
              Delete {deleteBatchTarget.name} ({deleteBatchTarget.batch_code}) and its semester schedule? This works for active batches only when no volunteers, events, enrollments, attendance, or other retained records depend on them. Linked records will never be deleted.
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={deletingBatch} onClick={() => setDeleteBatchTarget(null)} className={btnSecondaryCls}>Cancel</button>
              <button type="button" disabled={deletingBatch} onClick={() => void handleDeleteBatch()} className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-600 disabled:opacity-50">
                <Trash2 className="h-4 w-4" /> {deletingBatch ? 'Deleting…' : 'Permanently Delete Batch'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
