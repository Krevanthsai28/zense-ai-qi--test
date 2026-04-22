"use client";

import { useSector } from "@/modules/sector";
import { OnboardingHome } from "@/modules/agent/components/OnboardingHome";
import { SectorLanding } from "@/modules/sector/components/SectorLanding";

export default function HomePage() {
  const { sector } = useSector();

  if (!sector) return <SectorLanding />;
  return <OnboardingHome />;
}
