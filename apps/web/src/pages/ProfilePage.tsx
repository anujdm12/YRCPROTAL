import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { KeyRound, Save, UserCircle2 } from 'lucide-react';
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
  const [mobileNumber, setMobileNumber] = useState(volunteerProfile?.mobile_number ?? '');
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      await api.patch('/auth/profile', {
        fullName,
        ...(volunteerProfile ? { mobileNumber } : {}),
      });
      await refreshUser();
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
                <input required value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputCls} />
              </div>
              {volunteerProfile && (
                <div>
                  <label className="block text-xs text-zinc-300 mb-1">Mobile Number</label>
                  <input required value={mobileNumber} onChange={(e) => setMobileNumber(e.target.value)} className={inputCls} />
                </div>
              )}
            </div>
            <button type="submit" className={btnPrimaryCls}>
              <Save className="w-4 h-4" /> Save Profile Changes
            </button>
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

        {volunteerProfile && (
          <GlassCard mirror className="flex flex-col items-center justify-center text-center space-y-3">
            <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300">
              Kristu Jayanti University (KJU)
            </p>
            <h3 className="font-display font-bold text-white">Official YRC QR ID Pass</h3>
            <div className="p-4 rounded-2xl bg-white shadow-xl">
              <QRCodeSVG value={volunteerProfile.qr_token} size={170} />
            </div>
            <p className="font-mono font-bold text-base text-white">
              {volunteerProfile.registration_number}
            </p>
            <p className="text-xs text-zinc-300">
              {volunteerProfile.department_name} • {volunteerProfile.batch_code} Batch
            </p>
            <p className="text-[11px] font-mono text-zinc-500 break-all">{volunteerProfile.qr_token}</p>
          </GlassCard>
        )}
      </div>
    </div>
  );
}
