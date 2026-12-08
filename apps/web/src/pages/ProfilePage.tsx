import React, { useEffect, useState } from 'react';
import { KeyRound, Save, UserCircle2, Droplets } from 'lucide-react';
import { BLOOD_GROUPS } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import {
  GlassCard,
  PageHeader,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/ui/GlassUI';

export function ProfilePage() {
  const { user, volunteerProfile, refreshUser } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [mobileNumber, setMobileNumber] = useState(volunteerProfile?.mobile_number ?? user?.mobileNumber ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [course, setCourse] = useState(volunteerProfile?.course ?? '');
  const [editing, setEditing] = useState(false);
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bloodConnect, setBloodConnect] = useState<any | null>(null);
  const [bloodGroup, setBloodGroup] = useState('');
  const [donorConsentChoice, setDonorConsentChoice] = useState('');
  const [availability, setAvailability] = useState('NOT_CONFIRMED');
  const [initialAvailability, setInitialAvailability] = useState('NOT_CONFIRMED');
  const [lastDonationDate, setLastDonationDate] = useState('');

  useEffect(() => {
    if (!volunteerProfile) return;
    api.get<any>('/blood-connect/me').then((data) => {
      setBloodConnect(data);
      setBloodGroup(data.blood_group ?? '');
      setDonorConsentChoice(data.donor_consent ? 'yes' : data.blood_connect_onboarding_completed_at ? 'no' : '');
      setAvailability(data.availability ?? 'NOT_CONFIRMED');
      setInitialAvailability(data.availability ?? 'NOT_CONFIRMED');
      setLastDonationDate(data.last_donation_date?.slice(0, 10) ?? '');
    }).catch((err) => setError(err instanceof ApiError ? err.message : 'Could not load Blood Connect details.'));
  }, [volunteerProfile?.id]);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await api.patch('/auth/profile', {
        fullName,
        email,
        mobileNumber,
        ...(volunteerProfile ? { course } : {}),
      });
      await refreshUser();
      setEditing(false);
      setMessage('Profile updated successfully.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Update failed.');
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await api.post('/auth/change-password', passwords);
      setPasswords({ currentPassword: '', newPassword: '' });
      setMessage('Password changed successfully.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password change failed.');
    }
  };

  const handleBloodConnectSave = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); setMessage(null);
    try {
      await api.patch<any>('/blood-connect/me', {
        ...(bloodGroup ? { bloodGroup } : {}),
        ...(donorConsentChoice ? { donorConsent: donorConsentChoice === 'yes' } : {}),
        ...(availability !== initialAvailability ? { availability } : {}),
        lastDonationDate: lastDonationDate || null,
      });
      const updated = await api.get<any>('/blood-connect/me');
      setBloodConnect(updated);
      setAvailability(updated.availability);
      setInitialAvailability(updated.availability);
      setBloodGroup(updated.blood_group ?? '');
      setDonorConsentChoice(updated.donor_consent ? 'yes' : updated.blood_connect_onboarding_completed_at ? 'no' : '');
      setLastDonationDate(updated.last_donation_date?.slice(0, 10) ?? '');
      setMessage('Blood Connect preferences updated. You can withdraw donor consent at any time.');
      await refreshUser();
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Could not update Blood Connect preferences.'); }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Profile & Digital YRC Pass"
        subtitle="Manage your institutional account details, credentials, and YRC QR pass"
      />

      {message && <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 text-xs text-emerald-200">{message}</div>}
      {error && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <GlassCard className="lg:col-span-2 space-y-5">
          <div className="flex items-center gap-3 pb-4 border-b border-white/10">
            <UserCircle2 className="w-6 h-6 text-[#FB7185]" />
            <div>
              <h2 className="font-display font-bold text-white">{user?.fullName}</h2>
              <p className="text-xs text-zinc-400">
                {user?.email} • <span className="text-amber-300">{user?.roleName}</span>
              </p>
            </div>
            <div className="ml-auto">
              <StatusBadge status={user?.status ?? 'ACTIVE'} />
            </div>
          </div>

          <form onSubmit={handleProfileSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-zinc-300 mb-1">Full Name</label>
                <input required disabled={!editing} value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
              </div>
              {(
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Mobile Number</label>
                  <input required type="tel" minLength={10} maxLength={20} value={mobileNumber} disabled={!editing} onChange={(e) => setMobileNumber(e.target.value)} className={inputCls} />
                </div>
              )}
            </div>
            <label className="block text-xs text-zinc-300">Email address<input required type="email" disabled={!editing} value={email} onChange={(e) => setEmail(e.target.value)} className={`${inputCls} mt-1`} /></label>
            {volunteerProfile && <label className="block text-xs text-zinc-300">Course<input required disabled={!editing} value={course} onChange={(e) => setCourse(e.target.value)} className={`${inputCls} mt-1`} /></label>}
            {editing ? <div className="flex gap-2"><button type="submit" className={btnPrimaryCls}><Save className="w-4 h-4" /> Save Changes</button><button type="button" className={btnSecondaryCls} onClick={() => { setFullName(user?.fullName ?? ''); setEmail(user?.email ?? ''); setMobileNumber(volunteerProfile?.mobile_number ?? ''); setCourse(volunteerProfile?.course ?? ''); setEditing(false); }}>Cancel</button></div> : <button type="button" className={btnPrimaryCls} onClick={() => setEditing(true)}>Edit Profile</button>}
          </form>

          <form onSubmit={handlePasswordChange} className="pt-5 border-t border-white/10 space-y-4">
            <h3 className="font-display font-bold text-white flex items-center gap-2 text-sm">
              <KeyRound className="w-4 h-4 text-amber-400" /> Change Password
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input
                type="password"
                required
                placeholder="Current Password"
                value={passwords.currentPassword}
                onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
                className={inputCls}
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="New Password (min 8 chars)"
                value={passwords.newPassword}
                onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
                className={inputCls}
              />
            </div>
            <button type="submit" className={btnSecondaryCls}>
              Update Password
            </button>
          </form>
        </GlassCard>

      </div>

      {volunteerProfile && <section id="blood-connect" aria-labelledby="blood-connect-profile-title">
        <GlassCard className="space-y-5">
          <div className="flex items-center gap-3 border-b border-white/10 pb-4"><Droplets className="h-6 w-6 text-rose-300" /><div><h2 id="blood-connect-profile-title" className="font-display font-bold text-white">Blood Connect</h2><p className="mt-1 text-xs text-zinc-400">Your blood group is separate from your voluntary donor consent.</p></div><StatusBadge status={bloodConnect?.donor_consent ? 'OPTED_IN' : bloodConnect?.blood_connect_onboarding_completed_at ? 'DECLINED' : 'PENDING'} /></div>
          <form onSubmit={handleBloodConnectSave} className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs text-zinc-300">Blood group<select value={bloodGroup} onChange={(event) => setBloodGroup(event.target.value)} className={`${inputCls} mt-1`}><option value="">Not provided</option>{BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group === 'UNKNOWN' ? 'Unknown / Prefer not to say' : group}</option>)}</select></label>
            <label className="text-xs text-zinc-300">Donor directory participation<select value={donorConsentChoice} onChange={(event) => setDonorConsentChoice(event.target.value)} className={`${inputCls} mt-1`}><option value="">Leave unchanged / decide later</option><option value="yes">Yes, include me</option><option value="no">No, do not list me</option></select></label>
            <label className="text-xs text-zinc-300">Availability<select value={availability} onChange={(event) => setAvailability(event.target.value)} className={`${inputCls} mt-1`}><option value="AVAILABLE">Available — willing to be contacted</option><option value="UNAVAILABLE">Unavailable — not currently available</option><option value="NOT_CONFIRMED">Not confirmed</option></select><span className="mt-1 block text-[10px] text-zinc-500">Last confirmed: {bloodConnect?.availability_confirmed_at ? new Date(bloodConnect.availability_confirmed_at).toLocaleString() : 'Not confirmed'}. Availability becomes Not Confirmed after {bloodConnect?.availability_confirmation_days ?? 90} days.</span></label>
            <label className="text-xs text-zinc-300">Last donation date (optional)<input type="date" max={new Date().toISOString().slice(0, 10)} value={lastDonationDate} onChange={(event) => setLastDonationDate(event.target.value)} className={`${inputCls} mt-1`} /><span className="mt-1 block text-[10px] text-zinc-500">Informational only; not used to assess medical eligibility.</span></label>
            <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3"><p className="max-w-2xl text-xs text-zinc-500">If you opt in, authorized YRC personnel may see your registered contact number to contact you. You can opt out at any time. Blood group alone does not establish compatibility or medical eligibility.</p><button type="submit" className={btnPrimaryCls}><Save className="h-4 w-4" /> Save Blood Connect</button></div>
          </form>
        </GlassCard>
      </section>}
    </div>
  );
}
