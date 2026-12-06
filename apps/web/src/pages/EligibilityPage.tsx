import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Award, CheckCircle2, Download, FileSpreadsheet, FileUp, FilterX, Search, XCircle } from 'lucide-react';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api, apiRequest } from '../lib/api';
import {
  GlassCard,
  Modal,
  PageHeader,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
  StatTile,
} from '../components/ui/GlassUI';

type ReportOptions = {
  batches: Array<{ id: string; batch_code: string; name: string }>;
  semesters: Array<{ id: string; label: string; semester_number: number }>;
  departments: Array<{ id: string; name: string; code: string }>;
  slots: Array<{ batch_semester_id: string; batch_id: string; semester_id: string; academic_year: string; is_current: boolean; semester_status: string; batch_code: string; semester_label: string; semester_number: number }>;
};
type SemesterReport = {
  rows: Array<Record<string, any>>;
  summary: { total: number; eligible: number; notEligible: number; percentage: number };
};

export function EligibilityPage() {
  const [searchParams] = useSearchParams();
  const { user, hasPermission } = useAuth();
  const isVolunteer = user?.role === ROLES.VOLUNTEER;

  const [myStatus, setMyStatus] = useState<any | null>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [certificates, setCertificates] = useState<any[]>([]);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [certForm, setCertForm] = useState({
    title: 'ICRC Humanitarian Principles Certificate',
    certificateType: 'ICRC',
    issuer: 'International Committee of the Red Cross (ICRC)',
    certificateNumber: '',
  });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reportOptions, setReportOptions] = useState<ReportOptions | null>(null);
  const [semesterId, setSemesterId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<SemesterReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const canViewReport = !isVolunteer && hasPermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN);
  const canExportReport = user?.role === ROLES.SUPER_ADMIN ||
    hasPermission(PERMISSIONS.REPORTS_EXPORT_UNIVERSITY) ||
    hasPermission(PERMISSIONS.REPORTS_EXPORT_DEPARTMENT);
  const semesterSlots = useMemo(
    () => (reportOptions?.slots ?? []).filter((slot) => slot.semester_id === semesterId),
    [reportOptions, semesterId],
  );
  const requestedSemesterId = searchParams.get('semesterId') ?? '';
  const requestedBatchId = searchParams.get('batchId') ?? '';

  const load = () => {
    api.get<any[]>('/certificates').then(setCertificates);
    if (isVolunteer) {
      api.get('/eligibility/my-status').then(setMyStatus);
    } else if (hasPermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN)) {
      api.get<any[]>('/eligibility/records').then(setRecords);
    }
  };

  useEffect(() => {
    load();
  }, [isVolunteer]);

  useEffect(() => {
    if (!canViewReport) return;
    let active = true;
    api.get<ReportOptions>('/eligibility/semester-report/options')
      .then((options) => {
        if (!active) return;
        setReportOptions(options);
      })
      .catch((err) => active && setReportError(err instanceof ApiError ? err.message : 'Could not load semester report filters.'));
    return () => { active = false; };
  }, [canViewReport]);

  useEffect(() => {
    if (!reportOptions) return;
    const semesterIsAvailable = reportOptions.semesters.some((semester) => semester.id === requestedSemesterId);
    const nextSemesterId = semesterIsAvailable
      ? requestedSemesterId
      : reportOptions.semesters[0]?.id ?? '';
    const batchHasSemesterSlot = requestedBatchId && reportOptions.slots.some(
      (slot) => slot.batch_id === requestedBatchId && slot.semester_id === nextSemesterId,
    );
    setSemesterId(nextSemesterId);
    setBatchId(batchHasSemesterSlot ? requestedBatchId : '');
  }, [reportOptions, requestedSemesterId, requestedBatchId]);

  useEffect(() => {
    if (!canViewReport || !semesterId) {
      setReport(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ semesterId });
      if (batchId) params.set('batchId', batchId);
      if (departmentId) params.set('departmentId', departmentId);
      if (search.trim()) params.set('search', search.trim());
      setReportLoading(true);
      setReportError(null);
      api.get<SemesterReport>(`/eligibility/semester-report?${params.toString()}`)
        .then((data) => active && setReport(data))
        .catch((err) => active && setReportError(err instanceof ApiError ? err.message : 'Could not load semester eligibility.'))
        .finally(() => active && setReportLoading(false));
    }, 250);
    return () => { active = false; window.clearTimeout(timer); };
  }, [canViewReport, semesterId, batchId, departmentId, search]);

  const resetReportFilters = () => {
    setBatchId('');
    setDepartmentId('');
    setSearch('');
  };

  const exportSemesterExcel = async () => {
    if (!report || !canExportReport) return;
    const XLSX = await import('xlsx');
    const selectedSemester = reportOptions?.semesters.find((semester) => semester.id === semesterId);
    const selectedBatch = reportOptions?.batches.find((batch) => batch.id === batchId);
    const selectedDepartment = reportOptions?.departments.find((department) => department.id === departmentId);
    const generated = new Date().toLocaleString();
    const columns = ['Sl. No.', 'Volunteer Name', 'Registration Number', 'Department', 'Academic Batch', 'Semester', 'Credit Eligibility', 'Status', 'Approved Activities', 'ICRC Verified', 'Outstanding Criteria'];
    const rows = report.rows.map((row) => [row.serial_number, row.volunteer_name, row.registration_number, row.department, row.academic_batch, row.semester, row.eligibility === 'ELIGIBLE' ? 'Eligible' : 'Not Eligible', row.status, `${row.activities_completed}/${row.activities_required}`, row.certificate_completed ? 'Yes' : 'No', (row.missing_items ?? []).join('; ')]);
    const worksheet = XLSX.utils.aoa_to_sheet([
      ['Kristu Jayanti University (KJU), Bengaluru — Youth Red Cross'],
      ['Semester-wise Credit Eligibility Report'],
      [`Semester: ${selectedSemester?.label ?? ''}`],
      [`Academic batch: ${selectedBatch?.batch_code ?? 'All batches'}`],
      [`Department: ${selectedDepartment?.name ?? 'All departments'}`],
      [`Report generated: ${generated}`],
      [],
      ['Summary', 'Count'],
      ['Total Volunteers', report.summary.total],
      ['Eligible for Credits', report.summary.eligible],
      ['Not Eligible', report.summary.notEligible],
      ['Eligibility Percentage', `${report.summary.percentage}%`],
      [],
      columns,
      ...rows,
    ]);
    worksheet['!cols'] = [{ wch: 9 }, { wch: 28 }, { wch: 22 }, { wch: 28 }, { wch: 18 }, { wch: 16 }, { wch: 22 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 60 }];
    worksheet['!autofilter'] = { ref: `A14:K${Math.max(14, 13 + rows.length)}` };
    worksheet['!freeze'] = { xSplit: 0, ySplit: 14 };
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Semester Eligibility');
    XLSX.writeFile(workbook, `yrc-semester-${selectedSemester?.semester_number ?? 'credit'}-eligibility.xlsx`);
  };

  const exportSemesterCsv = async () => {
    if (!canExportReport) return;
    const params = new URLSearchParams({ semesterId, format: 'csv' });
    if (batchId) params.set('batchId', batchId);
    if (departmentId) params.set('departmentId', departmentId);
    if (search.trim()) params.set('search', search.trim());
    const response = await apiRequest<Response>(`/eligibility/semester-report?${params.toString()}`, { raw: true });
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a');
    link.href = url;
    link.download = `yrc-semester-${reportOptions?.semesters.find((semester) => semester.id === semesterId)?.semester_number ?? 'credit'}-eligibility.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitCert = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const fd = new FormData();
    fd.append('title', certForm.title);
    fd.append('certificateType', certForm.certificateType);
    fd.append('issuer', certForm.issuer);
    if (certForm.certificateNumber) fd.append('certificateNumber', certForm.certificateNumber);
    const fileInput = e.currentTarget.elements.namedItem('certFile') as HTMLInputElement;
    if (fileInput?.files?.[0]) fd.append('file', fileInput.files[0]);

    try {
      await api.post('/certificates', fd);
      setSubmitOpen(false);
      setMessage('Certificate submitted for coordinator verification.');
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Submission failed.');
    }
  };

  const handleVerifyCert = async (id: string, decision: 'VERIFIED' | 'REJECTED') => {
    const rejectionReason =
      decision === 'REJECTED' ? window.prompt('Enter rejection reason:') ?? 'Invalid certificate' : undefined;
    await api.patch(`/certificates/${id}/verify`, { decision, rejectionReason });
    load();
  };

  // VOLUNTEER VIEW (Strictly displays ELIGIBLE / NOT ELIGIBLE without complicated rule breakdown)
  if (isVolunteer) {
    const status = myStatus?.currentSemester?.status ?? 'NOT_ELIGIBLE';
    const isElig = status === 'ELIGIBLE';
    return (
      <div className="space-y-6">
        <PageHeader
          title="Semester Credit Eligibility"
          subtitle="Official Youth Red Cross semester credit status & ICRC certificate submission"
          actions={
            <button type="button" onClick={() => setSubmitOpen(true)} className={btnPrimaryCls}>
              <FileUp className="w-4 h-4" /> Submit ICRC Certificate
            </button>
          }
        />

        {message && <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 text-xs text-emerald-200">{message}</div>}
        {error && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">{error}</div>}

        <GlassCard mirror className="flex flex-col sm:flex-row items-center justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-amber-300 font-semibold">
              {myStatus?.currentSemester?.batchCode} Batch • {myStatus?.currentSemester?.semesterLabel}
            </p>
            <h2 className="text-2xl font-display font-bold text-white mt-1">
              Current Credit Status
            </h2>
          </div>
          <div
            className={`px-6 py-3 rounded-2xl border text-lg font-bold tracking-wider ${
              isElig
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
            }`}
          >
            {isElig ? 'ELIGIBLE' : 'NOT ELIGIBLE'}
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-display font-bold text-white mb-3">Submitted Certificates</h3>
          <div className="space-y-2.5">
            {certificates.length === 0 ? (
              <p className="text-xs text-zinc-500">No ICRC or YRC certificates uploaded yet.</p>
            ) : (
              certificates.map((c) => (
                <div key={c.id} className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] text-xs">
                  <div>
                    <p className="font-medium text-white">{c.title}</p>
                    <p className="text-zinc-400">{c.certificate_type} • {c.semester_label}</p>
                    {c.rejection_reason && <p className="text-rose-300 mt-1">Reason: {c.rejection_reason}</p>}
                  </div>
                  <StatusBadge status={c.verification_status} />
                </div>
              ))
            )}
          </div>
        </GlassCard>

        <Modal open={submitOpen} onClose={() => setSubmitOpen(false)} title="Submit ICRC / YRC Certificate">
          <form onSubmit={handleSubmitCert} className="space-y-3">
            <input required value={certForm.title} onChange={(e) => setCertForm({ ...certForm, title: e.target.value })} placeholder="Certificate Title" className={inputCls} />
            <select value={certForm.certificateType} onChange={(e) => setCertForm({ ...certForm, certificateType: e.target.value })} className={inputCls}>
              <option value="ICRC" className="bg-zinc-900">ICRC Certificate</option>
              <option value="FIRST_AID" className="bg-zinc-900">First Aid Certificate</option>
              <option value="OTHER" className="bg-zinc-900">Other Approved Certificate</option>
            </select>
            <input value={certForm.certificateNumber} onChange={(e) => setCertForm({ ...certForm, certificateNumber: e.target.value })} placeholder="Certificate Reference / ID Number" className={`${inputCls} font-mono`} />
            <div>
              <label className="block text-xs text-zinc-400 mb-1">Upload PDF or Image (optional if verified by ID)</label>
              <input name="certFile" type="file" accept=".pdf,.png,.jpg,.jpeg" className={inputCls} />
            </div>
            <button type="submit" className={`${btnPrimaryCls} w-full`}>Submit for Verification</button>
          </form>
        </Modal>
      </div>
    );
  }

  // ADMIN / LEADER DETAILED BREAKDOWN VIEW
  const canVerify = hasPermission(PERMISSIONS.CERTIFICATES_VERIFY);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Semester-wise Credit Eligibility"
        subtitle="Review semester-specific volunteer eligibility and verify submitted certificates"
      />

      {canViewReport && (
        <section className="space-y-4" aria-labelledby="semester-report-heading">
          <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3">
            <div>
              <h2 id="semester-report-heading" className="text-lg font-display font-bold text-white">Semester-wise Credit Eligibility</h2>
              <p className="text-xs text-zinc-400 mt-1">Historical semesters use their saved eligibility snapshot.</p>
            </div>
            {canExportReport && (
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={exportSemesterExcel} disabled={!report || reportLoading} className={btnSecondaryCls}>
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> Download Excel
                </button>
                <button type="button" onClick={exportSemesterCsv} disabled={!report || reportLoading} className={btnSecondaryCls}>
                  <Download className="w-4 h-4" /> Download CSV
                </button>
              </div>
            )}
          </div>

          <GlassCard className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <label className="text-xs text-zinc-400">Semester
              <select value={semesterId} onChange={(event) => { setSemesterId(event.target.value); setBatchId(''); }} className={`${inputCls} mt-1`}>
                {(reportOptions?.semesters ?? []).map((semester) => <option key={semester.id} value={semester.id} className="bg-zinc-900">Semester {semester.semester_number} · {semester.label}</option>)}
              </select>
            </label>
            <label className="text-xs text-zinc-400">Academic batch
              <select value={batchId} onChange={(event) => setBatchId(event.target.value)} className={`${inputCls} mt-1`}>
                <option value="" className="bg-zinc-900">All batches</option>
                {(reportOptions?.batches ?? []).filter((batch) => semesterSlots.some((slot) => slot.batch_id === batch.id)).map((batch) => <option key={batch.id} value={batch.id} className="bg-zinc-900">{batch.batch_code} · {batch.name}</option>)}
              </select>
            </label>
            <label className="text-xs text-zinc-400">Department
              <select value={departmentId} onChange={(event) => setDepartmentId(event.target.value)} className={`${inputCls} mt-1`}>
                <option value="" className="bg-zinc-900">All departments</option>
                {(reportOptions?.departments ?? []).map((department) => <option key={department.id} value={department.id} className="bg-zinc-900">{department.name}</option>)}
              </select>
            </label>
            <label className="text-xs text-zinc-400">Search volunteer
              <span className="relative block mt-1">
                <Search className="w-4 h-4 absolute left-3 top-3 text-zinc-500" />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name or registration number" className={`${inputCls} pl-9`} />
              </span>
            </label>
            <div className="sm:col-span-2 xl:col-span-4 flex justify-end">
              <button type="button" onClick={resetReportFilters} className={btnSecondaryCls}><FilterX className="w-4 h-4" /> Reset filters</button>
            </div>
          </GlassCard>

          {reportError && <div role="alert" className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-sm text-rose-200">{reportError}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            <StatTile label="Total Volunteers" value={report?.summary.total ?? '—'} icon={<Award className="w-5 h-5" />} accent="zinc" />
            <StatTile label="Eligible for Credits" value={report?.summary.eligible ?? '—'} icon={<CheckCircle2 className="w-5 h-5" />} accent="emerald" />
            <StatTile label="Not Eligible" value={report?.summary.notEligible ?? '—'} icon={<XCircle className="w-5 h-5" />} accent="crimson" />
            <StatTile label="Eligibility Percentage" value={report ? `${report.summary.percentage}%` : '—'} icon={<Award className="w-5 h-5" />} accent="amber" />
          </div>

          <GlassCard className="overflow-hidden p-0">
            <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
              <h3 className="font-display font-bold text-white">Volunteer Eligibility Records</h3>
              {reportLoading && <span className="text-xs text-zinc-400" role="status">Loading records…</span>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[950px] text-left text-xs">
                <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10"><tr>
                  {['Sl. No.', 'Volunteer Name', 'Registration Number', 'Department', 'Academic Batch', 'Semester', 'Credit Eligibility', 'Status'].map((heading) => <th key={heading} className="px-4 py-3">{heading}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {!reportLoading && report?.rows.length === 0 ? <tr><td colSpan={8} className="px-4 py-10 text-center text-zinc-500">No volunteer eligibility records match these filters.</td></tr> : null}
                  {(report?.rows ?? []).map((row) => <tr key={`${row.batch_semester_id}-${row.volunteer_id}`} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 text-zinc-400">{row.serial_number}</td>
                    <td className="px-4 py-3 text-white font-medium">{row.volunteer_name}</td>
                    <td className="px-4 py-3 font-mono text-amber-300">{row.registration_number}</td>
                    <td className="px-4 py-3 text-zinc-300">{row.department}</td>
                    <td className="px-4 py-3 text-zinc-300">{row.academic_batch}</td>
                    <td className="px-4 py-3 text-zinc-300">{row.semester}</td>
                    <td className="px-4 py-3"><StatusBadge status={row.eligibility} />
                      <details className="mt-2 max-w-xs text-[11px] text-zinc-400"><summary className="cursor-pointer">Criteria: {row.activities_completed}/{row.activities_required} activities · ICRC {row.certificate_completed ? 'verified' : 'pending'}</summary>
                        {(row.criteria?.length ?? 0) > 0 && <ul className="mt-1 space-y-1">{row.criteria.map((criterion: { description: string; met: boolean; current: number; target: number }, index: number) => <li key={`${criterion.description}-${index}`} className={criterion.met ? 'text-emerald-200' : 'text-amber-200'}>{criterion.description}: {criterion.current}/{criterion.target} · {criterion.met ? 'Met' : 'Not met'}</li>)}</ul>}
                        {(row.missing_items?.length ?? 0) > 0 ? <ul className="mt-1 list-disc pl-4 text-rose-200">{row.missing_items.map((item: string, index: number) => <li key={index}>{item}</li>)}</ul> : <p className="mt-1 text-emerald-200">All configured criteria met.</p>}
                        {row.is_snapshot && <p className="mt-1 text-amber-200">Saved semester result · {row.calculated_at ? new Date(row.calculated_at).toLocaleDateString() : ''}</p>}
                      </details>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={row.status} /></td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </section>
      )}

      {/* Certificate Verification Queue */}
      <GlassCard>
        <h3 className="font-display font-bold text-white mb-3 flex items-center gap-2">
          <Award className="w-4 h-4 text-amber-400" />
          Certificate Verification Queue
        </h3>
        <div className="space-y-2.5">
          {certificates.length === 0 ? (
            <p className="text-xs text-zinc-500">No certificates submitted yet.</p>
          ) : (
            certificates.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-white/[0.04] border border-white/[0.06] text-xs">
                <div>
                  <p className="font-semibold text-white">
                    {c.volunteer_name} <span className="font-mono text-amber-300">({c.registration_number})</span>
                  </p>
                  <p className="text-zinc-400">
                    {c.title} • {c.certificate_type} • {c.department_name} • {c.semester_label}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={c.verification_status} />
                  {canVerify && c.verification_status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleVerifyCert(c.id, 'VERIFIED')}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Verify
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyCert(c.id, 'REJECTED')}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 inline-flex items-center gap-1"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </GlassCard>

      {/* Detailed Eligibility Breakdown Table */}
      <GlassCard className="overflow-hidden p-0">
        <div className="px-5 py-4 border-b border-white/10">
          <h3 className="font-display font-bold text-white">Volunteer Credit Breakdown</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Reg. No</th>
                <th className="px-4 py-3">Volunteer</th>
                <th className="px-4 py-3">Department</th>
                <th className="px-4 py-3">Batch / Sem</th>
                <th className="px-4 py-3">Activities</th>
                <th className="px-4 py-3">ICRC</th>
                <th className="px-4 py-3">Eligibility</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {records.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                    No eligibility records calculated yet.
                  </td>
                </tr>
              ) : (
                records.map((r) => (
                  <tr key={r.id} className="hover:bg-white/[0.03]">
                    <td className="px-4 py-3 font-mono text-amber-300">{r.registration_number}</td>
                    <td className="px-4 py-3 text-white font-medium">{r.full_name}</td>
                    <td className="px-4 py-3 text-zinc-300">{r.department_name}</td>
                    <td className="px-4 py-3 font-mono text-zinc-400">{r.batch_code} • {r.semester_label}</td>
                    <td className="px-4 py-3 font-mono text-white">
                      {r.activities_completed} / {r.activities_required}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.certificate_completed ? 'VERIFIED' : 'PENDING'} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={r.status} />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>
    </div>
  );
}
