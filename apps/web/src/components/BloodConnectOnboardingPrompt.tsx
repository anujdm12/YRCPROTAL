import { useEffect, useState } from 'react';
import { Droplets } from 'lucide-react';
import { BLOOD_GROUPS } from '@yrc/shared';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { GlassCard, btnPrimaryCls, btnSecondaryCls, inputCls } from './ui/GlassUI';

export function BloodConnectOnboardingPrompt() {
  const { user, volunteerProfile, refreshUser } = useAuth();
  const [dismissed, setDismissed] = useState(false);
  const [bloodGroup, setBloodGroup] = useState('');
  const [consent, setConsent] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = user?.role === 'VOLUNTEER' && volunteerProfile?.id
    && !volunteerProfile.blood_connect_onboarding_completed_at && !dismissed;

  useEffect(() => { setDismissed(false); setConsent(null); }, [volunteerProfile?.id]);

  useEffect(() => {
    setBloodGroup(volunteerProfile?.blood_group ?? '');
    if (volunteerProfile?.blood_connect_onboarding_completed_at) setDismissed(false);
  }, [volunteerProfile?.id, volunteerProfile?.blood_group, volunteerProfile?.blood_connect_onboarding_completed_at]);

  const finish = async () => {
    if (!bloodGroup || consent === null) return;
    setBusy(true); setError('');
    try {
      await api.post('/blood-connect/me/onboarding', { bloodGroup, donorConsent: consent });
      await refreshUser();
      setDismissed(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save your Blood Connect preference.');
    } finally { setBusy(false); }
  };

  if (!pending) return null;
  return <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="blood-connect-onboarding-title">
    <GlassCard className="my-6 w-full max-w-xl space-y-5 border border-rose-400/20">
      <div className="flex items-center gap-3"><span className="rounded-2xl bg-rose-500/15 p-3 text-rose-200"><Droplets className="h-6 w-6" /></span><div><p className="text-xs uppercase tracking-widest text-rose-200">Optional · your choice</p><h2 id="blood-connect-onboarding-title" className="text-xl font-bold text-white">Blood Connect</h2></div></div>
      <p className="text-sm leading-relaxed text-zinc-300">Blood Connect is a voluntary directory that helps authorized YRC personnel contact students who choose to be listed. Your blood group and donor-directory consent are separate. Choosing No or skipping will never add you to the directory. You can change your choice later in your profile.</p>
      <label className="block text-xs text-zinc-300">Your blood group<select value={bloodGroup} onChange={(event) => setBloodGroup(event.target.value)} className={`${inputCls} mt-1`}><option value="">Select blood group</option>{BLOOD_GROUPS.map((group) => <option key={group} value={group}>{group === 'UNKNOWN' ? 'Unknown / Prefer not to say' : group}</option>)}</select></label>
      <fieldset className="space-y-2"><legend className="mb-2 text-xs text-zinc-300">May YRC include you in the voluntary donor directory?</legend>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3 text-sm text-zinc-200"><input type="radio" name="blood-connect-consent" checked={consent === true} onChange={() => setConsent(true)} className="mt-1 accent-rose-500" /><span><strong className="text-white">Yes, I agree</strong><span className="mt-1 block text-xs text-zinc-400">Authorized YRC personnel may see my registered contact number and availability so they can contact me about voluntary blood donation.</span></span></label>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[.03] p-3 text-sm text-zinc-200"><input type="radio" name="blood-connect-consent" checked={consent === false} onChange={() => setConsent(false)} className="mt-1 accent-rose-500" /><span><strong className="text-white">No, do not list me</strong><span className="mt-1 block text-xs text-zinc-400">Your blood group may be saved, but you will not appear in donor searches.</span></span></label>
      </fieldset>
      <p className="text-xs text-amber-200">Blood group is only a preliminary search criterion. It does not establish medical eligibility or compatibility; qualified blood bank professionals make those decisions.</p>
      {error && <div role="alert" className="rounded-lg bg-rose-500/15 p-3 text-xs text-rose-200">{error}</div>}
      <div className="flex flex-wrap justify-between gap-2"><button type="button" className={btnSecondaryCls} onClick={() => setDismissed(true)}>Skip for now</button><button type="button" disabled={busy || !bloodGroup || consent === null} onClick={() => void finish()} className={btnPrimaryCls}>{busy ? 'Saving…' : consent ? 'Agree and complete' : 'Save and decline'}</button></div>
    </GlassCard>
  </div>;
}
