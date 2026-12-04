import React, { useEffect, useState } from 'react';
import { GraduationCap, SlidersHorizontal } from 'lucide-react';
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
  const [editing, setEditing] = useState<any | null>(null);
  const [minActivities, setMinActivities] = useState(2);
  const [requireIcrc, setRequireIcrc] = useState(true);
  const [policyName, setPolicyName] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    api.get<{ batches: any[] }>('/batches').then((d) => setBatches(d.batches));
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Semester Management"
        subtitle="Batch-relative semester matrix showing concurrent active semesters and credit policies across cohorts"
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
                {canConfigure && <th className="px-4 py-3 text-right">Policy</th>}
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
                    {canConfigure && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openConfig(b, bs)}
                          className={`${btnSecondaryCls} py-1 px-2.5 text-xs`}
                        >
                          <SlidersHorizontal className="w-3 h-3" /> Configure
                        </button>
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
    </div>
  );
}
