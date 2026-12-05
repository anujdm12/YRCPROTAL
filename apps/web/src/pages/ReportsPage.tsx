import React, { useEffect, useState } from 'react';
import { BarChart3, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { api, apiRequest, withGlobalLoading } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { GlassCard, PageHeader, btnPrimaryCls, btnSecondaryCls, inputCls } from '../components/ui/GlassUI';

const REPORT_LIST = [
  { id: 'volunteer-directory', label: 'Volunteer Directory' },
  { id: 'department-counts', label: 'Department-wise Volunteer Count' },
  { id: 'event-participation', label: 'Event Participation' },
  { id: 'attendance', label: 'Attendance Report' },
  { id: 'semester-eligibility', label: 'Semester Credit Eligibility' },
  { id: 'certificate-completion', label: 'Certificate Completion' },
  { id: 'batch-performance', label: 'Batch-wise Performance' },
  { id: 'department-performance', label: 'Department-wise Performance' },
];

export function ReportsPage() {
  const { user } = useAuth();
  const [reportType, setReportType] = useState(REPORT_LIST[0].id);
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState<Array<{ id: string; name: string; code?: string }>>([]);
  const [reportData, setReportData] = useState<{
    title: string;
    columns: string[];
    rows: Record<string, unknown>[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.get<Array<{ id: string; name: string; code?: string; isAssignedScope?: boolean }>>('/departments')
      .then((rows) => {
        if (!active) return;
        setDepartments(rows
          .filter((department) => user?.role === 'SUPER_ADMIN' || department.isAssignedScope)
          .map(({ id, name, code }) => ({ id, name, code })));
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load department options.');
      });
    return () => {
      active = false;
    };
  }, [user?.role]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    setReportData(null);
    const query = new URLSearchParams();
    if (departmentId) query.set('departmentId', departmentId);
    let active = true;
    api
      .get<{ title: string; columns: string[]; rows: Record<string, unknown>[] }>(
        `/reports/${reportType}${query.size ? `?${query.toString()}` : ''}`,
      )
      .then((data) => {
        if (active) setReportData(data);
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load this report.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reportType, departmentId]);

  const exportCsv = async () => {
    const query = new URLSearchParams({ format: 'csv' });
    if (departmentId) query.set('departmentId', departmentId);
    const res = await apiRequest<Response>(`/reports/${reportType}?${query.toString()}`, { raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kju-yrc-${reportType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportExcel = async () => {
    if (!reportData) return;
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.json_to_sheet(reportData.rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'YRC Report');
    XLSX.writeFile(wb, `kju-yrc-${reportType}.xlsx`);
  };

  const exportPdf = async () => {
    if (!reportData) return;
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const doc = new jsPDF({ orientation: 'landscape' });
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 5000);
      let logoBlob: Blob;
      try {
        const response = await withGlobalLoading(() => fetch('/branding/kju-wordmark-blue.png', { signal: controller.signal }));
        logoBlob = await response.blob();
      } finally {
        window.clearTimeout(timeoutId);
      }
      const logoData = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Logo image could not be read.'));
        reader.onerror = () => reject(new Error('Logo image could not be read.'));
        reader.readAsDataURL(logoBlob);
      });
      doc.addImage(logoData, 'PNG', 215, 5, 66, 18.8);
    } catch { /* Keep export available if the optional branding asset cannot be loaded. */ }
    doc.setFontSize(14);
    doc.setTextColor(200, 16, 46);
    doc.text('Kristu Jayanti University (KJU), Bengaluru — Youth Red Cross', 14, 15);
    doc.setFontSize(11);
    doc.setTextColor(40, 40, 40);
    doc.text(reportData.title, 14, 22);
    doc.setFontSize(8);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 27);

    autoTable(doc, {
      startY: 32,
      head: [reportData.columns],
      body: reportData.rows.map((r) => reportData.columns.map((c) => String(r[c] ?? ''))),
      headStyles: { fillColor: [200, 16, 46] },
      styles: { fontSize: 8 },
    });
    doc.save(`kju-yrc-${reportType}.pdf`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Institutional Reports & Analytics"
        subtitle="Role-scoped downloadable institutional reports in Excel, CSV, and PDF formats"
        actions={
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={exportCsv} disabled={!reportData} className={btnSecondaryCls}>
              <Download className="w-4 h-4" /> CSV
            </button>
            <button type="button" onClick={exportExcel} disabled={!reportData} className={btnSecondaryCls}>
              <FileSpreadsheet className="w-4 h-4 text-emerald-400" /> Excel (.xlsx)
            </button>
            <button type="button" onClick={exportPdf} disabled={!reportData} className={btnPrimaryCls}>
              <FileText className="w-4 h-4" /> PDF Report
            </button>
          </div>
        }
      />

      <GlassCard className="flex flex-wrap items-center gap-3">
        <BarChart3 className="w-4 h-4 text-[#FB7185]" />
        <select value={reportType} onChange={(e) => setReportType(e.target.value)} className={`${inputCls} max-w-md`}>
          {REPORT_LIST.map((r) => (
            <option key={r.id} value={r.id} className="bg-zinc-900">
              {r.label}
            </option>
          ))}
        </select>
        {departments.length > 1 && (
          <select
            value={departmentId}
            onChange={(event) => setDepartmentId(event.target.value)}
            className={`${inputCls} min-w-56`}
            aria-label="Filter report by department"
          >
            <option value="">
              {departments.some((department) => department.code === 'CA')
                && departments.some((department) => department.code === 'CSTD')
                ? 'Both shared departments together'
                : user?.role === 'SUPER_ADMIN' ? 'All departments' : 'All authorized departments'}
            </option>
            {departments.map((department) => (
              <option key={department.id} value={department.id} className="bg-zinc-900">
                {department.name}
              </option>
            ))}
          </select>
        )}
        {reportData && (
          <span className="text-xs font-mono text-zinc-400 ml-auto">
            {reportData.rows.length} record(s)
          </span>
        )}
      </GlassCard>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="flex items-center gap-4 rounded-2xl border border-white/[.08] bg-white/[.025] px-4 py-3 sm:px-5">
        <div className="rounded-lg bg-white px-2.5 py-2"><img src="/branding/kju-wordmark-blue.png" alt="Kristu Jayanti University" className="h-6 w-auto max-w-40 object-contain" /></div>
        <p className="text-xs text-zinc-400">Official KJU Youth Red Cross reporting · generated within your authorized scope</p>
      </div>

      <GlassCard className="overflow-hidden p-0">
        {loading || !reportData ? (
          <div className="p-8 text-center text-zinc-500 text-sm">Loading institutional report...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10">
                <tr>
                  {reportData.columns.map((col) => (
                    <th key={col} className="px-4 py-3 whitespace-nowrap">{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {reportData.rows.length === 0 ? (
                  <tr>
                    <td colSpan={Math.max(1, reportData.columns.length)} className="px-4 py-8 text-center text-zinc-500">
                      No data available for this report in your authorized scope.
                    </td>
                  </tr>
                ) : (
                  reportData.rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-white/[0.03]">
                      {reportData.columns.map((col) => (
                        <td key={col} className="px-4 py-3 text-zinc-200 whitespace-nowrap">
                          {String(row[col] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
