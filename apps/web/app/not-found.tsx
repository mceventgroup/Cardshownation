import Link from "next/link";

export default function NotFound() {
  return (
    <div className="container-narrow py-16 sm:py-24">
      <div className="rounded-[2rem] border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
        <p className="text-sm font-semibold uppercase tracking-[0.2em] text-brand-700">404 · Page not found</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">Let’s find your next card show.</h1>
        <p className="mt-4 text-base leading-7 text-slate-600">This page is unavailable or the link has changed. Search the directory for upcoming shows, or return to the homepage.</p>
        <div className="mt-7 flex flex-col gap-3 sm:flex-row">
          <Link href="/card-shows" className="inline-flex min-h-12 items-center justify-center rounded-full bg-brand-600 px-6 py-3 font-semibold text-white hover:bg-brand-700">Find card shows</Link>
          <Link href="/" className="inline-flex min-h-12 items-center justify-center rounded-full border border-slate-300 px-6 py-3 font-semibold text-slate-700 hover:bg-slate-50">Go to homepage</Link>
        </div>
        <p className="mt-6 text-sm text-slate-600">Need help? <Link href="/contact" className="font-semibold text-brand-700 underline underline-offset-4">Contact support</Link>.</p>
      </div>
    </div>
  );
}
