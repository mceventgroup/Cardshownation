import type { Metadata } from "next";
import Link from "next/link";
import {
  Home,
  Facebook,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Map,
  RefreshCw,
  ShieldCheck,
  Send,
  Upload,
  Users,
} from "lucide-react";
import { logoutAdmin } from "@/app/admin/actions";
import { WorkspaceShell } from "@/components/layout/workspace-shell";
import { MobileMenu } from "@/components/layout/mobile-menu";

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const navItems = [
    { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
    { href: "/admin/floorplanner", label: "Floorplanner", icon: Map },
    { href: "/admin/submissions", label: "Submissions", icon: Send },
    { href: "/admin/shows", label: "All Shows", icon: ListChecks },
    { href: "/admin/facebook", label: "Facebook Posts", icon: Facebook },
    { href: "/admin/data-quality", label: "Data Quality", icon: ShieldCheck },
    { href: "/admin/promoters", label: "Promoters", icon: Users },
    { href: "/admin/users", label: "Users", icon: Users },
    { href: "/admin/import", label: "Import CSV", icon: Upload },
    { href: "/admin/imports", label: "Auto-Import", icon: RefreshCw },
  ];

  return (
    <WorkspaceShell
      homeHref="/admin"
      brand="CSN Admin"
      subtitle="Launch restricted internal apps from here."
      launchHref="/admin/floorplanner"
      launchLabel="Launch Floorplanner"
      mobileHeader={
        <header className="sticky top-0 z-40 border-b border-slate-200 bg-white md:hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3">
            <div className="min-w-0">
              <Link href="/admin" className="text-sm font-bold text-slate-900">CSN Admin</Link>
              <p className="mt-0.5 text-xs text-slate-400">Card Show Nation</p>
            </div>
            <MobileMenu>
              <nav aria-label="Admin navigation" className="space-y-1">
                {navItems.map(({ href, label, icon: Icon }) => (
                  <Link key={href} href={href} className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {label}
                  </Link>
                ))}
                <div className="my-1 border-t border-slate-100" />
                <Link href="/" className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
                  <Home className="h-4 w-4" aria-hidden="true" />
                  Main website
                </Link>
                <form action={logoutAdmin}>
                  <button type="submit" className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100">
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Log out
                  </button>
                </form>
              </nav>
            </MobileMenu>
          </div>
        </header>
      }
      desktopSidebar={
        <aside className="hidden w-56 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="border-b border-slate-100 px-4 py-5">
          <Link href="/admin" className="text-sm font-bold text-slate-900">
            CSN Admin
          </Link>
          <p className="mt-0.5 text-xs text-slate-400">Card Show Nation</p>
        </div>
        <nav className="flex-1 space-y-0.5 px-3 py-4">
          {navItems.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="border-t border-slate-100 px-3 py-4">
          <Link
            href="/"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-400 transition-colors hover:text-slate-600"
          >
            Back to site
          </Link>
          <form action={logoutAdmin} className="mt-2">
            <button
              type="submit"
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <LogOut className="h-4 w-4" />
              Log out
            </button>
          </form>
        </div>
      </aside>
      }
    >
      {children}
    </WorkspaceShell>
  );
}
