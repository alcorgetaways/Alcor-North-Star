export type RecurringCadence = "daily" | "weekly" | "twice_monthly" | "monthly" | "quarterly";
export type PlanTier = "Start" | "Grow" | "Scale";

export type PipelineRecurringChecklistTask = {
  cadence: RecurringCadence;
  title: string;
  detail?: string;
  tiers?: PlanTier[];
};

/** Recurring SOP work distilled from the Start, Grow, Scale and GMB SEO checklists. */
export const PIPELINE_RECURRING_CHECKLISTS: Record<string, PipelineRecurringChecklistTask[]> = {
  business_development: [
    { cadence: "daily", title: "BD Pipeline WhatsApp Update (T-8674) — Suggested daily cadence" },
    { cadence: "daily", title: "Share the top 10 deals to focus on today (T-8671)" },
    { cadence: "weekly", title: "Weekly Review Report of OTA (T-9326)" },
    { cadence: "monthly", title: "Monthly OTA Performance and Account Health Review (Suggested)" },
  ],
  gbp: [
    { cadence: "daily", title: "Publish one Google Post", detail: "Use an approved call to action and a relevant keyword." },
    { cadence: "daily", title: "Check and reply to new reviews", detail: "Reply within 24 hours; handle negative reviews within 12 hours." },
    { cadence: "daily", title: "Send review requests after checkout", detail: "Use the reception QR stand and the post-checkout WhatsApp message." },
    { cadence: "weekly", title: "Check profile details", detail: "Verify hours, links, attributes and NAP details." },
    { cadence: "weekly", title: "Spot-check core keyword rankings", detail: "Use Localo to check the agreed core keywords." },
    { cadence: "weekly", title: "Upload fresh property photos", detail: "Add three to five current photos." },
    { cadence: "weekly", title: "Chase profile content approvals", detail: "Follow up within 48 hours on posts, offers and reply templates." },
    { cadence: "weekly", title: "Track profile and review performance", detail: "Review views, calls, directions, website clicks, new reviews, reply rate and response time." },
    { cadence: "weekly", title: "Refresh profile content", detail: "Check hours, attributes, links, photos and Q&A; make agreed optimisations." },
    { cadence: "monthly", title: "Build next month’s post calendar", detail: "Prepare the rolling calendar and send it for approval." },
    { cadence: "monthly", title: "Audit Q&A and local search", detail: "Review Q&A, scan competitors and adjust target keywords." },
    { cadence: "monthly", title: "Prepare the Localo performance report", detail: "Include views, calls, directions, clicks, grid rank and health score against the baseline." },
    { cadence: "monthly", title: "Summarise review performance", detail: "Report new reviews, average rating and reply rate." },
  ],
  ota: [
    { cadence: "daily", title: "Check OTA inventory health", detail: "Look for stop-sell, closed-date and availability errors on every channel." },
    { cadence: "daily", title: "Reply to new OTA reviews", detail: "Respond within 48 hours using the approved template library." },
    { cadence: "weekly", title: "Check rate parity", detail: "Compare rates across OTAs and direct channels; resolve any breach." },
    { cadence: "weekly", title: "Review OTA listing quality", detail: "Keep content score at or above 90%; verify photos and policies." },
    { cadence: "weekly", title: "Review production and channel performance", detail: "Report production, conversion, ranking, review score, ADR and cancellations." },
    { cadence: "weekly", title: "Review pickup and booking pace", detail: "Compare on-the-books bookings with last week by date and channel." },
    { cadence: "weekly", title: "Check direct offers and upcoming demand", detail: "Confirm direct perks and promo-code attribution; update rates and minimum stays for the next 60 days of festive dates and long weekends." },
    { cadence: "monthly", title: "Review OTA promotions", detail: "Assess early-bird, last-minute, mobile, long-stay and member offers." },
    { cadence: "monthly", title: "Recommend rate and channel changes", detail: "Document rate-grid, OTA, B2B and promotion changes." },
  ],
  social_media: [
    { cadence: "daily", title: "Respond to comments and direct messages", detail: "Reply within four business hours and move booking enquiries to WhatsApp." },
    { cadence: "weekly", title: "Publish the planned social content", detail: "Publish two posts and one reel per week from the approved calendar." },
    { cadence: "weekly", title: "Track social performance and delivery", detail: "Review reach, engagement, followers, DMs, link-in-bio clicks and on-time delivery." },
    { cadence: "monthly", title: "Review content performance and timing", detail: "Review best posting times and reel performance; approve next month’s calendar within 48 hours." },
  ],
  website_seo: [
    { cadence: "weekly", title: "Check landing-page performance", detail: "Confirm mobile load time is under three seconds, forms write to the CRM with UTM data and buttons work." },
    { cadence: "weekly", title: "Verify analytics events", detail: "Check lead, WhatsApp click, call click and booking events in GA4 and Meta." },
    { cadence: "weekly", title: "Progress the website fix list", detail: "Review P2/P3 fixes and check booking-engine and call-to-action paths." },
    { cadence: "monthly", title: "Review conversion opportunities and brand consistency", detail: "Recommend CRO improvements and check logo, NAP and calls to action for consistency." },
  ],
  marketing_funnel: [
    { cadence: "daily", title: "Check lead response and assignment", detail: "Review response times, ownership, missed calls and lead-data quality." },
    { cadence: "daily", title: "Check response service levels", detail: "For plans with automated lead response, confirm auto-reply within 60 seconds and a human call within five minutes." },
    { cadence: "weekly", title: "Test source-to-CRM data flow", detail: "Confirm Meta, Google, landing pages, Click-to-WhatsApp and IVR leads still reach the CRM." },
    { cadence: "weekly", title: "Review funnel conversion", detail: "Track lead-to-quote and quote-to-booking rates, plus reasons leads are lost." },
  ],
  performance_marketing: [
    { cadence: "daily", title: "Check lead quality with Reservations", detail: "Confirm check-in date and guest count are captured." },
    { cadence: "daily", title: "Log advertising changes", detail: "Record each ads action in the founder performance sheet." },
    { cadence: "daily", title: "Review Google Ads search terms", detail: "For Grow and Scale plans, check search terms and add negatives daily during the first campaign week." , tiers: ["Grow", "Scale"] },
    { cadence: "weekly", title: "Optimise Meta campaigns", detail: "Pause campaigns above 1.5× target CPL, scale winners by no more than 20% per step and refresh fatigued creative." },
    { cadence: "weekly", title: "Review the paid-media snapshot", detail: "Report leads, CPL, qualified lead percentage, bookings and revenue; do not change budgets without Manu’s approval." },
    { cadence: "weekly", title: "Check Google Ads conversion tracking", detail: "For Grow and Scale plans, verify ad calls, sticky calls, forms and WhatsApp clicks." , tiers: ["Grow", "Scale"] },
    { cadence: "weekly", title: "Review Google Ads bids and search coverage", detail: "For Grow and Scale plans, raise bids on converting terms and protect brand impression share." , tiers: ["Grow", "Scale"] },
    { cadence: "weekly", title: "Prepare the Google Ads performance snapshot", detail: "For Grow and Scale plans, report impression share, CTR, CPC, calls, CPL and bookings." , tiers: ["Grow", "Scale"] },
  ],
  email_marketing: [
    { cadence: "daily", title: "Assign unassigned CRM leads to sales agents", detail: "Review all unassigned leads in the CRM and distribute them among the appropriate sales agents." },
    { cadence: "monthly", title: "Send one travel-agent email campaign across all properties", detail: "Create and send one monthly email campaign to travel agents, covering all properties." },
    { cadence: "monthly", title: "Send Excel Hotels & Resorts email campaigns by destination", detail: "Create, design and schedule two email campaigns per destination each month for Excel Hotels & Resorts." },
  ],
  influencer: [
    { cadence: "weekly", title: "Review influencer deliverables", detail: "Review drafts, collect raw files and track promo-code bookings.", tiers: ["Grow", "Scale"] },
    { cadence: "monthly", title: "Maintain the influencer shortlist", detail: "Keep the shortlist warm and plan the next hosted stay, usually every five to ten weeks.", tiers: ["Grow", "Scale"] },
  ],
  whatsapp: [
    { cadence: "weekly", title: "Plan and manage WhatsApp marketing campaigns", detail: "Plan, launch and manage WhatsApp marketing campaigns according to business requirements." },
    { cadence: "weekly", title: "Resolve CRM, API and software issues", detail: "Resolve client-reported issues involving the CRM, API integrations, webhooks or other software tools. Coordinate with the relevant technical support team when needed." },
  ],
  reservations_desk: [
    { cadence: "daily", title: "Hold the morning reservations huddle", detail: "Review leads, open quotes, pending payments and today’s arrivals." },
    { cadence: "daily", title: "Respond to new booking enquiries", detail: "Send WhatsApp within 15–30 seconds, call within five minutes, make three Day 1 attempts and record the disposition the same day." },
    { cadence: "daily", title: "Keep the reservations CRM current", detail: "Update each lead the same day, record a lost reason and mark every booking Won with its revenue value." },
    { cadence: "daily", title: "Complete the booking handoff", detail: "For Scale’s Virtual Reservations Desk, block inventory, issue the voucher, update the front-office sheet and follow up on payment.", tiers: ["Scale"] },
    { cadence: "daily", title: "Send the evening GM report", detail: "For Scale’s Virtual Reservations Desk, reconcile payments collected against confirmed bookings.", tiers: ["Scale"] },
    { cadence: "weekly", title: "Review reservation conversion", detail: "Review lead-to-quote and quote-to-booking with the Account Manager." },
    { cadence: "weekly", title: "Coach reservations call quality", detail: "For Scale’s Virtual Reservations Desk, score 10 recordings, coach the team and track upsell rate (QA target at least 80%).", tiers: ["Scale"] },
  ],
  corporate_comms: [
    { cadence: "monthly", title: "Check brand consistency across client-facing materials", detail: "Review logo, NAP and calls to action for consistency, in coordination with Website SEO." },
  ],
};

/** GBP schedule shown only to the dm@alcorgetaways.com account. */
export const GBP_DM_RECURRING_CHECKLIST_EMAIL = "dm@alcorgetaways.com";

export const GBP_DM_RECURRING_CHECKLIST: PipelineRecurringChecklistTask[] = [
  { cadence: "daily", title: "Check and Reply to Reviews – All GBP Profiles", detail: "Check new customer reviews across all GBP profiles and reply to unanswered reviews with relevant, personalized responses." },
  { cadence: "daily", title: "GBP Updates – All Profiles", detail: "Review profile updates and publish relevant business updates on all GBP profiles as required." },
  { cadence: "daily", title: "Check All Client Groups and mails and Respons", detail: "Check all client groups and emails, then respond to pending messages." },
  { cadence: "weekly", title: "Check and Upload Photos on All Google Business Profiles", detail: "Check Google Drive for new images, organize them by property, and upload relevant, high-quality photos to the matching Google Business Profiles." },
  { cadence: "weekly", title: "Check and Complete All Localo Tasks", detail: "Review pending Localo tasks for assigned profiles, complete relevant SEO activities, and update each task's status." },
  { cadence: "weekly", title: "GBP Citation Management – All Profiles", detail: "Check business citations and NAP consistency; identify and correct inaccurate business information where required." },
  { cadence: "monthly", title: "Review and Image Shortfall Report", detail: "Check review and image targets at mid-month and month-end, identify shortfalls, and prepare and share the monthly report." },
  { cadence: "monthly", title: "GBP Event and Offer Posts", detail: "Prepare and publish two relevant event or offer posts per month for applicable profiles; schedule the posts across the month." },
  { cadence: "monthly", title: "Monthly Image Reminder", detail: "Remind clients to share new and recent property/business images for their GBP profiles." },
  { cadence: "monthly", title: "Create and Send Monthly GBP Report – All Profiles", detail: "Prepare and share monthly GBP performance reports, including relevant profile performance metrics." },
  { cadence: "monthly", title: "Update Monthly Records – All GBP Profiles", detail: "Update monthly records and reporting dates for all GBP profiles, ensuring the correct reporting period and data are recorded." },
];

/** Anju's Website SEO schedule from the matching workbook tab. */
export const WEBSITE_SEO_DM_RECURRING_CHECKLIST: PipelineRecurringChecklistTask[] = [
  { cadence: "weekly", title: "Website Blog Publishing", detail: "Publish approved SEO blogs on the website. Check the title, headings, target keywords, internal links, images/alt text, meta title and description, and confirm the published URL works." },
  { cadence: "weekly", title: "Check Published Blog URLs", detail: "Search the topic and write blog content; open newly published blog URLs, check that pages load correctly, review formatting and links, and confirm there are no obvious publishing errors." },
  { cadence: "weekly", title: "Backlink Creation", detail: "Create 25 relevant, quality backlinks. Record source URLs and target pages." },
  { cadence: "monthly", title: "Monthly Website SEO Report", detail: "Report organic clicks and impressions, organic traffic, keyword rankings, top-performing pages, tracked conversions/enquiries, and key month-over-month changes." },
  { cadence: "monthly", title: "Google Search Console Performance Check", detail: "Review clicks, impressions, CTR and average position. Identify pages or queries with notable gains or drops and record action items." },
  { cadence: "monthly", title: "Indexing and Coverage Check", detail: "Review Google Search Console indexing, identify important pages not indexed, and track valid indexing or exclusion issues that need attention." },
  { cadence: "monthly", title: "Keyword Ranking Tracking", detail: "Track approved target keywords, compare rankings with the previous month, identify drops and gains, and note pages that need optimization." },
  { cadence: "monthly", title: "Website Technical Issues Review", detail: "Review reported 404s, redirect problems, broken links, sitemap or robots.txt issues, and Core Web Vitals where available. Assign fixes to the responsible person." },
  { cadence: "monthly", title: "On-Page SEO Review", detail: "Review priority pages for title tags, meta descriptions, H1 headings, content relevance, internal links and image alt text. Record recommended updates for the content or development team." },
  { cadence: "quarterly", title: "Backlink and Referring Domain Review", detail: "Review new and lost backlinks, referring domains and potentially harmful or irrelevant links using the available SEO tool. Record trends and investigate unusual changes." },
  { cadence: "quarterly", title: "Website SEO Audit", detail: "Review technical SEO, indexability, site structure, page speed/Core Web Vitals, duplicate content, internal linking and priority landing pages. Create an action list for the relevant team." },
];

/** Titles allowed in Anju's My Tasks recurring section, by pipeline label. */
export const ANJU_RECURRING_CHECKLIST_TITLES_BY_PIPELINE: Record<string, Set<string>> = {
  "GMB SEO": new Set(GBP_DM_RECURRING_CHECKLIST.map(({ title }) => title)),
  "Website SEO": new Set(WEBSITE_SEO_DM_RECURRING_CHECKLIST.map(({ title }) => title)),
};

/** Cadence map lets Anju's My Tasks tabs show sheet frequency, not every occurrence. */
export const ANJU_RECURRING_CADENCE_BY_PIPELINE: Record<string, Record<string, RecurringCadence>> = {
  "GMB SEO": Object.fromEntries(GBP_DM_RECURRING_CHECKLIST.map(({ title, cadence }) => [title, cadence])),
  "Website SEO": Object.fromEntries(WEBSITE_SEO_DM_RECURRING_CHECKLIST.map(({ title, cadence }) => [title, cadence])),
};
