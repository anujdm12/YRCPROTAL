import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Award, CheckCircle2, Download, FileSpreadsheet, FilterX, Search, XCircle } from 'lucide-react';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api, apiRequest } from '../lib/api';
import { GlassCard, PageHeader, StatusBadge, btnSecondaryCls, inputCls, StatTile } from '../components/ui/GlassUI';

type ReportOptions = {
  batches: Array<{ id: string; batch_code: string; name: string }>;
  semesters: Array<{ id: string; label: string; semester_number: number }>;
  departments: Array<{ id: string; name: string; code: string }>;
  slots: Array<{ batch_semester_id: string; batch_id: string; semester_id: string; academic_year: string; is_current: boolean; semester_status: string; batch_code: string; semester_label: string; semester_number: number }>;
};
type SemesterReport = { rows: Array<Record<string, any>>; summary: { total: number; eligible: number; notEligible: number; percentage: number } };

export function EligibilityPage() {
  const [searchParams] = useSearchParams();
  const { user, hasPermission } = useAuth();
  const isVolunteer = user?.role === ROLES.VOLUNTEER;
  const canViewReport = !isVolunteer && hasPermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN);
  const canExportReport = user?.role === ROLES.SUPER_ADMIN || hasPermission(PERMISSIONS.REPORTS_EXPORT_UNIVERSITY) || hasPermission(PERMISSIONS.REPORTS_EXPORT_DEPARTMENT);
  const [myStatus, setMyStatus] = useState<any | null>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [reportOptions, setReportOptions] = useState<ReportOptions | null>(null);
  const [semesterId, setSemesterId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [search, setSearch] = useState('');
  const [report, setReport] = useState<SemesterReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [error, setError] = useState('');
  const semesterSlots = useMemo(() => (reportOptions?.slots ?? []).filter((slot) => slot.semester_id === semesterId), [reportOptions, semesterId]);

  useEffect(() => {
    if (isVolunteer) api.get('/eligibility/my-status').then(setMyStatus).catch((e) => setError(e instanceof ApiError ? e.message : 'Could not load your eligibility.'));
    else if (hasPermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN)) api.get<any[]>('/eligibility/records').then(setRecords).catch((e) => setError(e instanceof ApiError ? e.message : 'Could not load eligibility records.'));
  }, [isVolunteer, hasPermission]);

  useEffect(() => {
    if (!canViewReport) return;
    api.get<ReportOptions>('/eligibility/semester-report/options')
      .then((options) => {
        setReportOptions(options);
        const requested = searchParams.get('semesterId') ?? '';
        setSemesterId(options.semesters.some((semester) => semester.id === requested) ? requested : options.semesters[0]?.id ?? '');
        const requestedBatch = searchParams.get('batchId') ?? '';
        if (requestedBatch && options.slots.some((slot) => slot.batch_id === requestedBatch && slot.semester_id === requested)) setBatchId(requestedBatch);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : 'Could not load report filters.'));
  }, [canViewReport]);

  useEffect(() => {
    if (!canViewReport || !semesterId) return;
    let active = true;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ semesterId });
      if (batchId) params.set('batchId', batchId);
      if (departmentId) params.set('departmentId', departmentId);
      if (search.trim()) params.set('search', search.trim());
      setReportLoading(true);
      api.get<SemesterReport>(`/eligibility/semester-report?${params.toString()}`)
        .then((data) => active && setReport(data))
        .catch((e) => active && setError(e instanceof ApiError ? e.message : 'Could not load semester report.'))
        .finally(() => active && setReportLoading(false));
    }, 200);
    return () => { active = false; window.clearTimeout(timer); };
  }, [canViewReport, semesterId, batchId, departmentId, search]);

  const reportParams = () => {
    const params = new URLSearchParams({ semesterId });
    if (batchId) params.set('batchId', batchId);
    if (departmentId) params.set('departmentId', departmentId);
    if (search.trim()) params.set('search', search.trim());
    return params;
  };

  const exportCsv = async () => {
    const params = reportParams(); params.set('format', 'csv');
    const response = await apiRequest<Response>(`/eligibility/semester-report?${params.toString()}`, { raw: true });
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = `yrc-semester-eligibility.csv`; link.click(); URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    if (!report) return;
    const XLSX = await import('xlsx');
    const semester = reportOptions?.semesters.find((item) => item.id === semesterId);
    const columns = ['No.', 'Volunteer', 'Registration Number', 'Department', 'Batch', 'Semester', 'Eligibility', 'Account', 'Activities Completed', 'Minimum Activities', 'Outstanding Criteria'];
    const rows = report.rows.map((row) => [row.serial_number, row.volunteer_name, row.registration_number, row.department, row.academic_batch, row.semester, row.eligibility, row.status, row.activities_completed, row.activities_required, (row.missing_items ?? []).join('; ')]);
    const sheet = XLSX.utils.aoa_to_sheet([['Semester-wise Credit Eligibility'], [`Semester: ${semester?.label ?? ''}`], [`Generated: ${new Date().toLocaleString()}`], [], columns, ...rows]);
    sheet['!cols'] = [{ wch: 8 }, { wch: 28 }, { wch: 22 }, { wch: 24 }, { wch: 15 }, { wch: 16 }, { wch: 18 }, { wch: 12 }, { wch: 20 }, { wch: 18 }, { wch: 55 }];
    const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, 'Eligibility');
    XLSX.writeFile(book, `yrc-semester-${semester?.semester_number ?? 'credit'}-eligibility.xlsx`);
  };

  if (isVolunteer) {
    const status = myStatus?.currentSemester?.status ?? 'NOT_ELIGIBLE';
    return <div className="space-y-6">
      <PageHeader title="Semester Credit Eligibility" subtitle="Your current semester credit status." />
      {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
      <GlassCard className="flex flex-col items-center justify-between gap-4 sm:flex-row">
        <div><p className="text-xs uppercase tracking-widest text-amber-300">{myStatus?.currentSemester?.batchCode} · {myStatus?.currentSemester?.semesterLabel}</p><h2 className="mt-1 text-2xl font-bold text-white">Current Credit Status</h2></div>
        <StatusBadge status={status} />
      </GlassCard>
      <GlassCard><h3 className="mb-3 font-semibold text-white">Semester history</h3><div className="space-y-2">{(myStatus?.history ?? []).map((item: any, index: number) => <div key={`${item.batch_code}-${item.semester_label}-${index}`} className="flex items-center justify-between rounded-xl bg-white/[.04] p-3 text-sm"><span className="text-zinc-300">{item.batch_code} · {item.semester_label}</span><StatusBadge status={item.status} /></div>)}{!myStatus?.history?.length && <p className="text-sm text-zinc-500">No semester history yet.</p>}</div></GlassCard>
    </div>;
  }

  return <div className="space-y-6">
    <PageHeader title="Semester-wise Credit Eligibility" subtitle="Review eligibility by semester, batch, and department." />
    {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
    {canViewReport && <>
      <div className="flex flex-wrap justify-end gap-2">
        {canExportReport && <><button type="button" disabled={!report || reportLoading} onClick={() => void exportExcel()} className={btnSecondaryCls}><FileSpreadsheet className="h-4 w-4" /> Download Excel</button><button type="button" disabled={!semesterId} onClick={() => void exportCsv()} className={btnSecondaryCls}><Download className="h-4 w-4" /> Download CSV</button></>}
      </div>
      <GlassCard className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="text-xs text-zinc-400">Semester<select value={semesterId} onChange={(e) => { setSemesterId(e.target.value); setBatchId(''); }} className={`${inputCls} mt-1`}>{(reportOptions?.semesters ?? []).map((s) => <option key={s.id} value={s.id}>Semester {s.semester_number} · {s.label}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Academic batch<select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={`${inputCls} mt-1`}><option value="">All batches</option>{(reportOptions?.batches ?? []).filter((b) => semesterSlots.some((slot) => slot.batch_id === b.id)).map((b) => <option key={b.id} value={b.id}>{b.batch_code} · {b.name}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Department<select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} className={`${inputCls} mt-1`}><option value="">All departments</option>{(reportOptions?.departments ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Search volunteer<span className="relative mt-1 block"><Search className="absolute left-3 top-3 h-4 w-4 text-zinc-500" /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or registration number" className={`${inputCls} pl-9`} /></span></label>
        <div className="sm:col-span-2 xl:col-span-4 flex justify-end"><button type="button" onClick={() => { setBatchId(''); setDepartmentId(''); setSearch(''); }} className={btnSecondaryCls}><FilterX className="h-4 w-4" /> Reset filters</button></div>
      </GlassCard>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"><StatTile label="Students" value={report?.summary.total ?? '—'} icon={<Award className="h-5 w-5" />} /><StatTile label="Eligible" value={report?.summary.eligible ?? '—'} icon={<CheckCircle2 className="h-5 w-5" />} accent="emerald" /><StatTile label="Not eligible" value={report?.summary.notEligible ?? '—'} icon={<XCircle className="h-5 w-5" />} accent="crimson" /><StatTile label="Eligibility rate" value={report ? `${report.summary.percentage}%` : '—'} icon={<Award className="h-5 w-5" />} accent="amber" /></div>
      <GlassCard className="overflow-hidden p-0"><div className="border-b border-white/10 px-5 py-4 font-semibold text-white">Semester report {reportLoading && <span role="status" className="ml-2 text-xs text-zinc-400">Loading…</span>}</div><div className="overflow-x-auto"><table className="w-full min-w-[900px] text-left text-xs"><thead className="bg-white/[.04] text-zinc-400"><tr>{['No.', 'Volunteer', 'Registration', 'Department', 'Batch', 'Semester', 'Eligibility', 'Account', 'Activities'].map((h) => <th key={h} className="px-4 py-3">{h}</th>)}</tr></thead><tbody className="divide-y divide-white/[.06]">{(report?.rows ?? []).map((row) => <tr key={`${row.batch_semester_id}-${row.volunteer_id}`}><td className="px-4 py-3">{row.serial_number}</td><td className="px-4 py-3 text-white">{row.volunteer_name}</td><td className="px-4 py-3 font-mono text-amber-300">{row.registration_number}</td><td className="px-4 py-3">{row.department}</td><td className="px-4 py-3">{row.academic_batch}</td><td className="px-4 py-3">{row.semester}</td><td className="px-4 py-3"><StatusBadge status={row.eligibility} />{(row.missing_items?.length ?? 0) > 0 && <p className="mt-1 text-rose-200">{row.missing_items.join('; ')}</p>}</td><td className="px-4 py-3"><StatusBadge status={row.status} /></td><td className="px-4 py-3">{row.activities_completed}/{row.activities_required}</td></tr>)}{!reportLoading && report?.rows.length === 0 && <tr><td colSpan={9} className="px-4 py-10 text-center text-zinc-500">No matching students.</td></tr>}</tbody></table></div></GlassCard>
    </>}
    {hasPermission(PERMISSIONS.ELIGIBILITY_VIEW_BREAKDOWN) && !canViewReport && <GlassCard><h3 className="mb-3 font-semibold text-white">Volunteer eligibility</h3><div className="space-y-2">{records.map((row) => <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white/[.04] p-3 text-sm"><span className="text-zinc-200">{row.full_name} · {row.batch_code} · {row.semester_label} ({row.activities_completed}/{row.activities_required} activities)</span><StatusBadge status={row.status} /></div>)}</div></GlassCard>}
  </div>;
}
