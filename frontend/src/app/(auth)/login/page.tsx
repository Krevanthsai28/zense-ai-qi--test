"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/modules/auth/hooks/use-auth";
import type { Role } from "@/modules/auth/types";
import zensarLogo from "@/assets/zensar_logo_wht.png";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();

  const handleLogin = (role: Role) => {
    login(role);
    router.push("/");
  };

  return (
    <div className="space-y-8 text-center">
      <div>
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-full border-2 border-primary bg-gradient-to-br from-primary to-secondary mb-4">
          <Image src={zensarLogo} alt="Zensar" height={28} className="object-contain" />
        </div>
        <h1 className="text-2xl font-bold">Sign in to ZenseAI.QI</h1>
        <p className="text-sm text-muted-foreground mt-2">
          Mock authentication - select a role to continue
        </p>
      </div>

      <div className="space-y-3">
        {(["admin", "manager", "tester", "viewer"] as Role[]).map((role) => (
          <Button
            key={role}
            variant="outline"
            className="w-full capitalize"
            onClick={() => handleLogin(role)}
          >
            Sign in as {role}
          </Button>
        ))}
      </div>
    </div>
  );
}
