import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Award,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardCheck,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Settings,
  ShieldCheck,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import { PERMISSIONS, ROLES } from '@yrc/shared';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/api';
import { AmbientBackground, YrcEmblem } from '../ui/GlassUI';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  show: boolean;
}

export function AppShell() {
  const { user, logout, hasPermission } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [unreadAnnouncements, setUnreadAnnouncements] = useState(0);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;
    api
      .get<Array<{ is_read: boolean }>>('/announcements')
      .then((list) => {
        if (active) {
          setUnreadAnnouncements(list.filter((a) => !a.is_read).length);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [location.pathname]);

  if (!user) return null;

  const isVolunteer = user.role === ROLES.VOLUNTEER;
  const isSuperAdmin = user.role === ROLES.SUPER_ADMIN;

  const navItems: NavItem[] = [
    {
      to: '/dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
      show: true,
    },
    {
      to: '/departments',
      label: 'Departments',
      icon: <Building2 className="w-4 h-4" />,
      show: !isVolunteer,
    },
    {
      to: '/volunteers',
      label: 'Volunteers',
      icon: <Users className="w-4 h-4" />,
      show: hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_ALL) || hasPermission(PERMISSIONS.VOLUNTEERS_VIEW_DEPT),
    },
    {
      to: '/batches',
      label: 'Batches',
      icon: <Layers className="w-4 h-4" />,
      show: isSuperAdmin,
    },
    {
      to: '/semesters',
      label: 'Semesters',
      icon: <GraduationCap className="w-4 h-4" />,
      show: isSuperAdmin || hasPermission(PERMISSIONS.ELIGIBILITY_CONFIGURE_RULES),
    },
    {
      to: '/events',
      label: 'Events',
      icon: <CalendarDays className="w-4 h-4" />,
      show: true,
    },
    {
      to: '/attendance',
      label: 'Attendance',
      icon: <ClipboardCheck className="w-4 h-4" />,
      show: true,
    },
    {
      to: '/qr-scanner',
      label: 'QR Scanner',
      icon: <QrCode className="w-4 h-4" />,
      show: hasPermission(PERMISSIONS.ATTENDANCE_SCAN_QR),
    },
    {
      to: '/eligibility',
      label: 'Credit Eligibility',
      icon: <Award className="w-4 h-4" />,
      show: true,
    },
    {
      to: '/announcements',
      label: 'Announcements',
      icon: <Bell className="w-4 h-4" />,
      show: true,
    },
    {
      to: '/reports',
      label: 'Reports',
      icon: <BarChart3 className="w-4 h-4" />,
      show: hasPermission(PERMISSIONS.REPORTS_EXPORT_UNIVERSITY) || hasPermission(PERMISSIONS.REPORTS_EXPORT_DEPARTMENT),
    },
    {
      to: '/users',
      label: 'User Accounts',
      icon: <ShieldCheck className="w-4 h-4" />,
      show: hasPermission(PERMISSIONS.USERS_MANAGE),
    },
    {
      to: '/settings',
      label: 'System Settings',
      icon: <Settings className="w-4 h-4" />,
      show: hasPermission(PERMISSIONS.SETTINGS_MANAGE) || hasPermission(PERMISSIONS.AUDIT_LOGS_VIEW),
    },
    {
      to: '/profile',
      label: 'Profile & ID Pass',
      icon: <UserCircle2 className="w-4 h-4" />,
      show: true,
    },
  ].filter((i) => i.show);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col">
      <AmbientBackground />

      {/* Dynamic Island Floating Header */}
      <header className="sticky top-3 z-40 px-3 sm:px-6">
        <div className="mx-auto max-w-[1440px] dynamic-island-pill rounded-full px-3.5 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen((v) => !v)}
              className="lg:hidden p-2 rounded-full text-zinc-300 hover:bg-white/10"
              aria-label="Toggle navigation"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <NavLink to="/dashboard" className="flex items-center gap-2.5 min-w-0">
              <YrcEmblem size={32} />
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-display font-bold text-sm text-white tracking-tight">
                    YRC SYS 2.0
                  </span>
                  <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#C8102E]/20 text-[#FB7185] border border-[#C8102E]/35">
                    {user.roleName}
                  </span>
                </div>
                <p className="text-[10px] text-zinc-400 truncate hidden md:block">
                  Kristu Jayanti University (KJU), Bengaluru
                </p>
              </div>
            </NavLink>
          </div>

          <div className="flex items-center gap-2">
            {hasPermission(PERMISSIONS.ATTENDANCE_SCAN_QR) && (
              <NavLink
                to="/qr-scanner"
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold bg-[#C8102E]/20 hover:bg-[#C8102E]/35 text-[#FDA4AF] border border-[#C8102E]/40 transition-colors"
              >
                <QrCode className="w-3.5 h-3.5" />
                Scan QR
              </NavLink>
            )}

            <NavLink
              to="/announcements"
              className="relative p-2 rounded-full bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-zinc-200 transition-colors"
              title="Announcements"
            >
              <Bell className="w-4 h-4" />
              {unreadAnnouncements > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#C8102E] text-[10px] font-bold text-white flex items-center justify-center">
                  {unreadAnnouncements}
                </span>
              )}
            </NavLink>

            <NavLink
              to="/profile"
              className="hidden sm:flex items-center gap-2 rounded-full pl-2 pr-3 py-1 bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 transition-colors"
            >
              <span className="w-6 h-6 rounded-full bg-gradient-to-br from-[#C8102E] to-[#D97706] text-[11px] font-bold text-white flex items-center justify-center">
                {user.fullName.charAt(0).toUpperCase()}
              </span>
              <span className="text-xs font-medium text-zinc-200 max-w-[120px] truncate">
                {user.fullName}
              </span>
            </NavLink>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 rounded-full text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1440px] flex-1 flex gap-6 px-3 sm:px-6 pt-5 pb-12">
        {/* Desktop Glass Navigation Rail */}
        <aside className="hidden lg:block w-60 shrink-0">
          <div className="glass-panel rounded-2xl p-3 sticky top-20 space-y-1">
            <div className="px-3 py-2 mb-1 border-b border-white/[0.07]">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                Institutional Scope
              </p>
              <p className="text-xs font-medium text-amber-300/90 mt-0.5 truncate">
                {isSuperAdmin
                  ? 'University-Wide (KJU)'
                  : user.departmentNames.length > 0
                    ? user.departmentNames.join(', ')
                    : 'KJU Volunteer'}
              </p>
            </div>
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-[#C8102E]/25 to-[#C8102E]/5 text-white border border-[#C8102E]/40 shadow-[0_0_20px_-8px_rgba(200,16,46,0.7)]'
                      : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05] border border-transparent'
                  }`
                }
              >
                <span className="flex items-center gap-2.5">
                  {item.icon}
                  {item.label}
                </span>
                {item.to === '/announcements' && unreadAnnouncements > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-[#C8102E] text-white">
                    {unreadAnnouncements}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        </aside>

        {/* Mobile Drawer */}
        <AnimatePresence>
          {mobileOpen && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-50 lg:hidden bg-black/70 backdrop-blur-sm"
              onClick={() => setMobileOpen(false)}
            >
              <motion.nav
                initial={{ x: -260 }}
                animate={{ x: 0 }}
                exit={{ x: -260 }}
                onClick={(e) => e.stopPropagation()}
                className="w-72 h-full glass-mirror p-4 overflow-y-auto space-y-1"
              >
                <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/10">
                  <div className="flex items-center gap-2.5">
                    <YrcEmblem size={28} />
                    <span className="font-display font-bold text-sm text-white">YRC SYS 2.0</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileOpen(false)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {navItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium ${
                        isActive
                          ? 'bg-[#C8102E]/25 text-white border border-[#C8102E]/40'
                          : 'text-zinc-300 hover:bg-white/[0.06]'
                      }`
                    }
                  >
                    {item.icon}
                    {item.label}
                  </NavLink>
                ))}
              </motion.nav>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Main Viewport */}
        <main className="flex-1 min-w-0">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
