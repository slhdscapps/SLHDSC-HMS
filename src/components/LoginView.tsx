import React from 'react';
import { ShieldCheck, Activity, ArrowRight, FileHeart, Pill, FlaskConical } from 'lucide-react';
import { ThemeToggleButton } from '../lib/theme';

export function LoginView({
  onSignIn,
  loading,
  error,
}: {
  onSignIn: () => void;
  loading: boolean;
  error: string | null;
}) {
  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[#F8FAFC] dark:bg-[#0B1120]">
      {/* Left Architectural Image Panel */}
      <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#0F172A]">
        <img
          src="/src/assets/images/hospital_login_lobby_1797746505794.jpg"
          alt="Shri Lakshmi Hospital & Diabetes Specialty Center reception"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0F172A]/85 via-[#0F172A]/30 to-[#0F172A]/20" />
        <div className="relative z-10 p-10">
          <div className="flex items-center gap-2.5 text-white">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#14B8A6] to-[#0284C7] shadow-md flex items-center justify-center">
              <Activity className="w-5 h-5" />
            </div>
            <span className="text-base font-semibold tracking-tight leading-snug">Shri Lakshmi Hospital &amp; Diabetes Specialty Center</span>
          </div>
        </div>
        <div className="relative z-10 p-10 max-w-lg text-white">
          <h1 className="text-3xl font-semibold tracking-tight leading-tight mb-4 [text-wrap:balance]">
            One friendly, connected workspace for care and operations.
          </h1>
          <p className="text-sm text-white/85 leading-relaxed mb-8">
            Unify patient EMR, OPD and IPD wards, pharmacy POS, laboratory diagnostics,
            distributor ledgers, and accounting under role-based access control.
          </p>
          <div className="grid grid-cols-3 gap-4 border-t border-white/25 pt-6 text-xs text-white/90">
            <div className="flex flex-col gap-1">
              <FileHeart className="w-4 h-4 text-[#7DD3FC]" />
              <span className="font-medium text-white">Unified EMR</span>
              <span className="text-white/75">Full timeline</span>
            </div>
            <div className="flex flex-col gap-1">
              <Pill className="w-4 h-4 text-[#6EE7B7]" />
              <span className="font-medium text-white">Shri Lakshmi Pharmacy</span>
              <span className="text-white/75">POS &amp; suppliers</span>
            </div>
            <div className="flex flex-col gap-1">
              <FlaskConical className="w-4 h-4 text-[#FCD34D]" />
              <span className="font-medium text-white">Shri Lakshmi Diagnostics</span>
              <span className="text-white/75">Reports &amp; lab</span>
            </div>
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="relative flex flex-col justify-center items-center px-6 py-12 sm:px-12 bg-gradient-to-br from-[#F0FDFA] via-[#F8FAFC] to-[#F0F9FF] dark:from-[#0B1120] dark:via-[#0F172A] dark:to-[#0B1120]">
        <div className="absolute top-5 right-5">
          <ThemeToggleButton showLabel />
        </div>
        <div className="w-full max-w-md">
          <div className="flex items-center gap-2.5 lg:hidden mb-8">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0F766E] to-[#0284C7] text-white flex items-center justify-center">
              <Activity className="w-5 h-5" />
            </div>
            <span className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] tracking-tight leading-snug">Shri Lakshmi Hospital &amp; Diabetes Specialty Center</span>
          </div>

          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#0F766E] dark:text-[#2DD4BF] mb-2">
            Staff &amp; Admin Portal
          </p>
          <h2 className="text-2xl font-semibold text-[#0F172A] dark:text-[#F1F5F9] tracking-tight mb-2">
            Hospital Staff &amp; Admin Sign In
          </h2>
          <p className="text-sm text-[#5B6B7F] dark:text-[#94A3B8] mb-8 leading-relaxed">
            Sign in with your authorized hospital staff or administrator Google account to
            access your assigned modules across clinical records, billing, pharmacy, and
            laboratory operations.
          </p>

          <div className="bg-white dark:bg-[#111827] border border-[#DCE6EE] dark:border-[#1E293B] rounded-2xl p-6 shadow-sm">
            {error && (
              <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-red-50 dark:bg-[#DC2626]/15 border border-red-200 dark:border-[#DC2626]/40 text-xs text-red-700 dark:text-[#FCA5A5]">
                {error}
              </div>
            )}

            <button
              onClick={onSignIn}
              disabled={loading}
              className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-[#0F766E] via-[#0D9488] to-[#0284C7] text-white text-sm font-medium hover:brightness-105 shadow-sm shadow-teal-900/15 transition-all cursor-pointer disabled:opacity-60"
            >
              <span>{loading ? 'Signing in...' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="mt-6 pt-5 border-t border-[#E2E8F0] dark:border-[#1E293B] flex items-start gap-2.5 text-xs text-[#64748B] dark:text-[#94A3B8]">
              <ShieldCheck className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Protected by verified Google identity checks, granular role-based module
                permissions, and immutable activity audit logging across all hospital operations.
              </p>
            </div>
          </div>

          <p className="text-xs text-[#94A3B8] dark:text-[#64748B] mt-6 text-center">
            Shri Lakshmi Hospital &amp; Diabetes Specialty Center · Staff &amp; Admin Portal
          </p>
        </div>
      </div>
    </div>
  );
}
