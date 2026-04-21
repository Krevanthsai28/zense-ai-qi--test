import '@/app/globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import AppShell from '@/components/common/AppShell';
import { ControlPlaneProvider } from '@/components/common/ControlPlaneContext';
import { IntegrationProvider } from '@/components/common/IntegrationContext';
import { ProjectStoreProvider } from '@/components/common/ProjectStoreContext';
import { SessionProvider } from '@/components/common/SessionContext';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'ZenseAI.QI — Quality Intelligence Platform',
  description: 'Multi-agent AI platform for quality intelligence, test automation, and predictive analytics',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Prevent flash of wrong theme */}
        <script dangerouslySetInnerHTML={{ __html: `(function(){try{var t=localStorage.getItem('zqi-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme:dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})()` }} />
      </head>
      <body className={inter.className}>
        <ControlPlaneProvider>
          <IntegrationProvider>
            <ProjectStoreProvider>
              <SessionProvider>
                <AppShell>{children}</AppShell>
              </SessionProvider>
            </ProjectStoreProvider>
          </IntegrationProvider>
        </ControlPlaneProvider>
      </body>
    </html>
  );
}