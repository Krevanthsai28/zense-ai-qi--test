import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { RouteGuard } from "@/modules/auth/components/RouteGuard";

export default function DashboardGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteGuard>
      <DashboardLayout>{children}</DashboardLayout>
    </RouteGuard>
  );
}
