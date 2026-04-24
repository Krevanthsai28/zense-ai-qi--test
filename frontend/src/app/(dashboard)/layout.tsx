import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { RouteGuard } from "@/modules/auth/components/RouteGuard";
import { Toaster } from "sonner";

export default function DashboardGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteGuard>
      <DashboardLayout>{children}</DashboardLayout>
      <Toaster position="bottom-right" richColors closeButton />
    </RouteGuard>
  );
}
