import React, { useEffect, useState } from 'react';
import { Building2, Plus, Trash2, UserPlus } from 'lucide-react';
import { PERMISSIONS, ROLES } from '@yrc/shared';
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

const UNIVERSITY_DEPARTMENTS = [
  'Department of Commerce',
  'Department of Professional Accounting & Finance',
  'Department of Economics',
  'Department of Management',
  'Department of Professional Management Studies',
  'Department of Psychology',
  'Department of Media Studies',
  'Department of English',
  'Department of Social Sciences and Languages',
  'Department of Life Sciences',
  'Department of Forensic Science',
  'Department of Physical Sciences',
  'Department of Computer Applications',
  'Department of Computational Studies',
  'Department of Law',
];

function departmentKey(name: string) {
  return name.trim().replace(/^department\s+of\s+/i, '').toLocaleLowerCase();
}

export function DepartmentsPage() {
  const { user, hasPermission } = useAuth();
  const [departments, setDepartments] = useState<any[]>([]);
  const [selectedDept, setSelectedDept] = useState<any | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newDept, setNewDept] = useState({ code: '', name: '', description: '' });
  const [assignForm, setAssignForm] = useState({
    email: '',
    fullName: '',
    password: '',
    roleCode: 'DEPARTMENT_LEADER',
  });

  const displayedDepartments = [
    ...UNIVERSITY_DEPARTMENTS.map((name, index) => {
      const record = departments.find((department) => departmentKey(department.name) === departmentKey(name));
      return record ?? { id: `directory-${index}`, name, directoryOnly: true };
    }),
    ...departments.filter(
      (department) => !UNIVERSITY_DEPARTMENTS.some((name) => departmentKey(name) === departmentKey(department.name)),
    ),
  ];

  const load = () => {
    api.get<any[]>('/departments').then(setDepartments);
  };

  useEffect(() => {
    load();
  }, []);

  const openDetail = async (id: string) => {
    setError(null);
    try {
      const detail = await api.get(`/departments/${id}`);
      setSelectedDept(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to view department details.');
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await api.post('/departments', newDept);
      setCreateOpen(false);
      setNewDept({ code: '', name: '', description: '' });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to create department.');
    }
  };

  const handleAssignRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDept) return;
    setError(null);
    try {
      await api.post(`/departments/${selectedDept.department.id}/assignments`, assignForm);
      setAssignOpen(false);
      setAssignForm({ email: '', fullName: '', password: '', roleCode: 'DEPARTMENT_LEADER' });
      openDetail(selectedDept.department.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to assign leadership role.');
    }
  };

  const handleRevoke = async (assignmentId: string) => {
    if (!selectedDept) return;
    await api.delete(`/departments/${selectedDept.department.id}/assignments/${assignmentId}`);
    openDetail(selectedDept.department.id);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Department Directory"
        subtitle="Manage Kristu Jayanti University departments, administrators, leaders, and joint secretaries"
        actions={
          hasPermission(PERMISSIONS.DEPARTMENTS_CREATE_EDIT) && (
            <button type="button" onClick={() => setCreateOpen(true)} className={btnPrimaryCls}>
              <Plus className="w-4 h-4" /> New Department
            </button>
          )
        }
      />

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {displayedDepartments.map((d) => (
          <GlassCard key={d.id} className="flex flex-col justify-between gap-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-[#C8102E]/15 text-[#FB7185] border border-[#C8102E]/30">
                    <Building2 className="w-4 h-4" />
                  </div>
                  <div>
                    {d.code ? (
                      <span className="font-mono text-[11px] text-amber-300">{d.code}</span>
                    ) : (
                      <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">University department</span>
                    )}
                    <h3 className="font-display font-bold text-white text-base">{d.name}</h3>
                  </div>
                </div>
                {d.directoryOnly ? (
                  <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-1 text-[10px] text-zinc-400">Directory</span>
                ) : (
                  <StatusBadge status={d.status} />
                )}
              </div>
              {d.description && <p className="text-xs text-zinc-400 mt-3">{d.description}</p>}
            </div>

            {d.directoryOnly ? (
              <p className="text-[11px] text-zinc-500 pt-2 border-t border-white/10">
                University directory listing
              </p>
            ) : d.total_volunteers !== undefined ? (
              <div className="pt-3 border-t border-white/10 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  <div className="rounded-xl bg-white/[0.03] p-2">
                    <p className="text-zinc-500">Volunteers</p>
                    <p className="font-bold text-white text-sm mt-0.5">{d.active_volunteers}</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-2">
                    <p className="text-zinc-500">Attended</p>
                    <p className="font-bold text-white text-sm mt-0.5">{d.total_attendances}</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-2">
                    <p className="text-zinc-500">Eligible</p>
                    <p className="font-bold text-emerald-400 text-sm mt-0.5">{d.eligible_count}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => openDetail(d.id)}
                  className={`${btnSecondaryCls} w-full py-2 text-xs`}
                >
                  View Leadership & Activity History
                </button>
              </div>
            ) : (
              <p className="text-[11px] text-zinc-500 pt-2 border-t border-white/10">
                Institutional directory listing (private records scoped to assigned department)
              </p>
            )}
          </GlassCard>
        ))}
      </div>

      {/* Create Department Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create KJU Department">
        <form onSubmit={handleCreateDept} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Department Code *</label>
            <input
              required
              value={newDept.code}
              onChange={(e) => setNewDept({ ...newDept, code: e.target.value.toUpperCase() })}
              placeholder="e.g. PSYCH"
              className={`${inputCls} font-mono uppercase`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Department Name *</label>
            <input
              required
              value={newDept.name}
              onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
              placeholder="e.g. Psychology"
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1">Description</label>
            <textarea
              rows={3}
              value={newDept.description}
              onChange={(e) => setNewDept({ ...newDept, description: e.target.value })}
              className={inputCls}
            />
          </div>
          <button type="submit" className={`${btnPrimaryCls} w-full`}>
            Create Department
          </button>
        </form>
      </Modal>

      {/* Department Details & Leadership Modal */}
      <Modal
        open={Boolean(selectedDept)}
        onClose={() => setSelectedDept(null)}
        title={selectedDept ? `${selectedDept.department.name} — Governance` : ''}
        maxWidth="max-w-2xl"
      >
        {selectedDept && (
          <div className="space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Department Leadership & Staff</h3>
              {(hasPermission(PERMISSIONS.DEPARTMENTS_CREATE_EDIT) ||
                hasPermission(PERMISSIONS.DEPARTMENTS_MANAGE_ASSIGNED)) && (
                <button
                  type="button"
                  onClick={() => setAssignOpen(true)}
                  className={`${btnPrimaryCls} py-1.5 px-3 text-xs`}
                >
                  <UserPlus className="w-3.5 h-3.5" /> Assign Leader / Coordinator
                </button>
              )}
            </div>

            <div className="space-y-2">
              {selectedDept.assignments.length === 0 ? (
                <p className="text-xs text-zinc-500">No leaders or administrators assigned yet.</p>
              ) : (
                selectedDept.assignments.map((a: any) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between rounded-xl p-3 bg-white/[0.04] border border-white/10"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">{a.full_name}</p>
                      <p className="text-xs text-zinc-400">
                        {a.email} • <span className="text-amber-300">{a.role_name}</span>
                      </p>
                    </div>
                    {(user?.role === ROLES.SUPER_ADMIN || a.role_code !== ROLES.DEPARTMENT_ADMIN) &&
                      (hasPermission(PERMISSIONS.DEPARTMENTS_CREATE_EDIT) ||
                        hasPermission(PERMISSIONS.DEPARTMENTS_MANAGE_ASSIGNED)) && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(a.id)}
                          className="p-2 rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10"
                          title="Revoke assignment"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                  </div>
                ))
              )}
            </div>

            <div>
              <h3 className="text-sm font-bold text-white mb-2">Departmental Activity History</h3>
              <div className="space-y-2 max-h-60 overflow-y-auto">
                {selectedDept.activityHistory.length === 0 ? (
                  <p className="text-xs text-zinc-500">No departmental events recorded yet.</p>
                ) : (
                  selectedDept.activityHistory.map((ev: any) => (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between rounded-xl p-2.5 bg-white/[0.03] text-xs"
                    >
                      <div>
                        <p className="font-medium text-white">{ev.title}</p>
                        <p className="text-zinc-400">
                          {ev.category_name} • {new Date(ev.event_date).toLocaleDateString()}
                        </p>
                      </div>
                      <StatusBadge status={ev.status} />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Assign Leadership Role Modal */}
      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Department Role">
        <form onSubmit={handleAssignRole} className="space-y-3">
          <div>
            <label className="block text-xs text-zinc-300 mb-1">Role *</label>
            <select
              value={assignForm.roleCode}
              onChange={(e) => setAssignForm({ ...assignForm, roleCode: e.target.value })}
              className={inputCls}
            >
              {user?.role === ROLES.SUPER_ADMIN && (
                <option value="DEPARTMENT_ADMIN" className="bg-zinc-900">Department Admin</option>
              )}
              <option value="DEPARTMENT_LEADER" className="bg-zinc-900">Department Leader</option>
              <option value="JOINT_SECRETARY" className="bg-zinc-900">Joint Secretary</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-zinc-300 mb-1">Email *</label>
            <input
              type="email"
              required
              value={assignForm.email}
              onChange={(e) => setAssignForm({ ...assignForm, email: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-300 mb-1">Full Name (if new account)</label>
            <input
              value={assignForm.fullName}
              onChange={(e) => setAssignForm({ ...assignForm, fullName: e.target.value })}
              className={inputCls}
            />
          </div>
          <div>
            <label className="block text-xs text-zinc-300 mb-1">Initial Password (if new account)</label>
            <input
              type="password"
              value={assignForm.password}
              onChange={(e) => setAssignForm({ ...assignForm, password: e.target.value })}
              className={inputCls}
            />
          </div>
          <button type="submit" className={`${btnPrimaryCls} w-full`}>
            Confirm Assignment
          </button>
        </form>
      </Modal>
    </div>
  );
}
