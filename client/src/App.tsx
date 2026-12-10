import { useState, type FormEvent } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight, CalendarClock, FileUp, Inbox as InboxIcon, LayoutDashboard, LogOut, Search, Tags, Target,
  UserRound, Wallet, type LucideIcon,
} from 'lucide-react';
import { ToastProvider } from './components/Toast';
import BudgetGauge from './components/BudgetGauge';
import Logo from './components/Logo';
import { useApi } from './hooks';
import type { Bill } from './types';
import { authConfigured } from './auth/supabase';
import { displayName, initials, useAuth } from './auth/AuthProvider';
import { ForgotPassword, Login, Register, ResetPassword, SetupNeeded } from './pages/AuthPages';
import Dashboard from './pages/Dashboard';
import Transactions from './pages/Transactions';
import Wallets from './pages/Wallets';
import Budgets from './pages/Budgets';
import Recurring from './pages/Recurring';
import ImportPage from './pages/Import';
import Categories from './pages/Categories';
import Inbox from './pages/Inbox';
import Profile from './pages/Profile';

interface NavItem { to: string; label: string; icon: LucideIcon; subtitle: string }

const general: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, subtitle: 'Your money at a glance' },
  { to: '/transactions', label: 'Transactions', icon: ArrowLeftRight, subtitle: 'Every peso in and out' },
  { to: '/wallets', label: 'Wallets', icon: Wallet, subtitle: 'Cash, e-wallets and bank accounts' },
  { to: '/budgets', label: 'Budgets', icon: Target, subtitle: 'Monthly limits per category' },
];
const manage: NavItem[] = [
  { to: '/inbox', label: 'Receipts inbox', icon: InboxIcon, subtitle: 'Turn payment emails into transactions' },
  { to: '/recurring', label: 'Recurring bills', icon: CalendarClock, subtitle: 'Rent, internet and subscriptions' },
  { to: '/import', label: 'Import CSV', icon: FileUp, subtitle: 'Bring in bank and e-wallet statements' },
  { to: '/categories', label: 'Categories', icon: Tags, subtitle: 'Organize how you spend and earn' },
];
const profileItem: NavItem = { to: '/profile', label: 'Profile', icon: UserRound, subtitle: 'Your account and security' };
const allItems = [...general, ...manage, profileItem];

function NavGroup({ title, items, badges }: { title: string; items: NavItem[]; badges: Record<string, number> }) {
  return (
    <div className="nav-group">
      <span className="nav-title">{title}</span>
      {items.map(({ to, label, icon: Icon }) => (
        <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
          <Icon size={16} strokeWidth={1.75} />
          <span>{label}</span>
          {badges[to] ? <span className="badge">{badges[to]}</span> : null}
        </NavLink>
      ))}
    </div>
  );
}

function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [search, setSearch] = useState('');
  // Refetch sidebar counts whenever the page changes so badges stay current.
  const due = useApi<Bill[]>(`/recurring/due?r=${location.pathname}`);
  const inboxCount = useApi<{ pending: number; verification: number }>(`/inbox/count?r=${location.pathname}`);
  const dueCount = (due.data ?? []).filter((b) => b.overdue).length;
  const receiptCount = (inboxCount.data?.pending ?? 0) + (inboxCount.data?.verification ?? 0);

  const current = allItems.find((i) => (i.to === '/' ? location.pathname === '/' : location.pathname.startsWith(i.to))) ?? general[0];
  const CurrentIcon = current.icon;

  function onSearch(e: FormEvent) {
    e.preventDefault();
    navigate(`/transactions?q=${encodeURIComponent(search.trim())}`);
    setSearch('');
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <Logo size={38} />
          <div>
            <strong>Salapi</strong>
            <span>Finance Panel</span>
          </div>
        </div>
        <form className="side-search" onSubmit={onSearch}>
          <Search size={15} strokeWidth={1.75} />
          <input placeholder="Search transactions" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search transactions" />
        </form>
        <nav>
          <NavGroup title="General" items={general} badges={{}} />
          <NavGroup title="Manage" items={manage} badges={{ '/recurring': dueCount, '/inbox': receiptCount }} />
        </nav>
        <BudgetGauge refreshKey={location.pathname} />
        <div className="profile-chip">
          <Link to="/profile" className="profile-link" title="Profile">
            <span className="avatar">{initials(user)}</span>
            <span className="profile-text">
              <strong>{displayName(user)}</strong>
              <span>{user?.email}</span>
            </span>
          </Link>
          <button className="icon-btn" onClick={signOut} aria-label="Sign out" title="Sign out"><LogOut size={15} /></button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <span className="topbar-icon"><CurrentIcon size={20} strokeWidth={1.75} /></span>
          <div>
            <div className="topbar-title">
              {current.label}
              {current.to === '/recurring' && dueCount > 0 && <span className="badge">{dueCount} due</span>}
              {current.to === '/inbox' && receiptCount > 0 && <span className="badge">{receiptCount} new</span>}
            </div>
            <div className="topbar-sub">{current.subtitle}</div>
          </div>
        </header>
        <main className="content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/transactions" element={<Transactions />} />
            <Route path="/wallets" element={<Wallets />} />
            <Route path="/budgets" element={<Budgets />} />
            <Route path="/inbox" element={<Inbox />} />
            <Route path="/recurring" element={<Recurring />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/categories" element={<Categories />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const { session, loading, recovering } = useAuth();

  if (!authConfigured) return <SetupNeeded />;
  if (loading) return <div className="splash"><Logo size={56} className="pulse" /></div>;

  return (
    <ToastProvider>
      {recovering ? (
        <ResetPassword />
      ) : session ? (
        <Routes>
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/register" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Shell />} />
        </Routes>
      ) : (
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
      )}
    </ToastProvider>
  );
}
