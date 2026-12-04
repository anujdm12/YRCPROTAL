import React, { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, Plus, QrCode, Search, UserCheck, UserX } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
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

export function VolunteersPage() {
  const { hasPermission } = useAuth();
  const [volunteers, setVolunteers] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [batches, setBatches] = useState<any[]>([]);
  const [semesters, setSemesters] = useState<any[]>([]);
  const [filters, setFilters] = useState({ search: '', departmentId: '', batchId: '', semesterId: '', status: '' });

  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [profileData, setProfileData] = useState<any | null>(null);
  const [importResult, setImportResult] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [newVol, setNewVol] = useState({
    fullName: '',
    registrationNumber: '',
    departmentId: '',
    course: '',
    batchId: '',
    email: '',
    mobileNumber: '',
    gender: 'PREFER_NOT_TO_SAY',
    password: 'KjuYrc@2026',
  });

  const loadVolunteers = useCallback(() => {
    const q = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => {
      if (v) q.set(k, v);
    });
    api.get<any[]>(`/volunteers?${q.toString()}`).then(setVolunteers);
  }, [filters]);

  useEffect(() => {
    Promise.all([
      api.get<any[]>('/departments'),
      api.get<{ batches: any[]; semesterDefinitions: any[] }>('/batches'),
    ]).then(([depts, batchData]) => {
      const scopedDepts = depts.filter((d) => d.isAssignedScope !== false || d.total_volunteers !== undefined);
      setDepartments(scopedDepts);
      setBatches(batchData.batches);
      setSemesters(batchData.semesterDefinitions);
      setNewVol((f) => ({
        ...f,
        departmentId: scopedDepts[0]?.id ?? '',
        batchId: batchData.batches[0]?.id ?? '',
      }));
    });
  }, []);

  useEffect(() => {
    loadVolunteers();
  }, [loadVolunteers]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/volunteers', newVol);
      setAddOpen(false);
      loadVolunteers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to register volunteer.');
    }
  };

  const handleBulkUpload = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const fileInput = e.currentTarget.elements.namedItem('file') as HTMLInputElement;
    if (!fileInput?.files?.[0]) return;
    const fd = new FormData();
    fd.append('file', fileInput.files[0]);
    try {
      const res = await api.post('/volunteers/bulk-import', fd);
      setImportResult(res);
      loadVolunteers();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Bulk import failed.');
    }
  };

  const toggleStatus = async (v: any) => {
    const next = v.account_status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await api.patch(`/volunteers/${v.id}`, { accountStatus: next });
    loadVolunteers();
  };

  const openProfile = async (id: string) => {
    const data = await api.get(`/volunteers/${id}`);
    setProfileData(data);
  };

  const canEdit = hasPermission(PERMISSIONS.VOLUNTEERS_CREATE_EDIT_DEPT);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Volunteer Directory"
        subtitle="Manage KJU YRC student volunteers, batch assignments, and participation profiles"
        actions={
          canEdit && (
            <>
              <button type="button" onClick={() => setImportOpen(true)} className={btnSecondaryCls}>
                <FileSpreadsheet className="w-4 h-4" /> Bulk Import CSV/XLSX
              </button>
              <button type="button" onClick={() => setAddOpen(true)} className={btnPrimaryCls}>
                <Plus className="w-4 h-4" /> Add Volunteer
              </button>
            </>
          )
        }
      />

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Search & Filters */}
      <GlassCard>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
            <input
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              placeholder="Search name, reg no, or email..."
              className={`${inputCls} pl-10`}
            />
          </div>
          <select
            value={filters.departmentId}
            onChange={(e) => setFilters({ ...filters, departmentId: e.target.value })}
            className={inputCls}
          >
            <option value="" className="bg-zinc-900">All Authorized Departments</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id} className="bg-zinc-900">{d.name}</option>
            ))}
          </select>
          <select
            value={filters.batchId}
            onChange={(e) => setFilters({ ...filters, batchId: e.target.value })}
            className={inputCls}
          >
            <option value="" className="bg-zinc-900">All Batches</option>
            {batches.map((b) => (
              <option key={b.id} value={b.id} className="bg-zinc-900">{b.name}</option>
            ))}
          </select>
          <select
            value={filters.semesterId}
            onChange={(e) => setFilters({ ...filters, semesterId: e.target.value })}
            className={inputCls}
          >
            <option value="" className="bg-zinc-900">All Semesters</option>
            {semesters.map((s) => (
              <option key={s.id} value={s.id} className="bg-zinc-900">{s.label}</option>
            ))}
          </select>
        </div>
      </GlassCard>

      {/* Volunteer Table */}
      <GlassCard className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Reg. Number</th>
                <th className="px-4 py-3">Volunteer</th>
                <th className="px-4 py-3">Department & Course</th>
                <th className="px-4 py-3">Batch / Sem</th>
                <th className="px-4 py-3">Eligibility</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {volunteers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-zinc-500">
                    No volunteers match the selected filters.
                  </td>
                </tr>
              ) : (
                volunteers.map((v) => (
                  <tr key={v.id} className="hover:bg-white/[0.03] transition-colors">
                    <td className="px-4 py-3 font-mono font-semibold text-amber-300">
                      {v.registration_number}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-white text-sm">{v.full_name}</p>
                      <p className="text-zinc-400">{v.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-zinc-200">{v.department_name}</p>
                      <p className="text-zinc-500">{v.course}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-zinc-200">{v.batch_code} Batch</p>
                      <p className="text-zinc-500">{v.semester_label}</p>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={v.eligibility_status ?? 'NOT_ELIGIBLE'} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={v.account_status} />
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openProfile(v.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200"
                      >
                        Profile
                      </button>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => toggleStatus(v)}
                          className="p-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300"
                          title={v.account_status === 'ACTIVE' ? 'Deactivate (preserves history)' : 'Activate'}
                        >
                          {v.account_status === 'ACTIVE' ? (
                            <UserX className="w-3.5 h-3.5 text-rose-400" />
                          ) : (
                            <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                          )}
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </GlassCard>

      {/* Add Volunteer Modal */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Register Volunteer">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input required placeholder="Full Name *" value={newVol.fullName} onChange={(e) => setNewVol({ ...newVol, fullName: e.target.value })} className={inputCls} />
            <input required placeholder="Reg. No (e.g. 26BCAA101) *" value={newVol.registrationNumber} onChange={(e) => setNewVol({ ...newVol, registrationNumber: e.target.value.toUpperCase() })} className={`${inputCls} font-mono uppercase`} />
            <select value={newVol.departmentId} onChange={(e) => setNewVol({ ...newVol, departmentId: e.target.value })} className={inputCls}>
              {departments.map((d) => <option key={d.id} value={d.id} className="bg-zinc-900">{d.name}</option>)}
            </select>
            <input required placeholder="Course *" value={newVol.course} onChange={(e) => setNewVol({ ...newVol, course: e.target.value })} className={inputCls} />
            <select value={newVol.batchId} onChange={(e) => setNewVol({ ...newVol, batchId: e.target.value })} className={inputCls}>
              {batches.map((b) => <option key={b.id} value={b.id} className="bg-zinc-900">{b.name}</option>)}
            </select>
            <select value={newVol.gender} onChange={(e) => setNewVol({ ...newVol, gender: e.target.value })} className={inputCls}>
              <option value="FEMALE" className="bg-zinc-900">Female</option>
              <option value="MALE" className="bg-zinc-900">Male</option>
              <option value="NON_BINARY" className="bg-zinc-900">Non-Binary</option>
              <option value="PREFER_NOT_TO_SAY" className="bg-zinc-900">Prefer not to say</option>
            </select>
            <input type="email" required placeholder="Email *" value={newVol.email} onChange={(e) => setNewVol({ ...newVol, email: e.target.value })} className={inputCls} />
            <input required placeholder="Mobile Number *" value={newVol.mobileNumber} onChange={(e) => setNewVol({ ...newVol, mobileNumber: e.target.value })} className={inputCls} />
          </div>
          <input type="password" required placeholder="Initial Password *" value={newVol.password} onChange={(e) => setNewVol({ ...newVol, password: e.target.value })} className={inputCls} />
          <button type="submit" className={`${btnPrimaryCls} w-full`}>Register Volunteer</button>
        </form>
      </Modal>

      {/* Bulk Import Modal */}
      <Modal open={importOpen} onClose={() => { setImportOpen(false); setImportResult(null); }} title="Bulk Import Volunteers (CSV / Excel)">
        <form onSubmit={handleBulkUpload} className="space-y-4">
          <p className="text-xs text-zinc-400">
            Required columns: <code className="text-amber-300">fullName, registrationNumber, departmentCode, course, batchCode, email, mobileNumber</code>
          </p>
          <input name="file" type="file" accept=".csv,.xlsx" required className={inputCls} />
          <button type="submit" className={`${btnPrimaryCls} w-full`}>Upload & Import</button>
          {importResult && (
            <div className="rounded-xl p-3 bg-white/[0.04] border border-white/10 text-xs space-y-1">
              <p className="text-emerald-300 font-semibold">
                Imported {importResult.imported} of {importResult.totalRows} rows ({importResult.failed} failed)
              </p>
              {importResult.errors?.slice(0, 5).map((er: any, idx: number) => (
                <p key={idx} className="text-rose-300">Row {er.row}: {er.reason}</p>
              ))}
            </div>
          )}
        </form>
      </Modal>

      {/* Volunteer Profile Modal */}
      <Modal open={Boolean(profileData)} onClose={() => setProfileData(null)} title="Volunteer Institutional Profile" maxWidth="max-w-2xl">
        {profileData && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row items-center gap-5 p-4 rounded-2xl bg-white/[0.04] border border-white/10">
              <div className="p-2.5 rounded-xl bg-white shrink-0">
                <QRCodeSVG value={profileData.volunteer.qr_token} size={96} />
              </div>
              <div className="flex-1 text-xs space-y-1">
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold font-display text-white">{profileData.volunteer.full_name}</h3>
                  <StatusBadge status={profileData.volunteer.account_status} />
                </div>
                <p className="font-mono text-amber-300">{profileData.volunteer.registration_number}</p>
                <p className="text-zinc-300">{profileData.volunteer.department_name} • {profileData.volunteer.course}</p>
                <p className="text-zinc-400">{profileData.volunteer.batch_name} • {profileData.volunteer.semester_label}</p>
                <p className="text-zinc-400 flex items-center gap-1"><QrCode className="w-3 h-3" /> {profileData.volunteer.qr_token}</p>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-2">Participation & Attendance History</h4>
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {profileData.participation.length === 0 ? (
                  <p className="text-xs text-zinc-500">No historical event records yet.</p>
                ) : (
                  profileData.participation.map((p: any) => (
                    <div key={p.id} className="flex items-center justify-between p-2.5 rounded-xl bg-white/[0.03] text-xs">
                      <div>
                        <p className="font-medium text-white">{p.event_title}</p>
                        <p className="text-zinc-400">{p.category_name} • Credited: {p.credited_semester_label}</p>
                      </div>
                      <StatusBadge status={p.attendance_status} />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
