import { redirect } from "next/navigation";
import Image from "next/image";
import { getSession } from "@/lib/auth";
import { FadeIn } from "@/components/motion";
import RotatingCaption from "@/components/rotating-caption";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; reason?: string }>;
}) {
  const user = await getSession();
  const params = await searchParams;
  if (user) redirect("/dashboard");

  return (
    <div className="relative min-h-screen bg-black text-white">
      {/* Brand backdrop */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div className="absolute -left-40 -top-40 h-[520px] w-[520px] rounded-full bg-brand/25 blur-[120px]" />
        <div className="absolute -bottom-52 -right-32 h-[560px] w-[560px] rounded-full bg-brand/10 blur-[130px]" />
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)",
            backgroundSize: "56px 56px",
          }}
        />
      </div>

      <div className="relative grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
        {/* ---------------------------------------------------------- Left */}
        <div className="hidden flex-col justify-between p-12 lg:flex">
          {/* Logo: width-driven with an intrinsic-ratio height, so it can
              never stretch — object-contain keeps the mark crisp. */}
          <Image
            src="/logo.jpeg"
            alt="Optima Energy Resources"
            width={1080}
            height={533}
            priority
            className="h-auto w-full max-w-[400px] object-contain object-left"
          />

          <FadeIn delay={0.1} className="max-w-lg">
            <span className="badge bg-brand/15 text-brand ring-brand/40">
              Document Management &amp; e-Filing
            </span>
            <h1 className="mt-5 text-[42px] font-extrabold leading-[1.08] tracking-tight">
              Every file,
              <br />
              <span className="text-brand">digitised</span> and
              <br />
              exactly where it belongs.
            </h1>
            <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-300">
              Retire the shelved arch files. AGO and PMS waybills, stock reports,
              supplier leases and correspondence — filed by department, searchable
              in seconds, and protected by role-based access.
            </p>

            <div className="mt-9 grid grid-cols-3 gap-4 border-t border-white/10 pt-7">
              {[
                { k: "AGO · PMS", v: "Product-coded" },
                { k: "Per year", v: "Instant filtering" },
                { k: "Per department", v: "Strict RBAC" },
              ].map((x) => (
                <div key={x.k}>
                  <p className="text-[13px] font-bold text-white">{x.k}</p>
                  <p className="mt-1 text-[11px] uppercase tracking-wider text-ink-400">
                    {x.v}
                  </p>
                </div>
              ))}
            </div>
          </FadeIn>

          <p className="text-xs text-ink-500">
            © {new Date().getFullYear()} Optima Energy Resources. All rights reserved.
          </p>
        </div>

        {/* --------------------------------------------------------- Right */}
        <div className="flex items-center justify-center bg-white px-6 py-14 text-ink-900 sm:px-10">
          <div className="w-full max-w-[420px] animate-fade-in">
            <div className="mb-8 lg:hidden">
              <Image
                src="/icon.png"
                alt=""
                aria-hidden
                width={44}
                height={44}
                className="h-11 w-11 rounded-full"
              />
            </div>

            <h2 className="text-[26px] font-extrabold tracking-tight text-black">
              Sign in
            </h2>
            <div className="mt-1.5 min-h-[40px] text-sm text-ink-500">
              <RotatingCaption
                className="text-sm text-ink-500"
                captions={[
                  "Use the credentials issued by your administrator.",
                  "Every AGO and PMS record — filed, secured and one search away.",
                  "Department-scoped access: you only see what belongs to your team.",
                  "From the archive binder to the cloud — nothing gets lost.",
                  "File once. Find instantly — by year, type, product or reference.",
                  "Your records, your department, your permissions.",
                  "Secured by design — every view and download is logged.",
                ]}
              />
            </div>

            {params.reason === "expired" && (
              <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] font-medium text-amber-800">
                Your session expired. Please sign in again.
              </div>
            )}
            {params.reason === "forbidden" && (
              <div className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] font-medium text-red-700">
                You don&apos;t have permission to view that page.
              </div>
            )}
            {params.reason === "password" && (
              <div className="mt-5 rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-[13px] font-medium text-sky-800">
                Please set a new password before continuing.
              </div>
            )}

            <div className="mt-7">
              <LoginForm />
            </div>

            <p className="mt-8 border-t border-ink-100 pt-5 text-center text-[12px] leading-relaxed text-ink-400">
              Access is restricted to authorised Optima Energy Resources personnel.
              <br />
              All activity is logged.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
