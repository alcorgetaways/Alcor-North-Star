import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export type BreadcrumbItem = { label: string; to?: string };

/**
 * Standard page header: optional breadcrumb, Lora page title (30px, HSM App UI),
 * one-line muted description, actions on the right (one primary, the rest
 * secondary/ghost), optional tabs underneath.
 */
export function PageHeader({
  title,
  description,
  actions,
  breadcrumb,
  tabs,
  compact = false,
}: {
  title: string;
  description?: string | undefined;
  actions?: ReactNode | undefined;
  breadcrumb?: BreadcrumbItem[] | undefined;
  tabs?: ReactNode | undefined;
  compact?: boolean | undefined;
}) {
  return (
    <div className={compact ? "ns-page-head pb-3" : "ns-page-head pb-5"}>
      {breadcrumb && breadcrumb.length > 0 ? (
        <nav aria-label="Breadcrumb" className="eyebrow mb-2 flex flex-wrap items-center gap-1">
          {breadcrumb.map((item, i) => (
            <span key={`${item.label}-${i}`} className="flex items-center gap-1">
              {i > 0 ? <ChevronRight className="h-3 w-3 opacity-60" aria-hidden="true" /> : null}
              {item.to ? (
                <Link to={item.to} className="hover:text-primary hover:underline">
                  {item.label}
                </Link>
              ) : (
                <span>{item.label}</span>
              )}
            </span>
          ))}
        </nav>
      ) : null}
      <div className={`flex flex-wrap items-end justify-between ${compact ? "gap-3" : "gap-4"}`}>
        <div className="min-w-0">
          <h1 className={compact ? "font-display text-xl font-medium text-primary sm:text-2xl" : "font-display text-[30px] font-medium leading-tight text-primary"}>{title}</h1>
          {description ? (
            <p className={compact ? "mt-0.5 max-w-2xl text-sm text-muted-foreground" : "mt-1 max-w-2xl text-small text-muted-foreground"}>{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {tabs ? <div className="mt-4">{tabs}</div> : null}
    </div>
  );
}

/**
 * Underline tabs for use in PageHeader's `tabs` slot. Active tab gets a gold
 * underline; inactive tabs are muted.
 */
export function HeaderTabs({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<{ value: string; label: string }>;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="card-surface inline-flex max-w-full gap-1 overflow-x-auto p-1" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={
            value === t.value
              ? "min-h-9 whitespace-nowrap rounded-[10px] bg-primary px-4 text-small font-medium text-primary-foreground shadow-[inset_0_-2px_0_var(--hsm-gold-soft)]"
              : "min-h-9 whitespace-nowrap rounded-[10px] px-4 text-small text-muted-foreground hover:text-primary"
          }
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}
