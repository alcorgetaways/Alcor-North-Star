import { cn } from "@/lib/utils";
import type { ReactNode } from "react";

const PIPELINE_ARTWORK: Record<string, { title: string; src: string; alt: string }> = {
  gbp: {
    title: "Google Business Profile",
    src: "/images/pipelines/google-business-profile-banner-v3.webp",
    alt: "A resort's local business listing, map pin, and reviews displayed on a phone at the resort entrance",
  },
  website_seo: {
    title: "Website SEO",
    src: "/images/pipelines/website-seo.webp",
    alt: "Sea-view hotel room with an analytics laptop for the Website SEO pipeline",
  },
  influencer: {
    title: "Influencer Marketing",
    src: "/images/pipelines/influencer.webp",
    alt: "Travel creator photographing a boutique resort for the Influencer Marketing pipeline",
  },
  social_media: {
    title: "Social Media Marketing",
    src: "/images/pipelines/social-media.webp",
    alt: "Camera and phone capturing a resort pool for the Social Media Marketing pipeline",
  },
  performance_marketing: {
    title: "Performance Marketing",
    src: "/images/pipelines/performance-marketing.webp",
    alt: "Resort lounge with an advertising analytics laptop at dusk for the Performance Marketing pipeline",
  },
  email_marketing: {
    title: "Travel Agent Connect",
    src: "/images/pipelines/email-marketing.webp",
    alt: "Hotel desk with a campaign laptop and flowers for the Travel Agent Connect pipeline",
  },
  whatsapp: {
    title: "WhatsApp Marketing",
    src: "/images/pipelines/whatsapp.webp",
    alt: "Hotel reception with a guest messaging phone for the WhatsApp Marketing pipeline",
  },
  ota_management: {
    title: "OTA Management",
    src: "/images/pipelines/ota-management.webp",
    alt: "Hotel front desk with a channel calendar on a laptop for the OTA Management pipeline",
  },
  reservations_desk: {
    title: "Reservations Desk",
    src: "/images/pipelines/ota-management.webp",
    alt: "Hotel front desk with booking calendar imagery for the Reservations Desk pipeline",
  },
  marketing_funnel: {
    title: "Marketing Funnel Development",
    src: "/images/pipelines/marketing-funnel.webp",
    alt: "Hotel concierge desk with a glowing lead-conversion funnel for Marketing Funnel Development",
  },
  business_development: {
    title: "Business Development",
    src: "/images/pipelines/business-development-v2.webp",
    alt: "Hotel owner and business development professional discussing a partnership at a resort",
  },
  corporate_comms: {
    title: "Corporate Communications",
    src: "/images/pipelines/influencer.webp",
    alt: "Travel creator photographing a resort for corporate communications and outreach",
  },
};

type PipelineDashboardArtworkProps = {
  code: string;
  className?: string;
};

/** Pipeline-specific hero photography; live forms and figures remain in the page below. */
export function PipelineDashboardArtwork({ code, className }: PipelineDashboardArtworkProps) {
  const artwork = PIPELINE_ARTWORK[code];
  if (!artwork) return null;

  return (
    <figure className={cn("overflow-hidden card-surface", className)}>
      <img
        src={artwork.src}
        alt={artwork.alt}
        loading="lazy"
        decoding="async"
        className={cn("block h-44 w-full object-cover sm:h-56 lg:h-64", code === "gbp" ? "object-[center_86%]" : "object-center")}
      />
      <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-white/70 px-4 py-2.5 text-xs text-muted-foreground sm:px-5">
        <span className="font-medium text-foreground">{artwork.title} · Pipeline</span>
        <span>Pipeline artwork · live records and controls appear below</span>
      </figcaption>
    </figure>
  );
}

/** Hero treatment for the shared staff dashboard, selected from the user's active pipeline assignment. */
export function PipelineDashboardHero({
  code,
  greeting,
  period,
  action,
}: {
  code: string;
  greeting: string;
  period: string;
  action?: ReactNode;
}) {
  const artwork = PIPELINE_ARTWORK[code];
  if (!artwork) return null;

  return (
    <section aria-label={`${artwork.title} pipeline dashboard`} className="relative isolate h-[250px] overflow-hidden rounded-2xl border border-gold/30 bg-[#0b1b33] text-white shadow-sm">
      <img src={artwork.src} alt="" aria-hidden="true" loading="eager" fetchPriority="high" decoding="async" className={cn("absolute inset-0 -z-20 h-full w-full object-cover", code === "gbp" ? "object-[center_86%]" : "object-center")} />
      <div className="absolute inset-0 -z-10 bg-gradient-to-r from-[#08172b]/95 via-[#0b1b33]/75 to-[#0b1b33]/10" />
      <div className="flex h-full flex-col justify-center p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full border border-gold/50 bg-black/20 px-2.5 py-0.5 text-[0.7rem] font-medium text-gold">Pipeline workspace</span>
          <span className="rounded-full border border-white/30 bg-black/20 px-2.5 py-0.5 text-[0.7rem] text-white/90">{period}</span>
        </div>
        <p className="mt-2 text-sm font-medium text-white/85">{greeting}</p>
        <h2 className="mt-0.5 max-w-2xl font-display text-xl font-semibold leading-tight text-white sm:text-2xl">{artwork.title}</h2>
        <p className="mt-1 max-w-xl text-xs leading-relaxed text-white/85 sm:text-sm">Pipeline work, team activity and performance in one place.</p>
        {action ? <div className="mt-2 flex flex-wrap gap-2">{action}</div> : null}
      </div>
    </section>
  );
}
