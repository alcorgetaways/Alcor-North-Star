import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * KPI card: small muted label, 28/32 semibold tabular number, optional delta
 * badge (▲ green / ▼ red) and hint. Use inside KpiStrip (2–4 per row).
 */
export function KpiCard({
  label,
  value,
  hint,
  delta,
  icon: Icon,
  tone = "default",
  compact = false,
}: {
  label: string;
  value: string | number;
  hint?: string;
  delta?: { direction: "up" | "down"; text: string };
  icon?: LucideIcon;
  tone?: "default" | "gold" | "success" | "warning" | "danger";
  compact?: boolean;
}) {
  const edge = {
    default: "var(--hsm-gold)",
    gold: "var(--hsm-gold)",
    success: "var(--color-success)",
    warning: "var(--hsm-gold-soft)",
    danger: "var(--color-destructive)",
  }[tone];
  const toneClass = {
    default: "text-primary",
    gold: "text-primary",
    success: "text-success",
    warning: "text-warning",
    danger: "text-destructive",
  }[tone];

  return (
    <div className={cn("card-surface tile-edge", compact ? "py-3 pl-5 pr-4" : "py-4 pl-5 pr-4")} style={{ ["--tile-edge" as string]: edge }}>
      <div className="flex items-start justify-between gap-3">
        <p className="label-caps">{label}</p>
        {Icon ? <Icon className={cn("h-4 w-4 shrink-0 opacity-60", toneClass)} strokeWidth={1.75} /> : null}
      </div>
      <div className={cn("flex items-baseline gap-2", compact ? "mt-2" : "mt-3")}>
        <p className={cn("font-display font-medium tabular-nums leading-tight break-words", compact ? "text-[22px]" : "text-[27px]", toneClass)}>{value}</p>
        {delta ? (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-label font-medium",
              delta.direction === "up" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
            )}
          >
            {delta.direction === "up" ? "▲" : "▼"} {delta.text}
            <span className="font-normal text-muted-foreground">vs last month</span>
          </span>
        ) : null}
      </div>
      {hint ? <p className={cn("text-label text-muted-foreground", compact ? "mt-1" : "mt-2")}>{hint}</p> : null}
    </div>
  );
}

export function KpiStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("grid grid-cols-2 gap-4 lg:grid-cols-4", className)}>{children}</div>
  );
}
