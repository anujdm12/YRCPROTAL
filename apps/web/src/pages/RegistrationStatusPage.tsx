import React, { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { AmbientBackground, GlassCard, PageHeader, StatusBadge, btnPrimaryCls, inputCls } from '../components/ui/GlassUI';

interface ApplicationStatus {
  status: string;
  submitted_at: string;
  department_name: string;
}

export function RegistrationStatusPage() {
  const formId = useId();
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [email, setEmail] = useState('');
  const [application, setApplication] = useState<ApplicationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    const id = ++requestId.current;
    const submittedReg = registrationNumber.trim();
    const submittedEmail = email.trim();
    setError(null);
    setLoading(true);
    try {
      const result = await api.post<ApplicationStatus>('/auth/registration-status', { registrationNumber: submittedReg, email: submittedEmail });
      if (id === requestId.current && submittedReg === registrationNumber.trim() && submittedEmail === email.trim()) setApplication(result);
    } catch (err) {
      if (id === requestId.current && submittedReg === registrationNumber.trim() && submittedEmail === email.trim()) setError(err instanceof ApiError ? err.message : 'Unable to look up your application.');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  };

  return (
    <div className="auth-stage min-h-screen flex items-center justify-center p-4 py-10">
      <AmbientBackground />
      <GlassCard mirror className="relative w-full max-w-xl space-y-5 p-6 sm:p-9">
        <PageHeader title="Track your application" subtitle="Enter the registration number and email used on your YRC volunteer application." />
        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label htmlFor={`${formId}-registration-number`} className="mb-1 block text-xs font-medium text-zinc-300">University registration number</label>
            <input id={`${formId}-registration-number`} required value={registrationNumber} onChange={(event) => { requestId.current += 1; setRegistrationNumber(event.target.value); setApplication(null); setError(null); }} className={`${inputCls} font-mono`} />
          </div>
          <div>
            <label htmlFor={`${formId}-email`} className="mb-1 block text-xs font-medium text-zinc-300">KJU email</label>
            <input id={`${formId}-email`} required type="email" value={email} onChange={(event) => { requestId.current += 1; setEmail(event.target.value); setApplication(null); setError(null); }} className={inputCls} />
          </div>
          <button disabled={loading} className={`${btnPrimaryCls} w-full`} type="submit">
            {loading ? 'Checking…' : 'View application status'}
          </button>
        </form>

        {error && <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">{error}</p>}
        {application && (
          <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm">
            <div className="flex items-center justify-between gap-3">
              <span className="font-medium text-white">Application status</span>
              <StatusBadge status={application.status === 'PENDING_APPROVAL' ? 'PENDING' : application.status} />
            </div>
            <p className="mt-2 text-zinc-300">Department: {application.department_name}</p>
            <p className="mt-1 text-xs text-zinc-500">Submitted {new Date(application.submitted_at).toLocaleString()}</p>
            {application.status === 'REJECTED' && <p className="mt-3 rounded-lg bg-rose-500/10 p-3 text-xs text-rose-200">Your application was not approved. Contact a YRC administrator for more information.</p>}
            {application.status === 'APPROVED' && <p className="mt-3 text-xs text-emerald-200">Your volunteer account is active. You can now sign in.</p>}
          </div>
        )}

        <div className="border-t border-white/10 pt-4 text-center text-xs text-zinc-400">
          <Link to="/register" className="text-amber-300 hover:underline">New application</Link>
          {' · '}
          <Link to="/login" className="text-amber-300 hover:underline">Volunteer sign in</Link>
        </div>
      </GlassCard>
    </div>
  );
}
