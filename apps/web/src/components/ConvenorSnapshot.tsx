import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, UsersRound } from 'lucide-react';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { GlassCard } from './ui/GlassUI';

export function ConvenorSnapshot() {
  const { user, hasPermission } = useAuth();
  const [people, setPeople] = useState<Array<{ id: string; name: string; role: string; department: string }>>([]);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [hasPartialResults, setHasPartialResults] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const canRead = hasPermission(PERMISSIONS.DEPARTMENTS_VIEW_ALL)
    || hasPermission(PERMISSIONS.DEPARTMENTS_MANAGE_ASSIGNED)
    || hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_DEPT);
  const superAdmin = user?.role === ROLES.SUPER_ADMIN;

  useEffect(() => {
    let active = true;
    setLoaded(false);
    setLoadError(null);
    setHasPartialResults(false);
    setPeople([]);
    if (!canRead) { setLoaded(true); return () => { active = false; }; }

    const load = async () => {
      try {
        const departments = await api.get<any[]>('/departments');
        const scope = superAdmin ? departments : departments.filter((d) => d.isAssignedScope);
        const results = await Promise.allSettled(scope.map((d) => api.get<any>(`/departments/${d.id}`)));
        const failures = results.filter((result) => result.status === 'rejected').length;
        if (active && failures === results.length && failures > 0) {
          setLoadError('Unable to load leadership assignments. Please retry.');
          return;
        }

        const seen = new Set<string>();
        const rows: Array<{ id: string; name: string; role: string; department: string }> = [];
        results.forEach((result, index) => {
          if (result.status !== 'fulfilled') return;
          for (const assignment of result.value.assignments ?? []) {
            if (!['DEPARTMENT_LEADER', 'JOINT_SECRETARY'].includes(assignment.role_code)) continue;
            const key = `${assignment.user_id}:${assignment.role_code}:${scope[index].id}`;
            if (seen.has(key)) continue;
            seen.add(key);
            rows.push({ id: key, name: assignment.full_name, role: assignment.role_name, department: scope[index].name });
          }
        });
        if (active) {
          setPeople(rows.slice(0, 3));
          setHasPartialResults(failures > 0);
        }
      } catch {
        if (active) setLoadError('Unable to load leadership assignments. Please retry.');
      } finally {
        if (active) setLoaded(true);
      }
    };

    void load();
    return () => { active = false; };
  }, [canRead, superAdmin, retryCount]);

  return (
    <GlassCard className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3"><div className="rounded-xl border border-amber-300/20 bg-amber-300/[.07] p-2.5 text-amber-200"><UsersRound className="h-4 w-4" /></div><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-zinc-500">Leadership</p><h3 className="mt-0.5 font-display font-bold text-white">Student Convenors</h3></div></div>
        <Link to="/convenors" className="inline-flex items-center gap-1 text-xs font-medium text-rose-200 hover:text-white">Open directory <ArrowUpRight className="h-3.5 w-3.5" /></Link>
      </div>
      {loaded && !canRead ? <p className="mt-4 rounded-xl border border-amber-300/15 bg-amber-300/[.04] p-3 text-xs leading-relaxed text-zinc-400">The current API does not publish department leadership records to volunteer accounts. Open the directory for access details.</p>
        : !loaded ? <div className="mt-4 h-12 animate-pulse rounded-xl bg-white/[.04]" aria-label="Loading leadership" />
        : <div className="mt-4">
          {(loadError || hasPartialResults) && <div role={loadError ? 'alert' : 'status'} className="mb-3 rounded-xl border border-amber-300/15 bg-amber-300/[.04] p-3 text-xs text-amber-100">
            <span>{loadError ?? 'Some departments could not be loaded; these results may be incomplete.'}</span>
            <button type="button" onClick={() => setRetryCount((count) => count + 1)} className="ml-2 underline underline-offset-2">Retry</button>
          </div>}
          {!loadError && !hasPartialResults && people.length === 0 ? <p className="text-sm text-zinc-500">No active student leadership assignments in this scope.</p>
            : <div className="divide-y divide-white/[.07]">{people.map((person) => <div key={person.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0"><div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[.05] text-xs font-semibold text-white">{person.name.split(/\s+/).slice(0,2).map((s) => s[0]).join('').toUpperCase()}</div><div className="min-w-0"><p className="truncate text-sm font-medium text-zinc-100">{person.name}</p><p className="truncate text-xs text-zinc-500">{person.role} · {person.department}</p></div></div>)}</div>}
        </div>}
    </GlassCard>
  );
}
