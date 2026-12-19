import Link from "next/link";
import { QrCode, ShieldCheck, KeyRound, UserCheck, Smartphone, ArrowRight } from "lucide-react";
import { GoogleBar, GoogleDots } from "@/components/GoogleBrand";

export default function HomePage() {
  return (
    <main className="flex-1 flex flex-col bg-[#F8FAFD] text-[#202124]">
      <GoogleBar />

      <div className="flex-1 flex items-center justify-center px-5 py-10 sm:py-14">
        <div className="max-w-4xl w-full space-y-9">
          {/* Header */}
          <div className="text-center space-y-4">
            <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-white border border-slate-200 shadow-xs text-xs font-semibold text-slate-700">
              <GoogleDots />
              <span>GDG on Campus · AASTU · Beginner Web Track</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900">
              Class Attendance Check-In
            </h1>

            <p className="text-slate-600 max-w-2xl mx-auto text-sm sm:text-base leading-relaxed">
              Welcome to the Beginner Web Development Track attendance portal. Students can check in live during class, and mentors can display today&apos;s QR code and manage attendance.
            </p>
          </div>

          {/* Role Cards */}
          <div className="grid sm:grid-cols-2 gap-6">
            <Link
              href="/checkin"
              className="group relative rounded-2xl bg-white border border-slate-200 shadow-sm hover:shadow-md hover:border-[#4285F4]/60 transition overflow-hidden flex flex-col justify-between p-6"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-[#4285F4]" />
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-xl bg-[#E8F0FE] text-[#1A73E8] flex items-center justify-center">
                    <QrCode className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full bg-[#E8F0FE] text-[#1967D2]">
                    For Students
                  </span>
                </div>

                <div>
                  <h2 className="text-xl font-bold text-slate-900 group-hover:text-[#1A73E8] transition">
                    Mark Your Attendance
                  </h2>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    In class right now? Scan the QR code on the projector—or enter the 6-digit class code—with your ETS Student ID.
                  </p>
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-sm font-semibold text-[#1A73E8]">
                <span>Open Student Check-In</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </Link>

            <Link
              href="/mentor"
              className="group relative rounded-2xl bg-white border border-slate-200 shadow-sm hover:shadow-md hover:border-[#34A853]/60 transition overflow-hidden flex flex-col justify-between p-6"
            >
              <div className="absolute top-0 inset-x-0 h-1 bg-[#34A853]" />
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <div className="w-11 h-11 rounded-xl bg-[#E6F4EA] text-[#137333] flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-semibold uppercase tracking-wide px-2.5 py-1 rounded-full bg-[#E6F4EA] text-[#137333]">
                    For Mentors
                  </span>
                </div>

                <div>
                  <h2 className="text-xl font-bold text-slate-900 group-hover:text-[#137333] transition">
                    Mentor Console &amp; QR Screen
                  </h2>
                  <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                    Start today&apos;s session, project the live QR and 6-digit code, register new students, and save attendance to the sheet.
                  </p>
                </div>
              </div>

              <div className="mt-5 pt-4 border-t border-slate-100 flex items-center justify-between text-sm font-semibold text-[#137333]">
                <span>Open Mentor View</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </div>
            </Link>
          </div>

          {/* Clear How-It-Works Strip */}
          <div className="grid sm:grid-cols-3 gap-4">
            <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#E8F0FE] text-[#1A73E8] flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900">1. Scan or Use 6-Digit Code</h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Scan the QR right in the browser or type the 6-digit code shown below it.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#FEF7E0] text-[#B06000] flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900">2. Confirm Your ETS ID</h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Enter your Student ID (like ETS0056/18) and check your name and group.
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white border border-slate-200 p-4 flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#FCE8E6] text-[#C5221F] flex items-center justify-center shrink-0">
                <UserCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-slate-900">3. One Phone Per Student</h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Each phone records attendance for one student per class to keep records fair.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
