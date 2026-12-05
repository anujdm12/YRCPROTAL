import React, { useEffect, useState } from 'react';
import { ArrowRightCircle, Layers, Pencil, Plus } from 'lucide-react';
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

export function BatchesPage() {
  const { hasPermission } = useAuth();
  const [batches, setBatches] = useState<any[]>([]);
  const [semDefs, setSemDefs] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [scheduleTarget, setScheduleTarget] = useState<{ batch: any; semester: any } | null>(null);
  const [scheduleForm, setScheduleForm] = useState({ academicYear: '', startDate: '', endDate: '' });
  const [progressTarget, setProgressTarget] = useState<{ batch: any; targetSemesterId: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    batchCode: '2028',
    name: '2028 Admission Batch',
    startYear: 2028,
    endYear: 2031,
    totalSemesters: 6,
    initialSemesterNumber: 1,
  });

  const load = () => {
    api.get<{ batches: any[]; semesterDefinitions: any[] }>('/batches').then((d) => {
      setBatches(d.batches);
      setSemDefs(d.semesterDefinitions);
    });
  };

  useEffect(() => {
    load();
  }, []);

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

  const openScheduleEditor = (batch: any, semester: any) => {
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
    setError(null);
    try {
      await api.patch(`/batches/${scheduleTarget.batch.id}/semesters/${scheduleTarget.semester.id}`, {
        academicYear: scheduleForm.academicYear,
        startDate: scheduleForm.startDate || null,
        endDate: scheduleForm.endDate || null,
      });
      setScheduleTarget(null);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update semester schedule.');
    }
  };

  const canManage = hasPermission(PERMISSIONS.BATCHES_MANAGE);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic Batch Management"
        subtitle="Independent admission cohorts with isolated semester timelines and automatic snapshot preservation"
        actions={
          canManage && (
            <button type="button" onClick={() => setCreateOpen(true)} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" /> Create Academic Batch
            </button>
          )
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
                          onClick={() => openScheduleEditor(b, bs)}
                          className="rounded-md p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
                          aria-label={`Edit ${bs.semester_label} schedule for ${b.name}`}
                          title="Edit semester schedule"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      )}
                      <StatusBadge status={bs.is_current ? 'ACTIVE' : bs.status} />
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
              <input type="number" min={1} max={8} value={form.totalSemesters} onChange={(e) => setForm({ ...form, totalSemesters: Number(e.target.value) })} className={inputCls} />
            </div>
            <div>
              <label className="block text-xs text-zinc-300 mb-1">Initial Active Semester</label>
              <select value={form.initialSemesterNumber} onChange={(e) => setForm({ ...form, initialSemesterNumber: Number(e.target.value) })} className={inputCls}>
                {semDefs.slice(0, form.totalSemesters).map((s) => (
                  <option key={s.id} value={s.semester_number} className="bg-zinc-900">{s.label}</option>
                ))}
              </select>
            </div>
          </div>
          <button type="submit" className={`${btnPrimaryCls} w-full`}>Create Batch & Semester Timeline</button>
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
    </div>
  );
}
