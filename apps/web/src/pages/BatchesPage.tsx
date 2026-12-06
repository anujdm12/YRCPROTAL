import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, BookOpen, Layers, Pencil, Plus, SlidersHorizontal, Users } from 'lucide-react';
import { PERMISSIONS } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import { GlassCard, Modal, PageHeader, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls } from '../components/ui/GlassUI';

type Batch = any;
const semesterNums = [1, 2, 3, 4, 5, 6];

export function BatchesPage() {
  const { hasPermission, user } = useAuth();
  const navigate = useNavigate();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Batch | null>(null);
  const [semesterTarget, setSemesterTarget] = useState<{ batch: Batch; value: number; mode: 'advance' | 'set' } | null>(null);
  const [ruleTarget, setRuleTarget] = useState<{ batch: Batch; semester: any } | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<{ batch: Batch; semester: any } | null>(null);
  const [scheduleForm, setScheduleForm] = useState({ academicYear: '', startDate: '', endDate: '' });
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ batchCode: String(new Date().getFullYear()), name: `${new Date().getFullYear()} Admission Batch`, startYear: new Date().getFullYear(), endYear: new Date().getFullYear() + 2, totalSemesters: 6, initialSemesterNumber: 1 });
  const canManage = hasPermission(PERMISSIONS.BATCHES_MANAGE);
  const canConfigureRules = hasPermission(PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES);
  const canViewStudents = hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_ALL) || hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_DEPT);
  const canViewEligibilityBreakdown = hasPermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN);

  const load = async () => {
    try { const data = await api.get<{ batches: Batch[] }>('/batches'); setBatches(data.batches); setError(''); return data.batches; }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Unable to load academic batches.'); }
  };
  useEffect(() => { void load(); }, []);

  const refreshAfterSemesterError = async (batchId: string, message: string, mode: 'advance' | 'set') => {
    try {
      const data = await api.get<{ batches: Batch[] }>('/batches');
      setBatches(data.batches);
      const refreshed = data.batches.find((item: Batch) => item.id === batchId);
      if (refreshed) {
        const refreshedSemester = Number(refreshed.currentSemester?.semester_number);
        if (mode === 'advance' && refreshedSemester >= 6) {
          setSemesterTarget(null);
          setError(`${refreshed.name} has reached its final semester (Semester 6). No further advance is available.`);
        } else {
          setSemesterTarget((target) => target ? { ...target, batch: refreshed } : target);
          setError(message);
        }
      } else {
        setSemesterTarget(null);
        setError(`${message} The batch is no longer available, so the dialog was closed.`);
      }
    } catch (e) {
      const refreshError = e instanceof ApiError ? e.message : 'Unable to reload academic batches.';
      setError(`${message} ${refreshError}`);
    }
  };

  const createBatch = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true); setError('');
    try { await api.post('/batches', { ...form, startYear: Number(form.startYear), endYear: Number(form.endYear), totalSemesters: 6, initialSemesterNumber: Number(form.initialSemesterNumber) }); setCreateOpen(false); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Unable to create batch.'); }
    finally { setSaving(false); }
  };

  const saveEdit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!editTarget) return;
    const data = new FormData(event.currentTarget); setSaving(true); setError('');
    try { await api.patch(`/batches/${editTarget.id}`, { name: data.get('name'), startYear: Number(data.get('startYear')), endYear: Number(data.get('endYear')), status: data.get('status') }); setEditTarget(null); await load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Unable to update batch.'); }
    finally { setSaving(false); }
  };

  const changeSemester = async () => {
    if (!semesterTarget) return;
    const { batch, value, mode } = semesterTarget;
    const current = batch.currentSemester ? Number(batch.currentSemester.semester_number) : null;
    const nextSemester = mode === 'advance'
      ? batch.semesters?.find((semester: any) => Number(semester.semester_number) === (current ?? 0) + 1)
      : undefined;
    if (mode === 'advance' && (current === null || !nextSemester)) {
      await refreshAfterSemesterError(batch.id, 'The next semester slot is unavailable. Review the refreshed batch and retry.', mode);
      return;
    }
    const message = mode === 'advance'
      ? `Advance ${batch.name} from Semester ${current} to Semester ${current! + 1}? All students in this batch will follow the new semester. Existing semester records will be preserved.`
      : `Set ${batch.name} from ${current === null ? 'an unset semester' : `Semester ${current}`} to Semester ${value}? This changes the batch's current semester for all students. Existing activity and eligibility history will be preserved.`;
    if (!window.confirm(message)) return;
    setSaving(true); setError('');
    try {
      await api.post(
        `/batches/${batch.id}/${mode === 'advance' ? 'advance-semester' : 'set-semester'}`,
        mode === 'advance' ? { targetSemesterId: nextSemester.semester_id } : { semesterNumber: value },
      );
      setSemesterTarget(null);
      await load();
    } catch (e) {
      const message = e instanceof ApiError ? e.message : 'Unable to update the current semester.';
      if (e instanceof ApiError && [404, 409].includes(e.status)) {
        await refreshAfterSemesterError(batch.id, message, mode);
      } else setError(message);
    }
    finally { setSaving(false); }
  };

  const saveSchedule = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!scheduleTarget) return;
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError('');
    try {
      const updatedSlot = await api.patch<Batch>(`/batches/${scheduleTarget.batch.id}/semesters/${scheduleTarget.semester.id}`, {
        academicYear: data.get('academicYear'),
        startDate: data.get('startDate') || null,
        endDate: data.get('endDate') || null,
      });
      setBatches((current) => current.map((batch) => {
        if (batch.id !== scheduleTarget.batch.id) return batch;
        const mergeSlot = (slot: Batch) => slot.id === updatedSlot.id
          ? {
            ...slot,
            ...updatedSlot,
            start_date_calendar: updatedSlot.start_date,
            end_date_calendar: updatedSlot.end_date,
          }
          : slot;
        const semesters = batch.semesters.map(mergeSlot);
        const currentSemester = batch.currentSemester ? mergeSlot(batch.currentSemester) : batch.currentSemester;
        return {
          ...batch,
          semesters,
          currentSemester,
        };
      }));
      setScheduleTarget(null);
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Unable to update semester schedule.');
    } finally {
      setSaving(false);
    }
  };

  const saveRules = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!ruleTarget) return;
    const submittedTarget = ruleTarget;
    const data = new FormData(event.currentTarget); setSaving(true); setError('');
    try {
      await api.post('/eligibility/requirements', {
        name: `${submittedTarget.batch.name} — Semester ${submittedTarget.semester.semester_number} Policy`,
        batchSemesterId: submittedTarget.semester.id,
        minApprovedActivities: Number(data.get('minActivities')),
        requireIcrcCertificate: data.get('requireIcrc') === 'on',
      });
      setRuleTarget((target) => target && target.batch.id === submittedTarget.batch.id && target.semester.id === submittedTarget.semester.id ? null : target);
      await load();
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Unable to update semester eligibility rules.'); }
    finally { setSaving(false); }
  };

  return <div className="space-y-6">
    <PageHeader title="Academic Management" subtitle="Manage admission batches and their six-semester progression. Each batch advances independently." actions={canManage ? <button type="button" onClick={() => { setError(''); setCreateOpen(true); }} className={btnPrimaryCls}><Plus className="h-4 w-4"/> Create Batch</button> : undefined}/>
    {error && !createOpen && !editTarget && !semesterTarget && !ruleTarget && !scheduleTarget && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
    {batches.length === 0 && !error && <GlassCard className="p-8 text-center text-sm text-zinc-400">No batches are available in your authorized department scope.</GlassCard>}
    <div className="grid gap-4">
      {batches.map((batch) => {
        const current = batch.currentSemester ? Number(batch.currentSemester.semester_number) : null;
        const students = Number(batch.total_students ?? batch.total_volunteers ?? 0);
        const active = !['ARCHIVED', 'GRADUATED'].includes(batch.status);
        const currentLabel = current === null ? 'Not set' : `Semester ${current}`;
        return <GlassCard key={batch.id} className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3"><span className="rounded-xl border border-[#C8102E]/30 bg-[#C8102E]/15 p-2.5 text-[#FB7185]"><Layers className="h-5 w-5"/></span><div><div className="flex flex-wrap items-center gap-2"><h2 className="font-display text-lg font-bold text-white">{batch.name}</h2><StatusBadge status={batch.status}/></div><p className="mt-1 text-xs text-zinc-400">Admission year {batch.start_year} · {students} students</p><p className="mt-1 text-sm font-medium text-rose-200">Current: {currentLabel}</p></div></div>
            <div className="flex flex-wrap gap-2">
              {canViewStudents && <button className={btnSecondaryCls} onClick={() => navigate(`/volunteers?batchId=${encodeURIComponent(batch.id)}`)}><Users className="h-4 w-4"/> View Students</button>}
              {canManage && <>
                {current !== null && current < 6 && <button className={btnPrimaryCls} disabled={saving || !active} onClick={() => { setError(''); setSemesterTarget({ batch, value: current + 1, mode: 'advance' }); }}><ArrowRight className="h-4 w-4"/> Advance Semester</button>}
                <button className={btnSecondaryCls} disabled={saving || !active} onClick={() => { setError(''); setSemesterTarget({ batch, value: current ?? 1, mode: 'set' }); }}><BookOpen className="h-4 w-4"/> Set Semester</button>
                <button className={btnSecondaryCls} onClick={() => { setError(''); setEditTarget(batch); }}><Pencil className="h-4 w-4"/> Edit Batch</button>
              </>}
              {canConfigureRules && <button className={btnSecondaryCls} onClick={() => { setError(''); setRuleTarget({ batch, semester: batch.currentSemester }); }} disabled={!batch.currentSemester}><SlidersHorizontal className="h-4 w-4"/> Eligibility Rules</button>}
            </div>
          </div>
          <div aria-label={`Semester progress, current semester ${current ?? 'unset'}`} className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            {semesterNums.map((number) => {
              const state = current === null ? 'upcoming' : number < current ? 'completed' : number === current ? 'current' : 'upcoming';
              const slot = batch.semesters?.find((semester: any) => Number(semester.semester_number) === number);
              const tileClass = `rounded-lg border px-2 py-2 text-center text-[11px] sm:text-xs transition-colors ${state === 'completed' ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200' : state === 'current' ? 'border-rose-500/50 bg-rose-500/15 font-semibold text-white' : 'border-white/10 bg-white/[0.03] text-zinc-500'}`;
              const tile = <><span className="block">Sem {number}</span><span className="mt-0.5 block capitalize opacity-75">{state}</span></>;
              return <div key={number} className="space-y-1">
                {canViewEligibilityBreakdown && slot
                  ? <a href={`/eligibility?batchId=${encodeURIComponent(batch.id)}&semesterId=${encodeURIComponent(slot.semester_id)}`} title={`Semester ${number} eligibility`} className={tileClass}>{tile}</a>
                  : <div title={`Semester ${number} progress`} className={tileClass}>{tile}</div>}
                {canManage && slot && <button type="button" className="w-full text-center text-[10px] text-zinc-400 hover:text-white" onClick={() => {
                  setScheduleForm({
                    academicYear: slot.academic_year ?? '',
                    startDate: slot.start_date?.slice(0, 10) ?? '',
                    endDate: slot.end_date?.slice(0, 10) ?? '',
                  });
                  setScheduleTarget({ batch, semester: slot });
                  setError('');
                }}>Edit schedule</button>}
              </div>;
            })}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-white/10 pt-3 text-xs text-zinc-400"><span>{students} total students</span><span>{batch.active_volunteers ?? 0} active students</span><span>{user?.role === 'SUPER_ADMIN' ? `Batch code ${batch.batch_code}` : ''}</span></div>
        </GlassCard>;
      })}
    </div>
    {(createOpen || editTarget) && (
      <Modal
        open
        onClose={() => { setCreateOpen(false); setEditTarget(null); }}
        title={createOpen ? 'Create Admission Batch' : 'Edit Batch'}
        maxWidth="max-w-xl"
      >
        <form
          onSubmit={createOpen ? createBatch : saveEdit}
          className="space-y-4"
          aria-label={createOpen ? 'Create admission batch' : 'Edit admission batch'}
        >
          {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
          {createOpen ? (
            <>
              <label className="block text-sm text-zinc-300">
                Admission year
                <input
                  required
                  className={inputCls}
                  value={form.startYear}
                  onChange={(event) => {
                    const year = Number(event.target.value);
                    setForm({ ...form, startYear: year, endYear: year + 2, batchCode: String(year), name: `${year} Admission Batch` });
                  }}
                />
              </label>
              <label className="block text-sm text-zinc-300">
                Batch name
                <input required className={inputCls} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
              </label>
              <label className="block text-sm text-zinc-300">
                Initial current semester
                <select className={inputCls} value={form.initialSemesterNumber} onChange={(event) => setForm({ ...form, initialSemesterNumber: Number(event.target.value) })}>
                  {semesterNums.map((number) => <option key={number} value={number}>Semester {number}</option>)}
                </select>
              </label>
              <p className="text-xs text-zinc-500">Every admission batch includes exactly six semesters. Students keep this batch as they progress.</p>
            </>
          ) : (
            <>
              <label className="block text-sm text-zinc-300">
                Batch name
                <input name="name" required defaultValue={editTarget?.name} className={inputCls} />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-sm text-zinc-300">Admission year<input name="startYear" type="number" required defaultValue={editTarget?.start_year} className={inputCls} /></label>
                <label className="text-sm text-zinc-300">End year<input name="endYear" type="number" required defaultValue={editTarget?.end_year} className={inputCls} /></label>
              </div>
              <p className="text-xs text-zinc-500">The batch code is a fixed identifier. Registration-year matching uses this admission year; a batch code that is exactly a year remains a legacy match.</p>
              <label className="block text-sm text-zinc-300">
                Batch status
                <select name="status" defaultValue={editTarget?.status} className={inputCls}>
                  <option value="UPCOMING">Upcoming</option>
                  <option value="ACTIVE">Active</option>
                  <option value="GRADUATED">Graduated</option>
                  <option value="ARCHIVED">Archived</option>
                </select>
              </label>
            </>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondaryCls} onClick={() => { setCreateOpen(false); setEditTarget(null); }}>Cancel</button>
            <button disabled={saving} className={btnPrimaryCls}>{saving ? 'Saving…' : createOpen ? 'Create Batch' : 'Save Changes'}</button>
          </div>
        </form>
      </Modal>
    )}
    {semesterTarget && (
      <Modal
        open
        onClose={() => { if (!saving) setSemesterTarget(null); }}
        title={semesterTarget.mode === 'advance' ? 'Confirm semester advance' : 'Set current semester'}
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
          {semesterTarget.mode === 'set' && (
            <label className="block text-sm text-zinc-300">
              New current semester
              <select className={inputCls} disabled={saving} value={semesterTarget.value} onChange={(event) => setSemesterTarget({ ...semesterTarget, value: Number(event.target.value) })}>
                {semesterNums.map((number) => (
                  <option key={number} value={number}>
                    Semester {number}{number < Number(semesterTarget.batch.currentSemester?.semester_number) ? ' (historical)' : ''}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="text-sm text-zinc-400">
            {semesterTarget.mode === 'advance'
              ? `This will move every student in ${semesterTarget.batch.name} forward by one semester. Semester 6 is the final semester.`
              : 'This changes the current semester for the whole batch. Existing semester eligibility and activity history will be retained.'}
          </p>
          <div className="flex justify-end gap-2">
            <button className={btnSecondaryCls} disabled={saving} onClick={() => setSemesterTarget(null)}>Cancel</button>
            <button
              className={btnPrimaryCls}
              disabled={saving || (semesterTarget.mode === 'set' && semesterTarget.batch.currentSemester && semesterTarget.value === Number(semesterTarget.batch.currentSemester.semester_number))}
              onClick={() => void changeSemester()}
            >{saving ? 'Updating…' : 'Confirm'}</button>
          </div>
        </div>
      </Modal>
    )}
    {scheduleTarget && (
      <Modal open onClose={() => setScheduleTarget(null)} title="Edit semester schedule" maxWidth="max-w-md">
        <form key={scheduleTarget.semester.id} onSubmit={saveSchedule} className="space-y-4">
          <p className="text-sm text-zinc-400">{scheduleTarget.batch.name} · Semester {scheduleTarget.semester.semester_number}</p>
          {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
          <label className="block text-sm text-zinc-300">Academic year<input name="academicYear" required defaultValue={scheduleForm.academicYear} className={inputCls} /></label>
          <label className="block text-sm text-zinc-300">Start date<input name="startDate" type="date" defaultValue={scheduleForm.startDate} className={inputCls} /></label>
          <label className="block text-sm text-zinc-300">End date<input name="endDate" type="date" defaultValue={scheduleForm.endDate} className={inputCls} /></label>
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondaryCls} onClick={() => setScheduleTarget(null)}>Cancel</button>
            <button className={btnPrimaryCls} disabled={saving}>{saving ? 'Saving…' : 'Save schedule'}</button>
          </div>
        </form>
      </Modal>
    )}
    {ruleTarget && (
      <Modal open onClose={() => { if (!saving) setRuleTarget(null); }} title="Semester Eligibility Rules" maxWidth="max-w-md">
        <form key={ruleTarget.semester.id} onSubmit={saveRules} className="space-y-4">
          {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
          <label className="block text-sm text-zinc-300">
            Semester
            <select className={inputCls} disabled={saving} value={ruleTarget.semester.id} onChange={(event) => {
              const semester = ruleTarget.batch.semesters.find((item: any) => item.id === event.target.value);
              if (semester) setRuleTarget({ ...ruleTarget, semester });
            }}>
              {ruleTarget.batch.semesters.map((semester: any) => (
                <option key={semester.id} value={semester.id}>Semester {semester.semester_number}{semester.is_current ? ' · Current' : ''}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-zinc-300">Minimum approved activities<input name="minActivities" type="number" min="0" max="20" required defaultValue={ruleTarget.semester.min_approved_activities ?? 2} className={inputCls} /></label>
          <label className="flex items-center gap-2 text-sm text-zinc-300"><input name="requireIcrc" type="checkbox" defaultChecked={ruleTarget.semester.require_icrc_certificate !== false} /> Require verified ICRC certificate</label>
          <p className="text-xs text-zinc-500">Saving recalculates current eligibility using the existing semester rule set. Past eligibility snapshots remain unchanged.</p>
          <div className="flex justify-end gap-2">
            <button type="button" className={btnSecondaryCls} disabled={saving} onClick={() => setRuleTarget(null)}>Cancel</button>
            <button className={btnPrimaryCls} disabled={saving}>{saving ? 'Saving…' : 'Save Rules'}</button>
          </div>
        </form>
      </Modal>
    )}
  </div>;
}
