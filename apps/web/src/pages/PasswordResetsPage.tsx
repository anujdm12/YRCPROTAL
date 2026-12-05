import React, { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Search } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { GlassCard, Modal, PageHeader, StatusBadge, btnPrimaryCls, btnSecondaryCls, inputCls } from '../components/ui/GlassUI';
import { useAuth } from '../context/AuthContext';

interface ResetTarget {
  id: string;
  full_name: string;
  email: string;
  status: string;
  role_name: string;
  departments: string;
}

export function PasswordResetsPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<ResetTarget[]>([]);
  const [search, setSearch] = useState('');
  const [target, setTarget] = useState<ResetTarget | null>(null);
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const resetRequestRef = useRef(0);

  useEffect(() => {
    api.get<ResetTarget[]>('/password-resets').then(setUsers).catch((err) => {
      setError(err instanceof ApiError ? err.message : 'Could not load accounts.');
    });
  }, []);

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return users;
    return users.filter((user) => `${user.full_name} ${user.email} ${user.role_name} ${user.departments}`.toLowerCase().includes(query));
  }, [search, users]);

  const closeModal = () => {
    resetRequestRef.current += 1;
    setPending(false);
    setTarget(null);
    setPassword('');
    setConfirmation('');
    setError(null);
  };

  const submitReset = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const requestId = ++resetRequestRef.current;
    const resetTarget = target;
    if (!resetTarget) return;
    setPending(true);
    setError(null);
    if (password !== confirmation) {
      setError('Passwords do not match.');
      setPending(false);
      return;
    }
    try {
      await api.post(`/password-resets/${resetTarget.id}`, { password });
      if (requestId === resetRequestRef.current) {
        setSuccess(`Password reset for ${resetTarget.full_name}. Share the temporary password securely.`);
        closeModal();
      }
    } catch (err) {
      if (requestId === resetRequestRef.current) setError(err instanceof ApiError ? err.message : 'Could not reset this password.');
    } finally {
      if (requestId === resetRequestRef.current) setPending(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Password Resets" subtitle="Set temporary passwords for YRC accounts. Existing sessions are signed out after a reset." />
      {error && !target && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">{error}</div>}
      {success && <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 text-xs text-emerald-200">{success}</div>}
      <GlassCard className="overflow-hidden p-0">
        <div className="border-b border-white/[.07] p-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-3 h-4 w-4 text-zinc-500" />
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email, role, department" className={`${inputCls} pl-10`} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10">
              <tr><th className="px-4 py-3">Account</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Department</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Action</th></tr>
            </thead>
            <tbody className="divide-y divide-white/[.06]">
              {filteredUsers.map((user) => (
                <tr key={user.id} className="hover:bg-white/[.03]">
                  <td className="px-4 py-3"><p className="font-medium text-white">{user.full_name}</p><p className="text-zinc-400">{user.email}</p></td>
                  <td className="px-4 py-3 text-amber-300">{user.role_name}</td>
                  <td className="px-4 py-3 text-zinc-300">{user.departments || 'University-wide'}</td>
                  <td className="px-4 py-3"><StatusBadge status={user.status} /></td>
                  <td className="px-4 py-3 text-right"><button type="button" disabled={user.id === currentUser?.id} onClick={() => { setTarget(user); setError(null); setSuccess(null); }} className={`${btnSecondaryCls} py-1 px-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40`} title={user.id === currentUser?.id ? 'Use Profile to change your own password' : 'Set a temporary password'}><KeyRound className="h-3 w-3" /> {user.id === currentUser?.id ? 'Your account' : 'Reset Password'}</button></td>
                </tr>
              ))}
              {filteredUsers.length === 0 && <tr><td colSpan={5} className="px-4 py-8 text-center text-zinc-500">No accounts match your search.</td></tr>}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <Modal open={!!target} onClose={() => { if (!pending) closeModal(); }} title={`Reset password${target ? ` for ${target.full_name}` : ''}`}>
        <form onSubmit={submitReset} className="space-y-3">
          <p className="text-xs text-zinc-400">Choose a temporary password and share it with the account holder securely.</p>
          {error && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">{error}</div>}
          <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="Temporary password (min 8 chars)" value={password} disabled={pending} onChange={(event) => setPassword(event.target.value)} className={inputCls} />
          <input type="password" required minLength={8} maxLength={128} autoComplete="new-password" placeholder="Confirm temporary password" value={confirmation} disabled={pending} onChange={(event) => setConfirmation(event.target.value)} className={inputCls} />
          <button type="submit" disabled={pending} className={`${btnPrimaryCls} w-full`}>{pending ? 'Resetting password?' : 'Set Temporary Password'}</button>
        </form>
      </Modal>
    </div>
  );
}
