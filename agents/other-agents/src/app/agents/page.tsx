'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Dashboard } from '@/components/dashboard/Dashboard';

export default function AgentsPage() {
  const router = useRouter();

  return (
    <main className="min-h-screen zqi-bg-mesh">
      <div className="zqi-particles" aria-hidden="true" />

      <div className="relative z-10">
        <Dashboard
          mode="individual"
          onBack={() => router.push('/')}
        />
      </div>
    </main>
  );
}
