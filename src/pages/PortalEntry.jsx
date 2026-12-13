import React, { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GraduationCap, Shield, Users, BookOpen, Heart, ChevronRight, ArrowRight } from 'lucide-react';
import { clearThemeColor } from '@/lib/themeColor';

const PORTALS = [
  {
    key: 'admin',
    name: 'Admin Portal',
    description: 'School administration & management',
    icon: Shield,
    to: '/login/admin',
  },
  {
    key: 'staff',
    name: 'Staff Portal',
    description: 'Teachers & staff access',
    icon: Users,
    to: '/login/staff',
  },
  {
    key: 'student',
    name: 'Student Portal',
    description: 'Student academic portal',
    icon: BookOpen,
    to: '/login/student',
  },
  {
    key: 'parent',
    name: 'Parent Portal',
    description: "Monitor your child's progress",
    icon: Heart,
    to: '/login/parent',
  },
];

const FEATURES = [
  { icon: Shield, title: 'School Management', text: 'Administrative control over students, staff, classes, and branches.' },
  { icon: BookOpen, title: 'Academic Tools', text: 'Score entry, result generation, CBT exams, and report cards in one place.' },
  { icon: Users, title: 'Communication', text: 'Built-in messaging and notifications keep everyone connected and informed.' },
  { icon: Heart, title: 'Parent Engagement', text: 'Parents track attendance, results, and fees in real time from any device.' },
];

export default function PortalEntry() {
  const navigate = useNavigate();

  useEffect(() => { clearThemeColor(); }, []);

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-background flex flex-col">
      {/* ── Top Bar (3-zone contract: Brand — Links — 1 Primary Action) ── */}
      <nav className="sticky top-0 z-40 bg-card/90 backdrop-blur-md border-b border-border/80 safe-area-top">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 sm:gap-8">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-8 h-8 rounded-xl bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center">
              <GraduationCap className="w-4 h-4" strokeWidth={2} />
            </div>
            <span className="font-bold text-base text-foreground tracking-tight whitespace-nowrap">PaxoraEdu</span>
          </div>

          <div className="hidden md:flex items-center gap-6 text-xs font-medium text-muted-foreground">
            <a href="#portals" className="hover:text-foreground transition-colors whitespace-nowrap">Portals</a>
            <a href="#features" className="hover:text-foreground transition-colors whitespace-nowrap">Capabilities</a>
            <Link to="/privacy" className="hover:text-foreground transition-colors whitespace-nowrap">Privacy</Link>
            <Link to="/terms" className="hover:text-foreground transition-colors whitespace-nowrap">Terms</Link>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => navigate('/login/admin')}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground text-xs font-semibold hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              Sign In
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section className="max-w-6xl mx-auto w-full px-4 sm:px-6 pt-8 sm:pt-16 pb-8 sm:pb-12 text-center">
        <p className="text-xs font-semibold tracking-wider uppercase text-primary mb-2.5">
          School Management Platform
        </p>
        <h1 className="text-2xl sm:text-5xl font-bold text-foreground tracking-tight max-w-2xl mx-auto leading-tight text-balance">
          Education management, beautifully unified.
        </h1>
        <p className="text-xs sm:text-base text-muted-foreground mt-3 max-w-xl mx-auto text-balance">
          Manage students, staff, academics, finance, and multi-campus operations from one secure, mobile-ready workspace.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-2.5 sm:gap-3 mt-6 sm:mt-8 max-w-md sm:max-w-none mx-auto">
          <button
            type="button"
            onClick={() => navigate('/login/admin')}
            className="inline-flex items-center gap-2 h-11 px-6 rounded-full bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground text-xs sm:text-sm font-semibold hover:opacity-90 transition-opacity w-full sm:w-auto justify-center"
          >
            Open Admin Portal
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              const el = document.getElementById('portals');
              el?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="inline-flex items-center gap-2 h-11 px-6 rounded-full border border-border bg-card text-foreground text-xs sm:text-sm font-semibold hover:bg-muted transition-colors w-full sm:w-auto justify-center"
          >
            Select Your Role
          </button>
        </div>
      </section>

      {/* ── Portal Selection (prioritized right below hero for mobile thumb access) ── */}
      <section id="portals" className="max-w-6xl mx-auto w-full px-4 sm:px-6 pb-10 sm:pb-16">
        <div className="text-center mb-5 sm:mb-8">
          <h2 className="text-lg sm:text-2xl font-bold text-foreground tracking-tight">Choose your portal</h2>
          <p className="text-xs sm:text-sm text-muted-foreground mt-1">Select the workspace that matches your role.</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-3xl mx-auto">
          {PORTALS.map((portal) => {
            const Icon = portal.icon;
            return (
              <button
                key={portal.key}
                type="button"
                onClick={() => navigate(portal.to)}
                className="group flex w-full items-center gap-3.5 rounded-2xl bg-card border border-border/80 p-4 hover:border-primary/40 hover:bg-muted/20 active:scale-[0.99] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 text-left shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted/70 text-foreground group-hover:bg-slate-900 group-hover:text-white dark:group-hover:bg-primary transition-colors">
                  <Icon className="h-5 w-5" strokeWidth={2} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold text-foreground leading-snug">{portal.name}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-snug line-clamp-2">{portal.description}</p>
                </div>
                <ChevronRight className="h-4 w-4 text-muted-foreground/60 group-hover:text-foreground group-hover:translate-x-0.5 transition-all shrink-0" />
              </button>
            );
          })}
        </div>
      </section>

      {/* ── Features ── */}
      <section id="features" className="max-w-6xl mx-auto w-full px-4 sm:px-6 pb-12 sm:pb-20">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
          {FEATURES.map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="card flex flex-col justify-between">
                <div>
                  <div className="w-10 h-10 rounded-xl bg-muted/70 text-foreground flex items-center justify-center mb-3">
                    <Icon className="w-4 h-4" />
                  </div>
                  <h3 className="text-sm font-semibold text-foreground">{f.title}</h3>
                  <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">{f.text}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-border mt-auto safe-area-bottom">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-slate-900 text-white dark:bg-primary dark:text-primary-foreground flex items-center justify-center">
              <GraduationCap className="w-4 h-4" strokeWidth={1.75} />
            </div>
            <span className="text-sm font-semibold text-foreground">PaxoraEdu</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-muted-foreground">
            <span>© {new Date().getFullYear()} PaxoraEdu</span>
            <Link to="/privacy" data-compact="true" className="hover:text-foreground transition-colors">Privacy</Link>
            <Link to="/terms" data-compact="true" className="hover:text-foreground transition-colors">Terms</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}