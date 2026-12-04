import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, ShieldCheck, UserX } from 'lucide-react';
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
import { DepartmentPicker } from '../components/ui/DepartmentPicker';

export function UsersPage() {
  const [users, setUsers] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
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
    </div>
  );
}
