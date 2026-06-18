import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { RouteGuard } from "@/modules/auth/components/RouteGuard";
import { IntegrationProvider } from "@/modules/integrations/context/integration-context";
import { Toaster } from "sonner";

export default function DashboardGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <RouteGuard>
      <IntegrationProvider>
        <DashboardLayout>{children}</DashboardLayout>
      </IntegrationProvider>
      <Toaster position="top-right" richColors closeButton />
    </RouteGuard>
  );
}
