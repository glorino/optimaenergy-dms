import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-black px-6 text-center text-white">
      <span
        aria-hidden
        className="relative mb-8 block h-20 w-20 rounded-full bg-brand"
      >
        <span className="absolute inset-[26%] rounded-full bg-black" />
        <span className="absolute inset-[40%] rounded-full bg-brand" />
      </span>

      <p className="text-[13px] font-bold uppercase tracking-[0.3em] text-brand">404</p>
      <h1 className="mt-3 text-3xl font-extrabold tracking-tight">Page not found</h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-ink-400">
        The page you are looking for does not exist, or you do not have permission
        to view it.
      </p>

      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link href="/dashboard" className="btn-primary px-5 py-2.5">
          Back to dashboard
        </Link>
        <Link href="/documents" className="btn-ghost border-white/20 bg-white/5 px-5 py-2.5 text-white hover:bg-white/10">
          Browse documents
        </Link>
      </div>
    </div>
  );
}
