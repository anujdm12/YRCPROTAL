import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Lock, Mail, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/api';
import { AmbientBackground, YrcEmblem, btnPrimaryCls, inputCls } from '../components/ui/GlassUI';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <AmbientBackground />
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md glass-mirror rounded-3xl p-7 sm:p-8"
      >
        <div className="flex items-center gap-3 mb-6">
          <YrcEmblem size={44} />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#FB7185]">
              Kristu Jayanti University (KJU), Bengaluru
            </p>
            <h1 className="text-2xl font-bold font-display text-white">YRC SYS 2.0</h1>
          </div>
        </div>

        <p className="text-sm text-zinc-400 mb-6">
          Sign in to access the Youth Red Cross institutional management portal.
        </p>

        {error && (
          <div className="mb-4 rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">Institutional Email</label>
            <div className="relative">
              <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@kristujayanti.com"
                className={`${inputCls} pl-10`}
              />
            </div>
          </div>

          <div>
            <div className="flex justify-between items-center mb-1.5">
              <label className="text-xs font-medium text-zinc-300">Password</label>
              <Link to="/forgot-password" className="text-xs text-[#FB7185] hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className={`${inputCls} pl-10`}
              />
            </div>
          </div>

          <button type="submit" disabled={submitting} className={`${btnPrimaryCls} w-full mt-2`}>
            {submitting ? 'Authenticating...' : 'Sign In'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-white/10 flex items-center justify-between text-xs text-zinc-400">
          <span>New KJU YRC volunteer?</span>
          <Link to="/register" className="font-semibold text-amber-300 hover:text-amber-200">
            Volunteer Self-Registration →
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
