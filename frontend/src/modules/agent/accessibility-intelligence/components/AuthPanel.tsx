"use client";

import { useState } from "react";
import { Plus, X, Lock, Cookie, Key, Settings, Eye, EyeOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AccessibilityInput, AuthType, AuthConfig, OAuthAuth, CustomAuth } from "../types";

interface AuthPanelProps {
  form: AccessibilityInput;
  onChange: (form: AccessibilityInput) => void;
  onBack: () => void;
  onContinue: () => void;
}

const AUTH_TYPES: { value: AuthType; label: string; icon: React.ElementType; description: string }[] = [
  { value: "none", label: "No Authentication", icon: Lock, description: "Public website, no login required" },
  { value: "password", label: "Password Protected", icon: Key, description: "Simple password protection (e.g., staging sites)" },
  { value: "cookie", label: "Cookie-Based Auth", icon: Cookie, description: "Provide pre-authenticated session cookies" },
  { value: "oauth", label: "OAuth / Bearer Token", icon: Key, description: "Use OAuth access token or API key" },
  { value: "custom", label: "Custom Login Flow", icon: Settings, description: "Automated login with username/password form" },
];

function SectionCard({
  title,
  icon: Icon,
  action,
  children,
}: {
  title: string;
  icon: React.ElementType;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Icon className="w-5 h-5 text-orange-500" />
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            {title}
          </h3>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [show, setShow] = useState(false);
  
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <Input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="pr-10"
        />
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}

export function AuthPanel({ form, onChange, onBack, onContinue }: AuthPanelProps) {
  const authType = form.auth.type;
  const [cookies, setCookies] = useState<Array<{ name: string; value: string }>>([]);
  const [newCookieName, setNewCookieName] = useState("");
  const [newCookieValue, setNewCookieValue] = useState("");

  const setAuth = (auth: AuthConfig) => onChange({ ...form, auth });

  // Helper to get OAuth auth values safely
  const getOAuthAuth = (): OAuthAuth => {
    if (form.auth.type === "oauth") {
      return form.auth;
    }
    return { type: "oauth", token: "", tokenType: "Bearer" };
  };

  // Helper to get Custom auth values safely
  const getCustomAuth = (): CustomAuth => {
    if (form.auth.type === "custom") {
      return form.auth;
    }
    return {
      type: "custom",
      loginUrl: "",
      username: "",
      password: "",
    };
  };

  const addCookie = () => {
    if (newCookieName && newCookieValue) {
      const updated = [...cookies, { name: newCookieName, value: newCookieValue }];
      setCookies(updated);
      setAuth({ type: "cookie", cookies: updated });
      setNewCookieName("");
      setNewCookieValue("");
    }
  };

  const removeCookie = (index: number) => {
    const updated = cookies.filter((_, i) => i !== index);
    setCookies(updated);
    setAuth({ type: "cookie", cookies: updated });
  };

  const handleTypeChange = (type: AuthType) => {
    switch (type) {
      case "none":
        setAuth({ type: "none" });
        break;
      case "password":
        setAuth({ type: "password", password: "" });
        break;
      case "cookie":
        setAuth({ type: "cookie", cookies: [] });
        setCookies([]);
        break;
      case "oauth":
        setAuth({ type: "oauth", token: "", tokenType: "Bearer" });
        break;
      case "custom":
        setAuth({
          type: "custom",
          loginUrl: "",
          username: "",
          password: "",
        });
        break;
    }
  };

  return (
    <div className="space-y-6">
      {/* Auth Type Selection */}
      <SectionCard title="Authentication Type" icon={Lock}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {AUTH_TYPES.map((at) => (
            <button
              key={at.value}
              type="button"
              onClick={() => handleTypeChange(at.value)}
              className={`flex flex-col items-start p-4 rounded-lg border-2 transition-all text-left ${
                authType === at.value
                  ? "border-orange-500 bg-orange-50 dark:bg-orange-900/20"
                  : "border-border hover:border-orange-300"
              }`}
            >
              <at.icon className={`w-5 h-5 mb-2 ${authType === at.value ? "text-orange-500" : "text-muted-foreground"}`} />
              <span className="font-medium text-sm">{at.label}</span>
              <span className="text-xs text-muted-foreground mt-1">{at.description}</span>
            </button>
          ))}
        </div>
      </SectionCard>

      {/* Password Auth */}
      {authType === "password" && form.auth.type === "password" && (
        <SectionCard title="Password Protection" icon={Key}>
          <PasswordInput
            id="sitePassword"
            label="Site Password"
            value={form.auth.password}
            onChange={(v) => setAuth({ type: "password", password: v })}
            placeholder="Enter the password for the protected site"
          />
          <p className="text-xs text-muted-foreground">
            Used for sites with simple password protection (like Netlify or Vercel preview deployments)
          </p>
        </SectionCard>
      )}

      {/* Cookie Auth */}
      {authType === "cookie" && form.auth.type === "cookie" && (
        <SectionCard title="Session Cookies" icon={Cookie}>
          <p className="text-sm text-muted-foreground mb-4">
            Add cookies from an authenticated browser session. You can export cookies using browser dev tools.
          </p>
          
          <div className="flex gap-2 mb-4">
            <Input
              placeholder="Cookie name"
              value={newCookieName}
              onChange={(e) => setNewCookieName(e.target.value)}
            />
            <Input
              placeholder="Cookie value"
              value={newCookieValue}
              onChange={(e) => setNewCookieValue(e.target.value)}
            />
            <Button type="button" variant="outline" onClick={addCookie}>
              <Plus className="w-4 h-4" />
            </Button>
          </div>

          {cookies.length > 0 && (
            <div className="space-y-2">
              {cookies.map((c, i) => (
                <div key={i} className="flex items-center gap-2 p-2 bg-muted rounded-md">
                  <span className="font-mono text-sm flex-1 truncate">{c.name}</span>
                  <span className="text-muted-foreground">=</span>
                  <span className="font-mono text-sm flex-1 truncate">{c.value.substring(0, 20)}...</span>
                  <button type="button" onClick={() => removeCookie(i)}>
                    <X className="w-4 h-4 text-muted-foreground hover:text-destructive" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </SectionCard>
      )}

      {/* OAuth Auth */}
      {authType === "oauth" && form.auth.type === "oauth" && (
        <SectionCard title="OAuth / API Token" icon={Key}>
          {(() => {
            const oauth = getOAuthAuth();
            return (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="tokenType">Token Type</Label>
                    <Select
                      value={oauth.tokenType || "Bearer"}
                      onValueChange={(v) => setAuth({ 
                        type: "oauth", 
                        token: oauth.token, 
                        tokenType: v as "Bearer" | "Basic",
                        headerName: oauth.headerName 
                      })}
                    >
                      <SelectTrigger id="tokenType">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Bearer">Bearer Token</SelectItem>
                        <SelectItem value="Basic">Basic Auth</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="headerName">Header Name (Optional)</Label>
                    <Input
                      id="headerName"
                      value={oauth.headerName || ""}
                      onChange={(e) => setAuth({ 
                        type: "oauth", 
                        token: oauth.token, 
                        tokenType: oauth.tokenType,
                        headerName: e.target.value 
                      })}
                      placeholder="Authorization"
                    />
                  </div>
                </div>
                <PasswordInput
                  id="token"
                  label="Access Token"
                  value={oauth.token}
                  onChange={(v) => setAuth({ 
                    type: "oauth", 
                    token: v, 
                    tokenType: oauth.tokenType,
                    headerName: oauth.headerName 
                  })}
                  placeholder="Enter your OAuth access token"
                />
              </>
            );
          })()}
        </SectionCard>
      )}

      {/* Custom Login Flow */}
      {authType === "custom" && form.auth.type === "custom" && (
        <SectionCard
          title="Custom Login Configuration"
          icon={Settings}
          action={
            <Button
              variant="outline"
              size="sm"
              onClick={() => setAuth({
                type: "custom",
                loginUrl: (form.auth as CustomAuth).loginUrl || "",
                username: "standard_user",
                password: "secret_sauce",
                successIndicator: (form.auth as CustomAuth).successIndicator || "",
              })}
              className="text-xs gap-1.5"
            >
              Load Sample
            </Button>
          }
        >
          {(() => {
            const custom = getCustomAuth();
            return (
              <>
                <div className="mb-4 p-3 rounded-lg bg-orange-50 dark:bg-orange-900/20 border border-orange-200 dark:border-orange-800">
                  <div className="flex items-center gap-2 text-orange-700 dark:text-orange-300">
                    <Settings className="w-4 h-4" />
                    <span className="text-sm font-medium">Smart Auto-Detection</span>
                  </div>
                  <p className="text-xs text-orange-600 dark:text-orange-400 mt-1">
                    Login form fields (username, password, submit button) are automatically detected using Playwright MCP.
                    Just provide your credentials and we'll handle the rest.
                  </p>
                </div>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="loginUrl">Login Page URL (Optional)</Label>
                    <Input
                      id="loginUrl"
                      value={custom.loginUrl || ""}
                      onChange={(e) => setAuth({ ...custom, loginUrl: e.target.value })}
                      placeholder="Leave empty to use main website URL"
                    />
                    <p className="text-xs text-muted-foreground">
                      If your login page is different from the main URL, specify it here
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="username">Username / Email *</Label>
                      <Input
                        id="username"
                        value={custom.username}
                        onChange={(e) => setAuth({ ...custom, username: e.target.value })}
                        placeholder="test@example.com"
                        required
                      />
                    </div>
                    <PasswordInput
                      id="loginPassword"
                      label="Password *"
                      value={custom.password}
                      onChange={(v) => setAuth({ ...custom, password: v })}
                      placeholder="Enter password"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="successIndicator">Success Indicator (Optional)</Label>
                    <Input
                      id="successIndicator"
                      value={custom.successIndicator || ""}
                      onChange={(e) => setAuth({ ...custom, successIndicator: e.target.value })}
                      placeholder="CSS selector to verify login success, e.g., .dashboard, #main-content"
                    />
                    <p className="text-xs text-muted-foreground">
                      Element that appears after successful login (helps verify authentication worked)
                    </p>
                  </div>
                </div>
              </>
            );
          })()}
        </SectionCard>
      )}

      {/* Custom Headers */}
      <SectionCard title="Custom Headers (Optional)" icon={Settings}>
        <p className="text-sm text-muted-foreground mb-4">
          Add custom HTTP headers to include with each request.
        </p>
        <div className="text-xs text-muted-foreground">
          Custom headers can be configured in advanced settings if needed.
        </div>
      </SectionCard>

      {/* Navigation */}
      <div className="flex justify-between pt-4">
        <Button variant="outline" onClick={onBack}>
          Back
        </Button>
        <Button
          onClick={onContinue}
          className="bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700"
        >
          Continue to Review
        </Button>
      </div>
    </div>
  );
}
