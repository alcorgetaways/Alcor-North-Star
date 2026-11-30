import { useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUpRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { NorthStarMark } from "@/components/NorthStarMark";
import { APP_NAME } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Sign in — Alcor North Star" },
      { name: "description", content: "Secure sign-in for the Alcor North Star internal platform." },
      { property: "og:title", content: "Sign in — Alcor North Star" },
      { property: "og:description", content: "Secure sign-in for Alcor North Star." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  useEffect(() => {
    try {
      localStorage.removeItem("ns_recent_logins");
    } catch { /* local storage may be unavailable */ }
  }, []);

  const { data: setupRequired } = useQuery({
    queryKey: ["setup-required"],
    queryFn: async () => {
      const { data } = await supabase.rpc("setup_required");
      return Boolean(data);
    },
  });

  const isSetup = Boolean(setupRequired);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (data.session) navigate({ to: "/" });
    });
  }, [navigate]);


  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (isSetup) {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName },
            emailRedirectTo: window.location.origin,
          },
        });
        if (error) throw error;
        toast.success("Admin account created. Signing you in…");
        await supabase.auth.signInWithPassword({ email, password });
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      }
      navigate({ to: "/" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="night-ground relative flex min-h-screen items-center justify-center overflow-hidden p-3 sm:p-5 lg:h-[100svh] lg:min-h-0 lg:overflow-hidden lg:p-4">
                  <div className="relative mx-auto grid min-h-[calc(100vh-2rem)] w-full max-w-6xl overflow-hidden rounded-[18px] border border-white/16 bg-white/[0.07] shadow-[0_20px_50px_rgba(0,0,0,0.25)] backdrop-blur-[16px] backdrop-saturate-[1.3] lg:h-full lg:min-h-0 lg:grid-cols-[1.04fr_0.96fr]">
        <section className="relative flex min-h-[250px] flex-col justify-between overflow-hidden bg-[#0a2445] p-6 text-white sm:min-h-[280px] sm:p-8 lg:min-h-0 lg:p-10">
          <img src="/images/alcor-resort-dashboard-hero.webp" alt="" aria-hidden="true" loading="eager" fetchPriority="high" decoding="async" className="absolute inset-0 h-full w-full object-cover object-center opacity-80" />
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-br from-[#0a2445]/95 via-[#0e2f5a]/60 to-[#0e2f5a]/20" />
          <div className="relative flex items-center gap-3">
            <NorthStarMark className="h-9 w-9 shrink-0 text-gold" />
            <div>
              <p className="font-display text-xl leading-tight">{APP_NAME}</p>
              <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.18em] text-[#d8ae49]">Growth for extraordinary stays</p>
            </div>
          </div>
          <div className="relative mt-8 max-w-lg">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.18em] text-[#f1d9a0]">Alcor Getaways · Hotel growth platform</p>
            <h2 className="font-display text-4xl font-medium leading-[1.06] sm:text-[54px]">Every hotel.<br />One clear view.</h2>
            <p className="mt-4 max-w-md text-sm leading-relaxed text-white/80 sm:text-base">Launch, performance and team operations for hotels, brought together in one workspace.</p>
          </div>
          <div className="relative mt-7 hidden items-center gap-2 text-xs text-white/75 sm:flex">
            <span className="rounded-full border border-white/20 bg-black/15 px-3 py-1.5">Launch</span>
            <span className="h-px w-5 bg-gold/70" />
            <span className="rounded-full border border-white/20 bg-black/15 px-3 py-1.5">Performance</span>
            <span className="h-px w-5 bg-gold/70" />
            <span className="rounded-full border border-white/20 bg-black/15 px-3 py-1.5">Growth</span>
          </div>
        </section>

        <section className="flex items-center justify-center px-6 py-7 text-[#f3f5f9] sm:px-10 sm:py-9 lg:min-h-0 lg:px-10 lg:py-5 [&_label]:text-[#f3f5f9]">
          <form method="post" action="/auth" onSubmit={handleSubmit} className="w-full max-w-md space-y-4">
            <div className="mb-5">
              <div className="mb-4 inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.18em] text-[#f1d9a0]">
                <ShieldCheck className="h-4 w-4" /> Secure sign-in
              </div>
              <h1 className="font-display text-3xl font-medium text-white">{isSetup ? "Set up your workspace" : "Welcome back"}</h1>
              <p className="mt-2 text-sm leading-relaxed text-[#b9c4d6]">{isSetup ? "Create the first administrator account to get started." : "Sign in to continue to your Alcor North Star workspace."}</p>
              {isSetup ? <p className="mt-3 text-sm text-[#b9c4d6]">This account becomes the platform administrator.</p> : null}
            </div>

            {isSetup ? (
              <div className="space-y-2">
                <Label htmlFor="fullName">Full name</Label>
                <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required placeholder="Jane Doe" className="h-11 rounded-[10px] border-white/20 bg-white/90 text-[#2f2f2f]" />
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="you@example.com" className="h-11 rounded-[10px] border-white/20 bg-white/90 text-[#2f2f2f] shadow-sm" />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="password">Password</Label>
                {!isSetup ? (
                  <button type="button" className="text-sm font-medium text-[#f1d9a0] underline-offset-4 transition-colors hover:text-white hover:underline" disabled={busy} onClick={async () => {
                    const addr = email.trim();
                    if (!addr) { toast.error("Enter your email first"); return; }
                    setBusy(true);
                    try {
                      const { error } = await supabase.auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/reset-password` });
                      if (error) { toast.error(error.message); return; }
                      toast.success("Check your email for a reset link");
                    } finally { setBusy(false); }
                  }}>Forgot password?</button>
                ) : null}
              </div>
              <div className="relative">
                <Input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete={isSetup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} className="h-11 rounded-[10px] border-white/20 bg-white/90 text-[#2f2f2f] pr-11 shadow-sm" />
                <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted-foreground transition-colors hover:text-foreground">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <Button type="submit" variant="key" className="group mt-1 h-11 w-full text-base" disabled={busy}>
              {busy ? "Please wait…" : isSetup ? "Create admin account" : "Sign in"}
              {!busy && !isSetup ? <ArrowUpRight className="ml-2 h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" /> : null}
            </Button>
          </form>
        </section>
      </div>
    </main>
  );
}
