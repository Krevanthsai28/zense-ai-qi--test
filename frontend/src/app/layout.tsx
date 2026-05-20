import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AuthProvider } from "@/modules/auth/store/auth-context";
import { SectorProvider } from "@/modules/sector";
import { LLMConfigSync } from "@/modules/integrations/components/LLMConfigSync";
import { RiaProvider, RiaSidebar, RiaPageTracker, RiaFloatingLauncher } from "@/modules/ria";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "ZenseAI.QI - AI-Powered Quality Intelligence",
  description:
    "AI-Powered QA Workflow Platform automating the entire QA lifecycle",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <AuthProvider>
          <SectorProvider>
            <RiaProvider>
              <LLMConfigSync />
              <RiaPageTracker />
              {children}
              <RiaSidebar />
              <RiaFloatingLauncher />
            </RiaProvider>
          </SectorProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
