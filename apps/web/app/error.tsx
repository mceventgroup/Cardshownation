"use client";

import Link from "next/link";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="container-narrow py-16">
      <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-10" role="alert">
        <h1 className="text-3xl font-semibold text-slate-950">This page couldn’t load.</h1>
        <p className="mt-4 leading-7 text-slate-600">Please try again. If the problem continues, contact support with the page you were trying to open.</p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <button type="button" onClick={reset} className="min-h-12 rounded-full bg-brand-600 px-6 py-3 font-semibold text-white hover:bg-brand-700">Try again</button>
          <Link href="/contact" className="inline-flex min-h-12 items-center justify-center rounded-full border border-slate-300 px-6 py-3 font-semibold text-slate-700">Contact support</Link>
        </div>
      </div>
    </div>
  );
}
