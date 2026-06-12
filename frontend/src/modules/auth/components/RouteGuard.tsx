"use client";

import { useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import loadingGif from "@/assets/loading-zensar-ai.gif";
import { useAuth } from "../hooks/use-auth";
import type { Role } from "../types";

interface RouteGuardProps {
  children: React.ReactNode;
  allowedRoles?: Role[];
  fallback?: React.ReactNode;
}

export function RouteGuard({
  children,
  allowedRoles,
  fallback,
}: RouteGuardProps) {
  const { isAuthenticated, isLoading, hasRole } = useAuth();
  const router = useRouter();
  const [, startTransition] = useTransition();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      startTransition(() => router.replace("/login"));
    }
  }, [isLoading, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !isAuthenticated) {
    return (
      fallback ?? (
        <div className="flex h-screen items-center justify-center bg-background">
          <Image src={loadingGif} alt="Loading…" width={160} height={160} unoptimized loading="eager" />
        </div>
      )
    );
  }

  if (allowedRoles && !hasRole(allowedRoles)) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="text-center">
          <h2 className="text-xl font-semibold text-foreground">
            Access Denied
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            You don&apos;t have permission to view this page.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
