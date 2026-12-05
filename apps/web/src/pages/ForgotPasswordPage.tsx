import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { AmbientBackground, GlassCard, PageHeader, btnSecondaryCls } from '../components/ui/GlassUI';

export function ForgotPasswordPage() {
  return (
    <div className="auth-stage min-h-screen flex items-center justify-center p-4 py-10">
      <AmbientBackground />
      <GlassCard mirror className="relative w-full max-w-lg space-y-5 p-6 sm:p-9">
        <PageHeader title="Password reset" subtitle="For account security, a YRC administrator must reset your password." />
        <div className="flex items-start gap-3 rounded-xl border border-amber-300/20 bg-amber-300/[.06] p-4 text-sm text-amber-100">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-300" />
          <p>Contact a YRC administrator and provide your registered email. An administrator can set a temporary password and invalidate existing sessions.</p>
        </div>
        <p className="text-xs text-zinc-400">After the reset, sign in with the new password and change it from your profile.</p>
        <div className="flex justify-center">
          <Link to="/login" className={btnSecondaryCls}>Back to sign in</Link>
        </div>
      </GlassCard>
    </div>
  );
}
