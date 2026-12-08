import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  Bell,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  QrCode,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { ROLES } from '@yrc/shared';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { ConvenorSnapshot } from '../components/ConvenorSnapshot';
import {
  DepartmentBarChart,
  GlassCard,
  PageHeader,
  StatTile,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
} from '../components/ui/GlassUI';

export function DashboardPage() {
  const { user, volunteerProfile } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    api
      .get('/dashboard')
      .then(setData)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  if (loading || !data || !user) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 animate-pulse">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="h-28 glass-panel rounded-2xl" />
        ))}
      </div>
    );
  }

  // VOLUNTEER DASHBOARD
  if (user.role === ROLES.VOLUNTEER) {
    const p = data.profile;
    const isEligible = data.creditEligibilityStatus === 'ELIGIBLE';
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Welcome, ${p?.full_name ?? user.fullName}`}
          subtitle="Your Youth Red Cross participation, semester eligibility, and digital KJU pass"
          actions={
            <Link to="/profile" className={btnSecondaryCls}>
              <QrCode className="w-4 h-4" />
              Open Full ID Pass
            </Link>
          }
        />

        {!volunteerProfile?.blood_connect_onboarding_completed_at && <GlassCard className="flex flex-wrap items-center justify-between gap-3 border border-amber-300/20">
          <div><h2 className="font-semibold text-white">Blood Connect is optional</h2><p className="mt-1 text-sm text-zinc-400">Choose a blood group and decide whether you want to appear in the voluntary donor directory.</p></div>
          <Link to="/profile#blood-connect" className={btnSecondaryCls}>Review Blood Connect</Link>
        </GlassCard>}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Credit Eligibility Card (ELIGIBLE / NOT ELIGIBLE only) */}
          <GlassCard mirror className="lg:col-span-2 flex flex-col justify-between gap-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
                  Semester Credit Eligibility
                </span>
                <h2 className="text-xl font-bold font-display text-white mt-1">
                  {p?.batch_name} — {p?.semester_label}
                </h2>
                <p className="text-xs text-zinc-400 mt-1">
                  {p?.department_name} • {p?.course}
                </p>
              </div>
              <div
                className={`px-4 py-2 rounded-2xl border text-sm font-bold tracking-wider flex items-center gap-2 ${
                  isEligible
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}
              >
                {isEligible ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
                {isEligible ? 'ELIGIBLE' : 'NOT ELIGIBLE'}
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10 text-xs">
              <div>
                <p className="text-zinc-500">Reg. Number</p>
                <p className="font-mono font-semibold text-white mt-0.5">{p?.registration_number}</p>
              </div>
              <div>
                <p className="text-zinc-500">Department</p>
                <p className="font-medium text-zinc-200 mt-0.5">{p?.department_name}</p>
              </div>
              <div>
                <p className="text-zinc-500">Batch</p>
                <p className="font-medium text-zinc-200 mt-0.5">{p?.batch_code}</p>
              </div>
              <div>
                <p className="text-zinc-500">Current Semester</p>
                <p className="font-medium text-amber-300 mt-0.5">{p?.semester_label}</p>
              </div>
            </div>
          </GlassCard>

          {/* University ID QR attendance guidance */}
          <GlassCard className="flex flex-col items-center justify-center text-center">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-zinc-400 mb-3">
              Event Attendance
            </p>
            <QrCode className="w-8 h-8 text-amber-300 mb-2" />
            <p className="text-sm font-medium text-white">Use the QR code on your university ID</p>
            <p className="text-[11px] text-zinc-400 mt-1">It contains your registration number for YRC event check-in.</p>
          </GlassCard>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-white flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#FB7185]" />
                Upcoming YRC Events
              </h3>
              <Link to="/events" className="text-xs text-[#FB7185] hover:underline">
                View All →
              </Link>
            </div>
            <div className="space-y-2.5">
              {(data.upcomingEvents ?? []).length === 0 ? (
                <p className="text-sm text-zinc-500 py-4">No upcoming published events for your batch.</p>
              ) : (
                data.upcomingEvents.map((ev: any) => (
                  <Link
                    key={ev.id}
                    to={`/events/${ev.id}`}
                    className="block rounded-xl p-3 bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm text-white">{ev.title}</span>
                      <StatusBadge status={ev.is_registered ? 'REGISTERED' : ev.category_name} />
                    </div>
                    <p className="text-xs text-zinc-400 mt-1">
                      {new Date(ev.event_date).toLocaleDateString()} • {ev.location}
                    </p>
                  </Link>
                ))
              )}
            </div>
          </GlassCard>

          <GlassCard>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-white flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-emerald-400" />
                Recent Attendance & Participation
              </h3>
              <Link to="/attendance" className="text-xs text-[#FB7185] hover:underline">
                Full History →
              </Link>
            </div>
            <div className="space-y-2.5">
              {(data.recentParticipation ?? []).length === 0 ? (
                <p className="text-sm text-zinc-500 py-4">No attendance entries recorded yet.</p>
              ) : (
                data.recentParticipation.map((a: any) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-3 rounded-xl p-3 bg-white/[0.03] border border-white/[0.06]"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">{a.event_title}</p>
                      <p className="text-xs text-zinc-400">
                        {a.category_name} • Credited to {a.semester_label}
                      </p>
                    </div>
                    <StatusBadge status={a.status} />
                  </div>
                ))
              )}
            </div>
          </GlassCard>
        </div>

        <GlassCard>
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display font-bold text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-400" />
              Announcements
            </h3>
            <Link to="/announcements" className="text-xs text-[#FB7185] hover:underline">
              All Notices →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(data.announcements ?? []).length === 0 ? (
              <p className="text-sm text-zinc-500">No active announcements.</p>
            ) : (
              data.announcements.map((ann: any) => (
                <div key={ann.id} className="rounded-xl p-3.5 bg-white/[0.03] border border-white/[0.07]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-white">{ann.title}</span>
                    <StatusBadge status={ann.scope} />
                  </div>
                  <p className="text-xs text-zinc-400 mt-1.5 line-clamp-2">{ann.content}</p>
                </div>
              ))
            )}
          </div>
        </GlassCard>
        <ConvenorSnapshot />
      </div>
    );
  }

  // SUPER ADMIN DASHBOARD
  if (user.role === ROLES.SUPER_ADMIN) {
    const m = data.metrics ?? {};
    return (
      <div className="space-y-6">
        <PageHeader
          title="University YRC Command Center"
          subtitle="Live institutional telemetry across all departments, batches, and semesters"
          actions={
            <>
              <Link to="/events" className={btnSecondaryCls}>
                <CalendarDays className="w-4 h-4" /> Manage Events
              </Link>
              <Link to="/qr-scanner" className={btnPrimaryCls}>
                <QrCode className="w-4 h-4" /> Launch QR Scanner
              </Link>
            </>
          }
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
          <StatTile label="Active Volunteers" value={m.total_volunteers ?? 0} icon={<Users className="w-5 h-5" />} accent="crimson" />
          <StatTile label="Departments" value={m.total_departments ?? 0} icon={<Building2 className="w-5 h-5" />} accent="amber" />
          <StatTile label="Published Events" value={m.active_events ?? 0} icon={<CalendarDays className="w-5 h-5" />} accent="zinc" />
          <StatTile label="Total Attendances" value={m.total_attendance ?? 0} icon={<ClipboardCheck className="w-5 h-5" />} accent="emerald" />
          <StatTile
            label="Credit Eligible"
            value={m.eligible_volunteers ?? 0}
            sub={`${m.attention_volunteers ?? 0} requiring attention`}
            icon={<Award className="w-5 h-5" />}
            accent="emerald"
          />
        </div>

        <ConvenorSnapshot />

        {(data.systemAlerts ?? []).length > 0 && (
          <GlassCard className="border-amber-500/30 bg-amber-500/[0.05]">
            <h3 className="text-xs font-bold uppercase tracking-widest text-amber-300 mb-2 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Institutional Alerts
            </h3>
            <div className="space-y-1.5">
              {data.systemAlerts.map((al: any, idx: number) => (
                <p key={idx} className="text-sm text-zinc-200">• {al.message}</p>
              ))}
            </div>
          </GlassCard>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard>
            <h3 className="font-display font-bold text-white mb-4">
              Department Performance & Eligibility
            </h3>
            <DepartmentBarChart
              items={(data.departmentPerformance ?? []).map((d: any) => ({
                label: `${d.name} (${d.code})`,
                value: Number(d.volunteers || 0),
                secondary: Number(d.eligible || 0),
              }))}
            />
          </GlassCard>

          <GlassCard>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-bold text-white">Volunteers Requiring Attention</h3>
              <Link to="/eligibility" className="text-xs text-[#FB7185] hover:underline">
                Eligibility Breakdown →
              </Link>
            </div>
            <div className="space-y-2.5">
              {(data.volunteersRequiringAttention ?? []).length === 0 ? (
                <p className="text-sm text-zinc-500 py-6 text-center">All active volunteers are currently on track.</p>
              ) : (
                data.volunteersRequiringAttention.map((v: any) => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between rounded-xl p-3 bg-white/[0.03] border border-white/[0.06]"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">{v.full_name}</p>
                      <p className="text-xs text-zinc-400">
                        <span className="font-mono">{v.registration_number}</span> • {v.department_name}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-mono text-rose-300">
                        {v.activities_completed}/{v.activities_required} acts
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </GlassCard>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <GlassCard>
            <h3 className="font-display font-bold text-white mb-4">Recent Attendance Stream</h3>
            <div className="space-y-2">
              {(data.recentActivities ?? []).length === 0 ? (
                <p className="text-sm text-zinc-500 py-4">No recent attendance records.</p>
              ) : (
                data.recentActivities.map((r: any) => (
                  <div key={r.id} className="flex items-center justify-between text-xs p-2.5 rounded-xl bg-white/[0.03]">
                    <div>
                      <span className="font-medium text-white">{r.volunteer_name}</span>{' '}
                      <span className="text-zinc-400">({r.department_code})</span>
                      <p className="text-zinc-500 mt-0.5">{r.event_title}</p>
                    </div>
                    <StatusBadge status={r.method} />
                  </div>
                ))
              )}
            </div>
          </GlassCard>

          <GlassCard>
            <h3 className="font-display font-bold text-white mb-4">Upcoming Events</h3>
            <div className="space-y-2">
              {(data.upcomingEvents ?? []).length === 0 ? (
                <p className="text-sm text-zinc-500 py-4">No upcoming events scheduled.</p>
              ) : (
                data.upcomingEvents.map((e: any) => (
                  <Link
                    key={e.id}
                    to={`/events/${e.id}`}
                    className="flex items-center justify-between text-xs p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] transition-colors"
                  >
                    <div>
                      <p className="font-semibold text-white text-sm">{e.title}</p>
                      <p className="text-zinc-400 mt-0.5">
                        {new Date(e.event_date).toLocaleDateString()} • {e.location}
                      </p>
                    </div>
                    <span className="font-mono text-amber-300">{e.registered_count} reg</span>
                  </Link>
                ))
              )}
            </div>
          </GlassCard>
        </div>
      </div>
    );
  }

  // DEPARTMENT ADMIN / LEADER / JOINT SECRETARY DASHBOARD
  const m = data.metrics ?? {};
  const roleLabel =
    user.role === ROLES.DEPARTMENT_ADMIN
      ? 'Department Administration Dashboard'
      : user.role === ROLES.DEPARTMENT_LEADER
        ? 'Department Leader Dashboard'
        : 'Joint Secretary Coordination Dashboard';

  return (
    <div className="space-y-6">
      <PageHeader
        title={roleLabel}
        subtitle={`Scoped strictly to: ${(data.departmentNames ?? []).join(', ') || 'Assigned Department'}`}
        actions={
          <Link to="/qr-scanner" className={btnPrimaryCls}>
            <QrCode className="w-4 h-4" /> Mark Attendance (QR)
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatTile label="Department Volunteers" value={m.total_volunteers ?? 0} sub={`${m.active_volunteers ?? 0} active`} icon={<Users className="w-5 h-5" />} accent="crimson" />
        <StatTile label="Recorded Attendances" value={m.total_attendance ?? 0} icon={<ClipboardCheck className="w-5 h-5" />} accent="amber" />
        <StatTile label="Credit Eligible" value={m.eligible_volunteers ?? 0} icon={<ShieldCheck className="w-5 h-5" />} accent="emerald" />
        <StatTile label="Needs Attention" value={m.attention_volunteers ?? 0} icon={<AlertTriangle className="w-5 h-5" />} accent="zinc" />
      </div>

      <ConvenorSnapshot />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <GlassCard>
          <h3 className="font-display font-bold text-white mb-4">Volunteers Requiring Support</h3>
          <div className="space-y-2.5">
            {(data.volunteersRequiringAttention ?? []).length === 0 ? (
              <p className="text-sm text-zinc-500 py-4">No volunteers currently flagged in your department.</p>
            ) : (
              data.volunteersRequiringAttention.map((v: any) => (
                <div key={v.id} className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                  <div>
                    <p className="text-sm font-medium text-white">{v.full_name}</p>
                    <p className="text-xs font-mono text-zinc-400">{v.registration_number}</p>
                  </div>
                  <div className="text-right text-xs">
                    <span className="text-rose-300 font-mono">{v.activities_completed}/{v.activities_required} activities</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </GlassCard>

        <GlassCard>
          <h3 className="font-display font-bold text-white mb-4">Upcoming Department & University Events</h3>
          <div className="space-y-2.5">
            {(data.upcomingEvents ?? []).length === 0 ? (
              <p className="text-sm text-zinc-500 py-4">No upcoming events.</p>
            ) : (
              data.upcomingEvents.map((e: any) => (
                <Link
                  key={e.id}
                  to={`/events/${e.id}`}
                  className="block p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06]"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm text-white">{e.title}</span>
                    <StatusBadge status={e.category_name} />
                  </div>
                  <p className="text-xs text-zinc-400 mt-1">
                    {new Date(e.event_date).toLocaleDateString()} • {e.location}
                  </p>
                </Link>
              ))
            )}
          </div>
        </GlassCard>
      </div>

      <GlassCard>
        <h3 className="font-display font-bold text-white mb-4">Department Announcements</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {(data.announcements ?? []).length === 0 ? (
            <p className="text-sm text-zinc-500">No announcements.</p>
          ) : (
            data.announcements.map((a: any) => (
              <div key={a.id} className="p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="flex justify-between items-center">
                  <p className="font-semibold text-sm text-white">{a.title}</p>
                  <StatusBadge status={a.scope} />
                </div>
                <p className="text-xs text-zinc-400 mt-1">{a.content}</p>
              </div>
            ))
          )}
        </div>
      </GlassCard>
    </div>
  );
}
