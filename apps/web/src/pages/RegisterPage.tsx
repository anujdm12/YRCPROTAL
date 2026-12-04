import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ShieldAlert, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import { AmbientBackground, YrcLogo, btnPrimaryCls, inputCls } from '../components/ui/GlassUI';
import { DepartmentPicker } from '../components/ui/DepartmentPicker';
import { SearchablePicker } from '../components/ui/SearchablePicker';

interface RegOptions {
  allowSelfRegistration: boolean;
  departments: Array<{ id: string; code: string; name: string }>;
  batches: Array<{ id: string; batch_code: string; name: string; current_semester_label: string | null }>;
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [options, setOptions] = useState<RegOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    registrationNumber: '',
    departmentId: '',
    course: '',
    batchId: '',
    email: '',
    mobileNumber: '',
    gender: 'PREFER_NOT_TO_SAY',
    password: '',
  });

  useEffect(() => {
    api
      .get<RegOptions>('/auth/registration-options')
      .then((data) => {
        setOptions(data);
        setForm((f) => ({
          ...f,
          departmentId: data.departments[0]?.id ?? '',
          batchId: data.batches[0]?.id ?? '',
        }));
      })
      .catch(() => setError('Unable to load KJU departments and academic batches.'));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await register(form);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-stage min-h-screen flex items-center justify-center p-4 py-10">
      <AmbientBackground />
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="auth-card w-full max-w-3xl glass-mirror rounded-3xl p-6 sm:p-9"
      >
        <div className="flex items-center gap-3 mb-6">
          <YrcLogo size={44} />
          <div className="border-l border-white/10 pl-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#FB7185]">
              Youth Red Cross · KJU Bengaluru
            </p>
            <h1 className="text-2xl font-bold font-display text-white">
              YRC Volunteer Self-Registration
            </h1>
          </div>
        </div>

        {options && !options.allowSelfRegistration ? (
          <div className="rounded-xl bg-amber-500/15 border border-amber-500/30 p-4 text-sm text-amber-200">
            Volunteer self-registration is currently closed by the YRC Coordinator. Please contact your Department Administrator.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Full Name *</label>
                <input
                  required
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="As per KJU University ID"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">
                  University Registration No *
                </label>
                <input
                  required
                  value={form.registrationNumber}
                  onChange={(e) => setForm({ ...form, registrationNumber: e.target.value.toUpperCase() })}
                  placeholder="e.g. 26BCAA101"
                  className={`${inputCls} font-mono uppercase`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Department *</label>
                <DepartmentPicker
                  options={options?.departments ?? []}
                  value={form.departmentId}
                  onChange={(departmentId) => setForm({ ...form, departmentId })}
                  placeholder="Type a department or code"
                  ariaLabel="Department"
                  includeUniversityDirectory
                />
                <p className="mt-1.5 text-[10px] text-zinc-500">Open the list or type to search all university departments. Entries marked “Not configured in YRC” are not selectable yet.</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Course / Programme *</label>
                <input
                  required
                  value={form.course}
                  onChange={(e) => setForm({ ...form, course: e.target.value })}
                  placeholder="e.g. BCA / B.Com / BBA"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Academic Batch *</label>
                <SearchablePicker
                  options={(options?.batches ?? []).map((batch) => ({
                    id: batch.id,
                    label: batch.name,
                    detail: batch.current_semester_label ?? undefined,
                    keywords: `${batch.batch_code} ${batch.current_semester_label ?? ''}`,
                  }))}
                  value={form.batchId}
                  onChange={(batchId) => setForm({ ...form, batchId })}
                  placeholder="Type or choose an academic batch"
                  ariaLabel="Academic batch"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Gender</label>
                <select
                  value={form.gender}
                  onChange={(e) => setForm({ ...form, gender: e.target.value })}
                  className={inputCls}
                >
                  <option value="FEMALE" className="bg-zinc-900">Female</option>
                  <option value="MALE" className="bg-zinc-900">Male</option>
                  <option value="NON_BINARY" className="bg-zinc-900">Non-Binary</option>
                  <option value="PREFER_NOT_TO_SAY" className="bg-zinc-900">Prefer not to say</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Email *</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="student@kristujayanti.com"
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1">Mobile Number *</label>
                <input
                  required
                  value={form.mobileNumber}
                  onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                  placeholder="+91 98XXXXXXXX"
                  className={inputCls}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1">
                Account Password (min 8 characters) *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Create a strong password"
                className={inputCls}
              />
            </div>

            <button type="submit" disabled={submitting} className={`${btnPrimaryCls} w-full`}>
              <UserPlus className="w-4 h-4" />
              {submitting ? 'Creating Volunteer Pass...' : 'Complete YRC Volunteer Registration'}
            </button>
          </form>
        )}

        <div className="mt-6 pt-5 border-t border-white/10 text-center text-xs text-zinc-400">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-[#FB7185] hover:underline">
            Return to Sign In
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
