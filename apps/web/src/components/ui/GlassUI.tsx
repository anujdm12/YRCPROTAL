import React from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';

export function KjuLogo({ size = 34, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="/branding/kju-flag-white.png"
      alt="Kristu Jayanti University"
      style={{ height: size, width: 'auto' }}
      className={`block object-contain shrink-0 ${className}`}
    />
  );
}

export function YrcLogo({ size = 40, className = '' }: { size?: number; className?: string }) {
  return (
    <img
      src="/branding/YRC.jpg"
      alt="Youth Red Cross, Kristu Jayanti University"
      style={{ height: size, width: size }}
      className={`block rounded-lg object-contain shrink-0 ${className}`}
    />
  );
}

export function AmbientBackground() {
  return (
    <div className="ambient-background pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <motion.div
        animate={{ opacity: [0.35, 0.52, 0.35], scale: [1, 1.06, 1] }}
        transition={{ duration: 14, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -top-40 -left-32 h-[540px] w-[540px] rounded-full bg-[#C8102E]/12 blur-[130px]"
      />
      <motion.div
        animate={{ opacity: [0.18, 0.3, 0.18], scale: [1, 1.08, 1] }}
        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut', delay: 2 }}
        className="absolute bottom-[-180px] right-[-120px] h-[500px] w-[500px] rounded-full bg-[#D97706]/8 blur-[140px]"
      />
      <div
        className="absolute inset-0 opacity-[0.03]"
        style={{
          backgroundImage:
            'radial-gradient(rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />
    </div>
  );
}

export function GlassCard({
  children,
  className = '',
  mirror = false,
}: {
  children: React.ReactNode;
  className?: string;
  mirror?: boolean;
}) {
  return (
    <div className={`${mirror ? 'glass-mirror' : 'glass-panel'} glass-card rounded-2xl p-5 ${className}`}>
      {children}
    </div>
  );
}

export function StatTile({
  label,
  value,
  sub,
  icon,
  accent = 'crimson',
}: {
  label: string;
  value: string | number;
  sub?: string;
  icon: React.ReactNode;
  accent?: 'crimson' | 'emerald' | 'amber' | 'zinc';
}) {
  const ringMap = {
    crimson: 'bg-[#C8102E]/15 text-[#FB7185] border-[#C8102E]/30',
    emerald: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    amber: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    zinc: 'bg-white/10 text-zinc-300 border-white/15',
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="glass-panel stat-tile rounded-2xl p-4 sm:p-5 flex items-start justify-between gap-4 hover:border-white/15 transition-colors"
    >
      <div>
        <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">{label}</p>
        <p className="mt-2 text-2xl sm:text-3xl font-bold font-display tracking-tight text-white">
          {value}
        </p>
        {sub && <p className="mt-1 text-xs text-zinc-400">{sub}</p>}
      </div>
      <div className={`p-2.5 rounded-xl border ${ringMap[accent]}`}>{icon}</div>
    </motion.div>
  );
}

export function StatusBadge({
  status,
}: {
  status: string;
}) {
  const normalized = status?.toUpperCase() ?? '';
  let cls = 'bg-zinc-800/80 text-zinc-300 border-zinc-700/60';
  if (['ELIGIBLE', 'ACTIVE', 'PUBLISHED', 'VERIFIED', 'PRESENT', 'APPROVED', 'COMPLETED'].includes(normalized)) {
    cls = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  } else if (['NOT_ELIGIBLE', 'SUSPENDED', 'REJECTED', 'REVOKED', 'CANCELLED', 'INACTIVE', 'DEACTIVATED'].includes(normalized)) {
    cls = 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  } else if (['PENDING', 'DRAFT', 'UPCOMING', 'EXCUSED'].includes(normalized)) {
    cls = 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold tracking-wide border ${cls}`}>
      {status.replace(/_/g, ' ')}
    </span>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="page-header flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6 sm:mb-8">
      <div className="min-w-0">
        <p className="page-eyebrow text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.2em] text-[#FB7185]">
          <span className="page-eyebrow-dot" aria-hidden="true" /> Kristu Jayanti University · Bengaluru
        </p>
        <h1 className="text-2xl sm:text-3xl font-bold font-display text-white tracking-tight mt-1">
          {title}
        </h1>
        <p className="text-sm text-zinc-400 mt-1.5 max-w-2xl leading-relaxed">{subtitle}</p>
      </div>
      {actions && <div className="page-actions flex flex-wrap items-center gap-2.5">{actions}</div>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 m-0 open:flex h-full w-full max-h-none max-w-none items-center justify-center overflow-visible bg-transparent p-4 text-inherit backdrop:bg-black/75 backdrop:backdrop-blur-sm"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className={`relative w-full ${maxWidth} glass-mirror modal-surface rounded-2xl p-5 sm:p-6 max-h-[90vh] overflow-y-auto`}
      >
        <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/10">
          <h2 id={titleId} className="text-lg font-bold font-display text-white">{title}</h2>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </motion.div>
    </dialog>
  );
}

export function DepartmentBarChart({
  items,
}: {
  items: Array<{ label: string; value: number; secondary?: number }>;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-zinc-500 py-6 text-center">No departmental data recorded yet.</p>;
  }
  const maxVal = Math.max(1, ...items.map((i) => i.value));
  return (
    <div className="space-y-3">
      {items.map((item) => {
        const pct = Math.round((item.value / maxVal) * 100);
        const secPct = item.secondary !== undefined ? Math.round((item.secondary / maxVal) * 100) : null;
        return (
          <div key={item.label} className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-medium text-zinc-200 truncate pr-2">{item.label}</span>
              <span className="font-mono text-zinc-400">
                {item.value}
                {item.secondary !== undefined ? ` (${item.secondary} eligible)` : ''}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-white/[0.06] overflow-hidden relative">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${pct}%` }}
                transition={{ duration: 0.55 }}
                className="h-full rounded-full bg-gradient-to-r from-[#880D1E] to-[#C8102E]"
              />
              {secPct !== null && (
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${secPct}%` }}
                  transition={{ duration: 0.65 }}
                  className="absolute inset-y-0 left-0 rounded-full bg-emerald-400/80"
                />
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export const inputCls =
  'w-full rounded-xl bg-black/40 border border-white/10 px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#C8102E] focus:ring-1 focus:ring-[#C8102E]/60 transition-all';
export const btnPrimaryCls =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C8102E] to-[#A60D24] hover:from-[#E11D48] hover:to-[#C8102E] text-white font-semibold text-sm px-4 py-2.5 shadow-[0_6px_20px_-6px_rgba(200,16,46,0.7)] transition-all disabled:opacity-50 cursor-pointer';
export const btnSecondaryCls =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-zinc-100 font-medium text-sm px-4 py-2.5 transition-all disabled:opacity-50 cursor-pointer';
