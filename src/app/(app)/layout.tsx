import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { unreadCount } from "@/lib/notifications";
import { ToastProvider } from "@/components/toast";
import Sidebar from "@/components/sidebar";
import Topbar from "@/components/topbar";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  if (!user) redirect("/login?reason=expired");

  const unread = await unreadCount(user);

  return (
    <ToastProvider>
      <div className="min-h-screen bg-ink-50">
        <Sidebar user={user} />
        <div className="lg:pl-[248px]">
          <Topbar user={user} unread={unread} />
          <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <div className="animate-fade-in">{children}</div>
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}
