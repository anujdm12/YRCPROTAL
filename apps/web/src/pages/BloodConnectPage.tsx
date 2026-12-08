import { useEffect, useState } from 'react';
import { Activity, BarChart3, Droplets, HeartHandshake, Search, Settings2, ShieldCheck, Users } from 'lucide-react';
import { BLOOD_GROUPS } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import { GlassCard, PageHeader, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls, StatTile } from '../components/ui/GlassUI';

type Section = 'overview' | 'directory' | 'analytics' | 'onboarding' | 'settings';
type Filters = { departments: Array<{ id: string; name: string; code: string }>; batches: Array<{ id: string; batch_code: string; name: string }> };
type Donor = {
  id: string; full_name: string; registration_number: string; blood_group: string;
  department_name: string; batch_code: string; batch_name: string; consent_status: string; availability: string;
  availability_confirmed_at: string | null; last_blood_donation_date: string | null;
};
type PageData<T> = { rows: T[]; total: number; page: number; pageSize: number };
type Overview = {
  total_volunteers: number; onboarding_completed: number; onboarding_pending: number; opted_in: number;
  declined: number; available: number; unavailable: number; not_confirmed: number;
  bloodGroupDistribution: Record<string, number>; availabilityConfirmationDays: number;
};

const sections: Array<{ id: Section; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'Overview', icon: <Activity className="h-4 w-4" /> },
  { id: 'directory', label: 'Donor Directory', icon: <Users className="h-4 w-4" /> },
  { id: 'analytics', label: 'Blood Group Analytics', icon: <BarChart3 className="h-4 w-4" /> },
  { id: 'onboarding', label: 'Onboarding Status', icon: <ShieldCheck className="h-4 w-4" /> },
  { id: 'settings', label: 'Settings & Privacy', icon: <Settings2 className="h-4 w-4" /> },
];

function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : 'Not confirmed';
}

function phoneDigits(value: string) {
  const digits = value.replace(/\D/g, '');
  return digits.length === 10 ? `91${digits}` : digits;
}

export function BloodConnectPage() {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const [section, setSection] = useState<Section>('overview');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [filters, setFilters] = useState<Filters>({ departments: [], batches: [] });
  const [directory, setDirectory] = useState<PageData<Donor> | null>(null);
  const [selectedDonor, setSelectedDonor] = useState<Donor | null>(null);
  const [onboarding, setOnboarding] = useState<PageData<Record<string, any>> | null>(null);
  const [analytics, setAnalytics] = useState<any | null>(null);
  const [settingsDays, setSettingsDays] = useState(90);
  const [search, setSearch] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [departmentId, setDepartmentId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [availability, setAvailability] = useState('');
  const [onboardingStatus, setOnboardingStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const loadOverview = async () => setOverview(await api.get<Overview>('/blood-connect/overview'));
  const loadFilters = async () => setFilters(await api.get<Filters>('/blood-connect/filters'));
  const loadDirectory = async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: '25' });
    if (search.trim()) params.set('q', search.trim());
    if (bloodGroup) params.set('bloodGroup', bloodGroup);
    if (departmentId) params.set('departmentId', departmentId);
    if (batchId) params.set('batchId', batchId);
    if (availability) params.set('availability', availability);
    setDirectory(await api.get<PageData<Donor>>(`/blood-connect/directory?${params}`));
  };
  const loadOnboarding = async () => {
    const params = new URLSearchParams({ page: String(page), pageSize: '50' });
    if (search.trim()) params.set('q', search.trim());
    if (departmentId) params.set('departmentId', departmentId);
    if (batchId) params.set('batchId', batchId);
    if (onboardingStatus) params.set('status', onboardingStatus);
    setOnboarding(await api.get<PageData<Record<string, any>>>(`/blood-connect/onboarding?${params}`));
  };

  useEffect(() => {
    setLoading(true); setError('');
    Promise.all([loadOverview(), loadFilters(), isSuperAdmin ? api.get<{ availabilityConfirmationDays: number }>('/blood-connect/settings').then((value) => setSettingsDays(value.availabilityConfirmationDays)) : Promise.resolve()])
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load Blood Connect data.'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (section !== 'directory' && section !== 'onboarding') return;
    let active = true;
    setLoading(true); setError('');
    (section === 'directory' ? loadDirectory() : loadOnboarding())
      .catch((err) => active && setError(err instanceof ApiError ? err.message : 'Could not load this Blood Connect view.'))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [section, page, search, bloodGroup, departmentId, batchId, availability, onboardingStatus]);

  useEffect(() => {
    if (section !== 'analytics') return;
    let active = true;
    api.get('/blood-connect/analytics').then((result) => active && setAnalytics(result))
      .catch((err) => active && setError(err instanceof ApiError ? err.message : 'Could not load Blood Connect analytics.'));
    return () => { active = false; };
  }, [section]);

  const saveSettings = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); setMessage('');
    try {
      const result = await api.patch<{ availabilityConfirmationDays: number }>('/blood-connect/settings', { availabilityConfirmationDays: Number(settingsDays) });
      setSettingsDays(result.availabilityConfirmationDays); setMessage('Availability confirmation period saved.'); await loadOverview();
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Could not save settings.'); }
  };

  const contactDonor = async (donor: Donor, channel: 'CALL' | 'WHATSAPP') => {
    setError('');
    const whatsappWindow = channel === 'WHATSAPP' ? window.open('about:blank', '_blank') : null;
    if (whatsappWindow) whatsappWindow.opener = null;
    try {
      const { contactNumber } = await api.post<{ contactNumber: string }>(
        `/blood-connect/directory/${donor.id}/contact-access`, { channel },
      );
      if (channel === 'CALL') window.location.href = `tel:${contactNumber}`;
      else if (whatsappWindow) whatsappWindow.location.href = `https://wa.me/${phoneDigits(contactNumber)}`;
      else setError('Allow pop-ups to open the WhatsApp conversation.');
    } catch (err) {
      whatsappWindow?.close();
      setError(err instanceof ApiError ? err.message : 'Could not authorize this contact action. Refresh the directory and try again.');
    }
  };

  return <div className="space-y-6">
    <PageHeader title="Blood Connect" subtitle="A voluntary, consent-based YRC donor directory. Blood group is a preliminary search criterion only; qualified blood bank professionals determine eligibility and compatibility." />
    {error && <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/15 p-3 text-sm text-rose-200">{error}</div>}
    {message && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/15 p-3 text-sm text-emerald-200">{message}</div>}
    <div className="flex flex-wrap gap-2" role="tablist" aria-label="Blood Connect sections">
      {sections.filter((item) => item.id !== 'settings' || isSuperAdmin).map((item) => <button key={item.id} role="tab" aria-selected={section === item.id} onClick={() => { setSection(item.id); setPage(1); setError(''); }} className={section === item.id ? btnPrimaryCls : btnSecondaryCls}>{item.icon}{item.label}</button>)}
    </div>

    {section === 'overview' && <>
      {loading && !overview ? <GlassCard><p role="status">Loading Blood Connect overview…</p></GlassCard> : overview && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile label="Registered volunteers" value={overview.total_volunteers} icon={<Users className="h-5 w-5" />} />
          <StatTile label="Onboarding completed" value={overview.onboarding_completed} icon={<ShieldCheck className="h-5 w-5" />} />
          <StatTile label="Onboarding pending" value={overview.onboarding_pending} icon={<Activity className="h-5 w-5" />} accent="amber" />
          <StatTile label="Opted-in donors" value={overview.opted_in} icon={<HeartHandshake className="h-5 w-5" />} accent="emerald" />
          <StatTile label="Declined" value={overview.declined} icon={<Users className="h-5 w-5" />} />
          <StatTile label="Available" value={overview.available} icon={<Droplets className="h-5 w-5" />} accent="emerald" />
          <StatTile label="Unavailable" value={overview.unavailable} icon={<Droplets className="h-5 w-5" />} accent="crimson" />
          <StatTile label="Not confirmed" value={overview.not_confirmed} icon={<Activity className="h-5 w-5" />} accent="amber" />
        </div>
        <GlassCard><h2 className="mb-4 font-semibold text-white">Opted-in blood group distribution</h2><div className="grid gap-3 sm:grid-cols-2">
          {BLOOD_GROUPS.map((group) => { const count = overview.bloodGroupDistribution[group] ?? 0; const max = Math.max(1, ...Object.values(overview.bloodGroupDistribution)); return <div key={group} className="flex items-center gap-3 text-sm"><span className="w-12 font-bold text-rose-200">{group}</span><div className="h-3 flex-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-300" style={{ width: `${(count / max) * 100}%` }} /></div><span className="w-8 text-right text-zinc-300">{count}</span></div>; })}
        </div></GlassCard>
      </>}
    </>}

    {section === 'directory' && <>
      <GlassCard className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs text-zinc-400">Search name, registration or group<input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={`${inputCls} mt-1`} placeholder="Search opted-in donors" /></label>
        <label className="text-xs text-zinc-400">Blood group<select value={bloodGroup} onChange={(e) => { setBloodGroup(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All blood groups</option>{BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Department<select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All departments</option>{filters.departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Academic batch<select value={batchId} onChange={(e) => { setBatchId(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All batches</option>{filters.batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code} · {batch.name}</option>)}</select></label>
        <label className="text-xs text-zinc-400">Availability<select value={availability} onChange={(e) => { setAvailability(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All availability</option><option value="AVAILABLE">Available</option><option value="UNAVAILABLE">Unavailable</option><option value="NOT_CONFIRMED">Not confirmed</option></select></label>
      </GlassCard>
      <GlassCard className="overflow-hidden p-0"><div className="border-b border-white/10 px-5 py-4 text-sm text-zinc-300">{directory?.total ?? 0} consenting donors · phone numbers are fetched only after an audited Call or WhatsApp action</div><div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-xs"><thead className="bg-white/[.04] text-zinc-400"><tr>{['Volunteer', 'Registration', 'Group', 'Department', 'Batch', 'Contact', 'Consent', 'Availability', 'Confirmed', 'Last donation', 'Actions'].map((item) => <th key={item} className="px-3 py-3">{item}</th>)}</tr></thead><tbody className="divide-y divide-white/[.06]">{directory?.rows.map((donor) => <tr key={donor.id}><td className="px-3 py-3 text-white">{donor.full_name}</td><td className="px-3 py-3 font-mono">{donor.registration_number}</td><td className="px-3 py-3 font-bold text-rose-200">{donor.blood_group ?? 'UNKNOWN'}</td><td className="px-3 py-3">{donor.department_name}</td><td className="px-3 py-3">{donor.batch_code}</td><td className="px-3 py-3 text-zinc-500">By authorized action</td><td className="px-3 py-3"><StatusBadge status="OPTED_IN" /></td><td className="px-3 py-3"><StatusBadge status={donor.availability} /></td><td className="px-3 py-3">{dateLabel(donor.availability_confirmed_at)}</td><td className="px-3 py-3">{donor.last_blood_donation_date ? dateLabel(donor.last_blood_donation_date) : 'Not provided'}</td><td className="px-3 py-3"><div className="flex gap-1"><button type="button" className={btnSecondaryCls} onClick={() => setSelectedDonor(donor)}><Search className="h-3 w-3" /> View</button><button type="button" className={btnSecondaryCls} onClick={() => void contactDonor(donor, 'CALL')}>Call</button><button type="button" className={btnSecondaryCls} onClick={() => void contactDonor(donor, 'WHATSAPP')}>WhatsApp</button></div></td></tr>)}{!loading && directory?.rows.length === 0 && <tr><td colSpan={11} className="px-4 py-10 text-center text-zinc-500">No opted-in donors match these filters.</td></tr>}</tbody></table></div><div className="flex items-center justify-between border-t border-white/10 p-4 text-xs text-zinc-400"><span>Page {page} of {Math.max(1, Math.ceil((directory?.total ?? 0) / 25))}</span><div className="flex gap-2"><button disabled={page <= 1 || loading} onClick={() => setPage((n) => n - 1)} className={btnSecondaryCls}>Previous</button><button disabled={!directory || page * 25 >= directory.total || loading} onClick={() => setPage((n) => n + 1)} className={btnSecondaryCls}>Next</button></div></div></GlassCard>
      {selectedDonor && <GlassCard><div className="flex items-start justify-between"><div><h2 className="text-lg font-semibold text-white">{selectedDonor.full_name}</h2><p className="mt-1 text-sm text-zinc-400">{selectedDonor.registration_number} · {selectedDonor.department_name} · {selectedDonor.batch_name}</p></div><button className={btnSecondaryCls} onClick={() => setSelectedDonor(null)}>Close</button></div><p className="mt-3 text-sm text-zinc-300">Blood group: <strong>{selectedDonor.blood_group ?? 'UNKNOWN'}</strong> · Consent: opted in · Availability: {selectedDonor.availability} · Last confirmation: {dateLabel(selectedDonor.availability_confirmed_at)}</p><p className="mt-2 text-xs text-amber-200">Blood group is not a determination of compatibility or donor eligibility. Refer these decisions to qualified blood bank professionals.</p></GlassCard>}
    </>}

    {section === 'analytics' && analytics && <>
      <GlassCard><h2 className="mb-4 font-semibold text-white">Blood group distribution · {analytics.total} opted-in donors</h2><div className="space-y-3">{analytics.distribution.map((row: any) => <div key={row.bloodGroup} className="grid grid-cols-[3rem_1fr_5rem] items-center gap-3 text-sm"><span className="font-bold text-rose-200">{row.bloodGroup}</span><div className="h-4 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-rose-600 to-amber-300" style={{ width: `${row.percentage}%` }} /></div><span className="text-right text-zinc-300">{row.donors} · {row.percentage}%</span></div>)}</div></GlassCard>
      <div className="grid gap-5 lg:grid-cols-2"><GlassCard><h2 className="mb-3 font-semibold text-white">Department-wise donor distribution</h2><div className="space-y-2">{analytics.departments.map((row: any) => <div key={row.id} className="flex justify-between text-sm"><span className="text-zinc-300">{row.department_name}</span><span className="font-semibold text-white">{row.donor_count}</span></div>)}{!analytics.departments.length && <p className="text-sm text-zinc-500">No opted-in donors yet.</p>}</div></GlassCard><GlassCard><h2 className="mb-3 font-semibold text-white">Batch-wise donor distribution</h2><div className="space-y-2">{analytics.batches.map((row: any) => <div key={row.id} className="flex justify-between text-sm"><span className="text-zinc-300">{row.batch_code} · {row.batch_name}</span><span className="font-semibold text-white">{row.donor_count}</span></div>)}{!analytics.batches.length && <p className="text-sm text-zinc-500">No opted-in donors yet.</p>}</div></GlassCard></div>
    </>}

    {section === 'onboarding' && <>
      <GlassCard className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><label className="text-xs text-zinc-400">Search volunteer<input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} className={`${inputCls} mt-1`} /></label><label className="text-xs text-zinc-400">Department<select value={departmentId} onChange={(e) => { setDepartmentId(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All departments</option>{filters.departments.map((dept) => <option key={dept.id} value={dept.id}>{dept.name}</option>)}</select></label><label className="text-xs text-zinc-400">Batch<select value={batchId} onChange={(e) => { setBatchId(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All batches</option>{filters.batches.map((batch) => <option key={batch.id} value={batch.id}>{batch.batch_code}</option>)}</select></label><label className="text-xs text-zinc-400">Onboarding status<select value={onboardingStatus} onChange={(e) => { setOnboardingStatus(e.target.value); setPage(1); }} className={`${inputCls} mt-1`}><option value="">All statuses</option><option value="COMPLETED_OPTED_IN">Completed · opted in</option><option value="COMPLETED_DECLINED">Completed · declined</option><option value="PENDING">Pending onboarding</option><option value="MISSING_BLOOD_GROUP">Missing blood group</option></select></label></GlassCard>
      <GlassCard className="overflow-hidden p-0"><div className="border-b border-white/10 px-5 py-4 text-sm text-zinc-300">{onboarding?.total ?? 0} volunteer onboarding records · no contact details are shown here</div><div className="overflow-x-auto"><table className="w-full min-w-[700px] text-left text-xs"><thead className="bg-white/[.04] text-zinc-400"><tr>{['Volunteer', 'Registration', 'Blood group', 'Department', 'Batch', 'Onboarding', 'Completed'].map((item) => <th key={item} className="px-4 py-3">{item}</th>)}</tr></thead><tbody className="divide-y divide-white/[.06]">{onboarding?.rows.map((row) => <tr key={row.id}><td className="px-4 py-3 text-white">{row.full_name}</td><td className="px-4 py-3 font-mono">{row.registration_number}</td><td className="px-4 py-3">{row.blood_group ?? 'Missing'}</td><td className="px-4 py-3">{row.department_name}</td><td className="px-4 py-3">{row.batch_code}</td><td className="px-4 py-3"><StatusBadge status={row.onboarding_status} /></td><td className="px-4 py-3">{dateLabel(row.blood_connect_onboarding_completed_at)}</td></tr>)}</tbody></table></div><div className="p-4 text-xs text-zinc-500">Leadership can identify pending volunteers and send reminders through existing YRC communication channels. Pending volunteers are never added to the donor directory.</div></GlassCard>
    </>}

    {section === 'settings' && isSuperAdmin && <GlassCard><h2 className="font-semibold text-white">Privacy and availability settings</h2><p className="mt-2 text-sm text-zinc-400">Donor availability becomes Not Confirmed after this many days without a volunteer confirmation.</p><form onSubmit={saveSettings} className="mt-4 flex flex-wrap items-end gap-3"><label className="text-xs text-zinc-300">Confirmation period (1–3650 days)<input type="number" min={1} max={3650} value={settingsDays} onChange={(e) => setSettingsDays(Number(e.target.value))} className={`${inputCls} mt-1 w-48`} /></label><button type="submit" className={btnPrimaryCls}>Save setting</button></form><p className="mt-4 text-xs text-zinc-500">Directory access is permission-protected, department-scoped, rate-limited, and audited. Contact details are not available to volunteers or public users. Donor data cannot be exported from Blood Connect.</p></GlassCard>}
  </div>;
}
