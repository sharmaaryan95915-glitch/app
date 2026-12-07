import { useQuery } from '@tanstack/react-query'
import {
  ChartLine,
  Download,
  FileText,
  Footprints,
  Headset,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MessagesSquare,
  PhoneCall,
  PhoneForwarded,
  Plug,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'

import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { cn } from '../lib/cn'
import { roleLabel } from '../lib/labels'
import { Avatar, Toaster } from './ui'

interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  perm: string
  badge?: 'conversations' | 'tickets'
}

const NAV: { title: string; items: NavItem[] }[] = [
  {
    title: 'Monitor',
    items: [
      { to: '/', label: 'Overview', icon: LayoutDashboard, perm: 'dashboard' },
      { to: '/analytics', label: 'App analytics', icon: ChartLine, perm: 'dashboard' },
    ],
  },
  {
    title: 'Customers',
    items: [
      { to: '/applications', label: 'Applications', icon: FileText, perm: 'applications' },
      { to: '/dropoffs', label: 'Drop-offs & reminders', icon: Footprints, perm: 'dropoffs' },
      { to: '/customers', label: 'Customers', icon: Users, perm: 'customers' },
    ],
  },
  {
    title: 'Tele-sales',
    items: [
      { to: '/my-calls', label: 'My calls', icon: PhoneCall, perm: 'leads:work' },
      { to: '/leads', label: 'Leads & team', icon: PhoneForwarded, perm: 'leads' },
    ],
  },
  {
    title: 'Support',
    items: [
      { to: '/conversations', label: 'Saathi live chats', icon: MessagesSquare, perm: 'conversations', badge: 'conversations' },
      { to: '/tickets', label: 'Queries & complaints', icon: Headset, perm: 'tickets', badge: 'tickets' },
      { to: '/notifications', label: 'Messages sent', icon: Send, perm: 'notifications' },
    ],
  },
  {
    title: 'Partners',
    items: [{ to: '/lenders', label: 'Lenders & links', icon: Landmark, perm: 'lenders' }],
  },
  {
    title: 'Admin',
    items: [
      { to: '/exports', label: 'Downloads', icon: Download, perm: 'exports' },
      { to: '/staff', label: 'Staff & roles', icon: ShieldCheck, perm: 'staff' },
      { to: '/integrations', label: 'Integrations', icon: Plug, perm: 'integrations' },
      { to: '/audit', label: 'Audit log', icon: ScrollText, perm: 'audit' },
      { to: '/settings', label: 'Settings', icon: Settings, perm: 'dashboard' },
    ],
  },
]

/** Counts that need a person: chats waiting for staff, tickets past their SLA. */
function useAttention(canConv: boolean, canTickets: boolean) {
  const conv = useQuery({
    queryKey: ['nav', 'conversations'],
    queryFn: () => api.get<{ counts: Record<string, number> }>('/conversations', { page_size: 1 }),
    enabled: canConv,
    refetchInterval: 20_000,
  })
  const tickets = useQuery({
    queryKey: ['nav', 'tickets'],
    queryFn: () => api.get<{ total: number }>('/tickets', { page_size: 1, sla_breached: true }),
    enabled: canTickets,
    refetchInterval: 60_000,
  })
  return {
    conversations: conv.data?.counts?.escalated ?? 0,
    tickets: tickets.data?.total ?? 0,
  }
}

export function Logo({ inverse = false }: { inverse?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className={cn('flex shrink-0 items-center justify-center', inverse && 'rounded-xl bg-white p-1.5')}>
        <img src="/logo-mark.png" alt="" width={34} height={40} className="h-9 w-auto" aria-hidden />
      </span>
      <div className="leading-none">
        <img
          src={inverse ? '/logo-wordmark-light.png' : '/logo-wordmark.png'}
          alt="Credit Paisa"
          className="h-[19px] w-auto"
        />
        <div className={cn('mt-0.5 text-[11px] font-semibold tracking-[0.14em] uppercase', inverse ? 'text-accent' : 'text-accent-dark')}>Admin console</div>
      </div>
    </div>
  )
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { can } = useAuth()
  const counts = useAttention(can('conversations'), can('tickets'))
  return (
    <nav aria-label="Main" className="flex h-full flex-col bg-ink text-white">
      <div className="px-5 pt-5 pb-4">
        <Logo inverse />
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {NAV.map((group) => {
          const items = group.items.filter((i) => can(i.perm))
          if (!items.length) return null
          return (
            <div key={group.title} className="mt-4">
              <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-[0.12em] text-white/45 uppercase">{group.title}</p>
              <ul className="flex flex-col gap-0.5">
                {items.map((item) => {
                  const count = item.badge ? counts[item.badge] : 0
                  return (
                    <li key={item.to}>
                      <NavLink
                        to={item.to}
                        end={item.to === '/'}
                        onClick={onNavigate}
                        className={({ isActive }) =>
                          cn(
                            'relative flex h-10 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors',
                            isActive ? 'bg-white/12 text-white before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-accent' : 'text-white/75 hover:bg-white/7 hover:text-white',
                          )
                        }
                      >
                        <item.icon size={18} aria-hidden />
                        <span className="flex-1 truncate">{item.label}</span>
                        {count > 0 ? (
                          <span
                            className="tnum rounded-full bg-accent px-2 text-[12px] leading-5 font-bold text-white"
                            title={item.badge === 'conversations' ? 'Chats waiting for a person' : 'Tickets past their response time'}
                          >
                            {count}
                            <span className="sr-only">{item.badge === 'conversations' ? ' chats waiting for a person' : ' tickets overdue'}</span>
                          </span>
                        ) : null}
                      </NavLink>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
      <p className="border-t border-white/10 px-5 py-3 text-[11.5px] leading-snug text-white/45">Built for Bharat · Think for India · Scale for Hindustan</p>
    </nav>
  )
}

function GlobalSearch() {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const term = q.trim()
    if (!term) return
    navigate(/^TKT/i.test(term) ? `/tickets?q=${encodeURIComponent(term)}` : `/applications?q=${encodeURIComponent(term)}`)
    setQ('')
  }
  return (
    <form role="search" onSubmit={submit} className="relative w-full max-w-md">
      <Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-faint" aria-hidden />
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        aria-label="Search applications and tickets"
        placeholder="Search ref no., phone, name, city or TKT number"
        className="h-10 w-full rounded-lg border border-line bg-page pr-3 pl-9 text-[14px] placeholder:text-faint focus:border-ink focus:bg-white focus:ring-2 focus:ring-ink/15 focus:outline-none"
      />
    </form>
  )
}

function StaffMenu() {
  const { session, logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  if (!session) return null
  return (
    <div className="relative">
      <button type="button" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((v) => !v)} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-page">
        <Avatar name={session.staff.name} size={34} />
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-[13.5px] font-semibold text-text">{session.staff.name}</span>
          <span className="block text-[12px] text-muted">{roleLabel(session.staff.role)}</span>
        </span>
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} aria-hidden />
          <div role="menu" className="absolute right-0 z-40 mt-1 w-64 rounded-xl border border-line bg-white p-1.5 shadow-xl">
            <div className="px-3 py-2">
              <p className="text-[13.5px] font-semibold">{session.staff.name}</p>
              <p className="truncate text-[12.5px] text-muted">{session.staff.email}</p>
            </div>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                logout()
                navigate('/login', { replace: true })
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-[14px] text-critical hover:bg-critical-soft"
            >
              <LogOut size={16} aria-hidden /> Log out
            </button>
          </div>
        </>
      ) : null}
    </div>
  )
}

export function Layout() {
  const [mobileNav, setMobileNav] = useState(false)
  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[252px] lg:block">
        <Sidebar />
      </aside>
      {mobileNav ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="w-[252px]">
            <Sidebar onNavigate={() => setMobileNav(false)} />
          </div>
          <button type="button" aria-label="Close menu" className="flex-1 bg-ink/40" onClick={() => setMobileNav(false)}>
            <X className="m-4 text-white" aria-hidden />
          </button>
        </div>
      ) : null}
      <div className="lg:pl-[252px]">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur md:px-8">
          <button type="button" aria-label="Open menu" className="rounded-lg p-2 text-ink hover:bg-page lg:hidden" onClick={() => setMobileNav(true)}>
            <Menu size={20} aria-hidden />
          </button>
          <GlobalSearch />
          <div className="ml-auto">
            <StaffMenu />
          </div>
        </header>
        <main id="main" className="mx-auto max-w-[1440px] px-4 py-6 md:px-8">
          <Outlet />
        </main>
      </div>
      <Toaster />
    </div>
  )
}
