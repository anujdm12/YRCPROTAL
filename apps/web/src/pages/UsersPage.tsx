import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import {
  GlassCard,
  Modal,
  PageHeader,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/ui/GlassUI';
import { DepartmentPicker } from '../components/ui/DepartmentPicker';

export function UsersPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    email: '',
    fullName: '',
    password: '',
    roleCode: 'DEPARTMENT_ADMIN',
    departmentId: '',
  });

  const load = () => {
    api.get<{ users: any[] }>('/users').then((d) => setUsers(d.users));
  };

  useEffect(() => {
    load();
    api.get<any[]>('/departments').then((depts) => {
      setDepartments(depts);
      setForm((f) => ({ ...f, departmentId: depts[0]?.id ?? '' }));
    });
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/users', {
        ...form,
        departmentId: form.roleCode === 'SUPER_ADMIN' ? null : form.departmentId,
      });
      setCreateOpen(false);
      setForm({ ...form, email: '', fullName: '', password: '' });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create account.');
    }
  };

  const toggleStatus = async (u: any) => {
    const next = u.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    await api.patch(`/users/${u.id}`, { status: next });
    load();
  };

  const revokeSessions = async (u: any) => {
    await api.patch(`/users/${u.id}`, { invalidateSessions: true });
    load();
  };

  const permanentlyDeleteUser = async () => {
    if (!deleteTarget || deleteConfirmation.trim().toLowerCase() !== deleteTarget.email.toLowerCase()) return;
    setError(null);
    setDeleting(true);
    try {
      await api.delete(`/users/${deleteTarget.id}`);
      setDeleteTarget(null);
      setDeleteConfirmation('');
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to permanently delete this account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="User & Role Governance"
        subtitle="Create, suspend, and manage institutional YRC user accounts and session security"
        actions={
          <button type="button" onClick={() => setCreateOpen(true)} className={btnPrimaryCls}>
            <Plus className="w-4 h-4" /> Create Staff / Leader Account
          </button>
        }
      />

      {error && <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">{error}</div>}

      <GlassCard className="overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-white/[0.04] text-zinc-400 uppercase tracking-wider border-b border-white/10">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Department Scope</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Login</th>
                <th className="px-4 py-3 text-right">Security</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-white/[0.03]">
                  <td className="px-4 py-3">
                    <p className="font-medium text-white">{u.full_name}</p>
                    <p className="text-zinc-400">{u.email}</p>
                  </td>
                  <td className="px-4 py-3 text-amber-300 font-medium">{u.role_name}</td>
                  <td className="px-4 py-3 text-zinc-300">
                    {u.role_code === 'SUPER_ADMIN'
                      ? 'University-Wide'
                      : u.departments?.map((d: any) => d.departmentName).join(', ') || '—'}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={u.status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-500">
                    {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => revokeSessions(u)}
                      className={`${btnSecondaryCls} py-1 px-2.5 text-xs`}
                      title="Force Session Invalidation"
                    >
                      <KeyRound className="w-3 h-3" /> Revoke
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleStatus(u)}
                      className={`${btnSecondaryCls} py-1 px-2.5 text-xs`}
                    >
                      {u.status === 'ACTIVE' ? (
                        <>
                          <UserX className="w-3 h-3 text-rose-400" /> Suspend
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-3 h-3 text-emerald-400" /> Activate
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setDeleteTarget(u);
                        setDeleteConfirmation('');
                      }}
                      disabled={u.id === currentUser?.id || u.role_code === 'VOLUNTEER'}
                      className={`${btnSecondaryCls} py-1 px-2.5 text-xs text-rose-300 disabled:cursor-not-allowed disabled:opacity-40`}
                      title={u.id === currentUser?.id
                        ? 'You cannot permanently delete your own account.'
                        : u.role_code === 'VOLUNTEER'
                          ? 'Volunteer profile and history must be retained.'
                          : 'Permanently delete this staff account'}
                    >
                      <Trash2 className="w-3 h-3" /> Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </GlassCard>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Institutional Account">
        <form onSubmit={handleCreate} className="space-y-3">
          <input required placeholder="Full Name *" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} />
          <input type="email" required placeholder="Institutional Email *" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} />
          <select value={form.roleCode} onChange={(e) => setForm({ ...form, roleCode: e.target.value })} className={inputCls}>
            <option value="DEPARTMENT_ADMIN" className="bg-zinc-900">Department Admin</option>
            <option value="DEPARTMENT_LEADER" className="bg-zinc-900">Department Leader</option>
            <option value="JOINT_SECRETARY" className="bg-zinc-900">Joint Secretary</option>
            <option value="SUPER_ADMIN" className="bg-zinc-900">Super Admin</option>
          </select>
          {form.roleCode !== 'SUPER_ADMIN' && (
            <DepartmentPicker options={departments} value={form.departmentId} onChange={(departmentId) => setForm({ ...form, departmentId })} placeholder="Type a department" ariaLabel="Account department" />
          )}
          <input type="password" required minLength={8} placeholder="Password (min 8 chars) *" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputCls} />
          <button type="submit" className={`${btnPrimaryCls} w-full`}>Create Account</button>
        </form>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (deleting) return;
          setDeleteTarget(null);
          setDeleteConfirmation('');
        }}
        title="Permanently Delete Account"
      >
        {deleteTarget && (
          <div className="space-y-4">
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-100">
              <p className="font-semibold">This action cannot be undone.</p>
              <p className="mt-1 text-xs text-rose-100/80">
                The account for {deleteTarget.full_name} ({deleteTarget.email}) will be permanently removed. Accounts linked to retained institutional records will be blocked; volunteer accounts stay protected.
              </p>
            </div>
            <label className="block text-xs font-medium text-zinc-300">
              Type <span className="font-mono text-white">{deleteTarget.email}</span> to confirm
              <input
                autoComplete="off"
                value={deleteConfirmation}
                onChange={(event) => setDeleteConfirmation(event.target.value)}
                className={`${inputCls} mt-2`}
                placeholder={deleteTarget.email}
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteConfirmation('');
                }}
                className={btnSecondaryCls}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting || deleteConfirmation.trim().toLowerCase() !== deleteTarget.email.toLowerCase()}
                onClick={() => void permanentlyDeleteUser()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
                {deleting ? 'Deleting…' : 'Permanently Delete'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
