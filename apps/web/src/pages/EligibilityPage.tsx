import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, FileUp, XCircle } from 'lucide-react';
import { PERMISSIONS, ROLES } from '@yrc/shared';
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

export function EligibilityPage() {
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
        title="Credit Eligibility & Certificate Verification"
        subtitle="Real-time eligibility engine breakdown and ICRC certificate approval queue"
      />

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
