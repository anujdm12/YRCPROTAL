import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import { AmbientBackground, YrcLogo, btnPrimaryCls, inputCls } from '../components/ui/GlassUI';

export function ForgotPasswordPage() {
  const [mode, setMode] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      const res = await api.post<{ devResetToken?: string }>('/auth/forgot-password', { email });
      setMessage(
        res?.devResetToken
          ? `Recovery token issued (dev mode): ${res.devResetToken}`
          : 'If an active KJU YRC account exists for this email, recovery instructions have been issued.',
      );
      if (res?.devResetToken) {
        setToken(res.devResetToken);
        setMode('reset');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setLoading(true);
    try {
      await api.post('/auth/reset-password', { token, newPassword });
      setMessage('Password updated successfully. You may now sign in.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <AmbientBackground />
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md glass-mirror rounded-3xl p-7"
      >
        <div className="flex items-center gap-3 mb-5">
          <YrcLogo size={44} />
          <div className="border-l border-white/10 pl-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#FB7185]">
              KJU YRC Security
            </p>
            <h1 className="text-xl font-bold font-display text-white">Password Recovery</h1>
          </div>
        </div>

        <div className="flex gap-2 mb-5 p-1 rounded-xl bg-black/40 border border-white/10">
          <button
            type="button"
            onClick={() => setMode('request')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
              mode === 'request' ? 'bg-[#C8102E] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            1. Request Token
          </button>
          <button
            type="button"
            onClick={() => setMode('reset')}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
              mode === 'reset' ? 'bg-[#C8102E] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            2. Apply Reset
          </button>
        </div>

        {message && (
          <div className="mb-4 rounded-xl bg-emerald-500/15 border border-emerald-500/30 p-3 text-xs text-emerald-200 flex items-start gap-2 break-all">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{message}</span>
          </div>
        )}
        {error && (
          <div className="mb-4 rounded-xl bg-rose-500/15 border border-rose-500/30 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {mode === 'request' ? (
          <form onSubmit={handleRequest} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Registered Email</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={`${inputCls} pl-10`}
                />
              </div>
            </div>
            <button type="submit" disabled={loading} className={`${btnPrimaryCls} w-full`}>
              {loading ? 'Issuing...' : 'Issue Recovery Token'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Recovery Token</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-zinc-500 absolute left-3.5 top-3" />
                <input
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className={`${inputCls} pl-10 font-mono text-xs`}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className={inputCls}
              />
            </div>
            <button type="submit" disabled={loading} className={`${btnPrimaryCls} w-full`}>
              {loading ? 'Resetting...' : 'Update Password'}
            </button>
          </form>
        )}

        <div className="mt-6 pt-4 border-t border-white/10 text-center text-xs">
          <Link to="/login" className="text-[#FB7185] hover:underline">
            ← Back to Sign In
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
