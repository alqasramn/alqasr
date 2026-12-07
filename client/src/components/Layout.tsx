import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Boxes,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Settings,
  ShoppingCart,
  Store,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useSync } from '../context/SyncContext';
import { usePwaInstall } from '../lib/pwaInstall';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

const ADMIN_NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/stock-update', label: 'Stock Update', icon: Boxes },
  { to: '/daily-count', label: 'Daily Count', icon: ClipboardCheck },
  { to: '/needed-list', label: 'Needed List', icon: ShoppingCart },
  { to: '/stock-movements', label: 'Stock Movements', icon: ArrowLeftRight },
  { to: '/staff', label: 'Staff', icon: Users },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/activity-logs', label: 'Activity Logs', icon: Activity },
  { to: '/settings', label: 'Settings', icon: Settings },
];

const STAFF_NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/products', label: 'Products', icon: Package },
  { to: '/stock-update', label: 'Stock Update', icon: Boxes },
  { to: '/daily-count', label: 'Daily Count', icon: ClipboardCheck },
  { to: '/needed-list', label: 'Needed List', icon: ShoppingCart },
  { to: '/stock-movements', label: 'My Stock History', icon: ArrowLeftRight },
  { to: '/notifications', label: 'Notifications', icon: Bell },
  { to: '/profile', label: 'Profile', icon: UserCircle },
];

export function Layout() {
  const { user, shopSettings, logout } = useAuth();
  const { unreadCount } = useSync();
  const { canInstall, isInstalled, isIos, promptInstall } = usePwaInstall();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [iosHintDismissed, setIosHintDismissed] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const navItems = user?.role === 'ADMIN' ? ADMIN_NAV : STAFF_NAV;

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const currentNav = navItems.find((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to)
  );

  const mobileBottomNav = [
    navItems[0],
    navItems.find((n) => n.to === '/stock-update')!,
    navItems.find((n) => n.to === '/daily-count')!,
    navItems.find((n) => n.to === '/needed-list')!,
  ].filter(Boolean);

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-slate-900 overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print hidden lg:flex flex-col shrink-0 bg-[#172554] text-white transition-all duration-200 ${
          collapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        <div className="h-16 flex items-center justify-between px-4 border-b border-white/10">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#2563EB] flex items-center justify-center shrink-0 shadow-sm">
              <Store className="w-5 h-5 text-white" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <span className="font-extrabold tracking-wide text-base block truncate">
                  {shopSettings?.shop_name || 'AL QASR'}
                </span>
                <span className="text-[10px] uppercase tracking-widest text-blue-200 block truncate">
                  Stock Control
                </span>
              </div>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1.5 rounded-lg text-blue-200 hover:bg-white/10 hover:text-white transition-colors"
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#2563EB] text-white shadow-sm'
                      : 'text-blue-100/85 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                {!collapsed && item.to === '/notifications' && unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 text-[11px] font-bold rounded-full bg-red-500 text-white">
                    {unreadCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/10">
          {!collapsed && (
            <div className="px-2 py-2 mb-2 rounded-lg bg-white/5">
              <p className="text-xs font-semibold text-white truncate">{user?.name}</p>
              <p className="text-[11px] text-blue-200 truncate">
                @{user?.username} · {user?.role}
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-blue-100 hover:bg-red-500/20 hover:text-red-200 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] bg-[#172554] text-white flex flex-col h-full shadow-2xl">
            <div className="h-16 flex items-center justify-between px-4 border-b border-white/10">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#2563EB] flex items-center justify-center shrink-0">
                  <Store className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <span className="font-extrabold text-base block truncate">
                    {shopSettings?.shop_name || 'AL QASR'}
                  </span>
                  <span className="text-[10px] uppercase tracking-widest text-blue-200 block">
                    {user?.role} PORTAL
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 rounded-lg text-blue-200 hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-3 rounded-lg text-sm font-medium ${
                        isActive ? 'bg-[#2563EB] text-white' : 'text-blue-100 hover:bg-white/10'
                      }`
                    }
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.to === '/notifications' && unreadCount > 0 && (
                      <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-red-500 text-white">
                        {unreadCount}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </nav>

            <div className="p-4 border-t border-white/10 space-y-3">
              <div>
                <p className="text-sm font-semibold truncate">{user?.name}</p>
                <p className="text-xs text-blue-200 truncate">@{user?.username}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white/10 hover:bg-red-500/25 text-sm font-medium"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-16 lg:pb-0">
        <header className="no-print sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#172554] truncate">
                {currentNav?.label || 'AL QASR'}
              </h1>
              <p className="hidden sm:block text-xs text-slate-500 truncate">
                Stationery Stock Updation &amp; Replenishment System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {canInstall && !isInstalled && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#172554] hover:bg-blue-900 text-white text-xs font-semibold shadow-xs transition-colors"
                title="Install AL QASR Stock app"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>Install app</span>
              </button>
            )}

            <span
              title="All pages sync automatically in the background"
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-[#16A34A] border border-emerald-200 text-[11px] font-semibold"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A] animate-pulse" />
              Live Sync
            </span>

            <Link
              to="/stock-update"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition-colors"
            >
              <Boxes className="w-3.5 h-3.5" />
              <span>Update Stock</span>
            </Link>

            <Link
              to="/notifications"
              aria-label="Notifications"
              className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC2626] text-white text-[10px] font-bold flex items-center justify-center">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </Link>

            <div className="hidden md:flex items-center gap-2 pl-2 border-l border-slate-200">
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                  user?.role === 'ADMIN'
                    ? 'bg-[#172554] text-white'
                    : 'bg-blue-50 text-[#2563EB] border border-blue-200'
                }`}
              >
                {user?.role}
              </span>
              <span className="text-sm font-medium text-slate-700 max-w-[140px] truncate">
                {user?.name}
              </span>
            </div>
          </div>
        </header>

        {!isInstalled && isIos && !iosHintDismissed && (
          <div className="no-print bg-blue-50 border-b border-blue-200 px-3 sm:px-6 py-1.5 flex items-center justify-between gap-2 text-xs text-[#172554]">
            <p className="truncate font-medium">
              iPhone: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.
            </p>
            <button
              type="button"
              onClick={() => setIosHintDismissed(true)}
              aria-label="Dismiss install hint"
              className="p-0.5 rounded hover:bg-blue-100 text-slate-500 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <main className="flex-1 p-3 sm:p-5 lg:p-6 max-w-[1600px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 flex items-center justify-around h-16 px-1">
        {mobileBottomNav.map((item) => {
          const Icon = item.icon;
          const shortLabel =
            item.label === 'Stock Update'
              ? 'Stock'
              : item.label === 'Daily Count'
                ? 'Count'
                : item.label === 'Needed List'
                  ? 'Needed'
                  : item.label;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium min-w-[54px] ${
                  isActive ? 'text-[#2563EB]' : 'text-slate-500'
                }`
              }
            >
              <Icon className="w-5 h-5" />
              <span className="truncate max-w-[64px]">{shortLabel}</span>
            </NavLink>
          );
        })}
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-lg text-[10px] font-medium text-slate-500 min-w-[54px]"
        >
          <Menu className="w-5 h-5" />
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
