import {
  BadgeCheck,
  CalendarDays,
  Camera,
  ClipboardCheck,
  Handshake,
  Search,
  Send,
  Target,
  Users,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { int } from "@/lib/format";

type ProgrammeGoal = { months: number; visits: number };
type ProgrammeSummary = { status: string; goals: ProgrammeGoal[] };

const setupSteps = [
  {
    icon: ClipboardCheck,
    title: "Set the brief",
    detail: "Confirm campaign goals, audience, niche and deliverables.",
  },
  {
    icon: Search,
    title: "Build shortlist",
    detail: "Find relevant creators and review their profile fit and availability.",
  },
  {
    icon: Send,
    title: "Contact creators",
    detail: "Nisha contacts creators to discuss interest, scope and possible dates.",
  },
  {
    icon: BadgeCheck,
    title: "Share for review",
    detail: "Creator options and visit plans are shared before anything is confirmed.",
  },
];

const monthWeeks = ["Week 1", "Week 2", "Week 3", "Week 4"].map((week) => ({
  week,
  visits: null as number | null,
}));

export function InfluencerSetupGuide({ clientId }: { clientId: string }) {
  const programQuery = useQuery({
    queryKey: ["owner-influencer-program-goal", clientId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("influencer_workspace", {
        _client: clientId,
        _mine: false,
      });
      if (error) throw error;
      return (data ?? []) as unknown as ProgrammeSummary[];
    },
  });
  const approvedProgram = programQuery.data?.find((program) => program.status === "approved");
  const visitGoal =
    approvedProgram?.goals.find((goal) => goal.months === 3)?.visits ?? null;

  const cards = [
    {
      label: "First 3-month visit goal",
      value: visitGoal == null ? "Awaiting" : int(visitGoal),
      note: visitGoal == null ? "Set in the approved programme" : "Approved programme target",
      icon: Target,
    },
    {
      label: "Visits completed",
      value: "Awaiting",
      note: "No approved activity report yet",
      icon: CalendarDays,
    },
    {
      label: "Creator outreach",
      value: "Awaiting",
      note: "Nisha will update after contact",
      icon: Users,
    },
    {
      label: "Creator agreements",
      value: "Awaiting",
      note: "Shared after hotel review",
      icon: Handshake,
    },
    {
      label: "Content performance",
      value: "Awaiting",
      note: "Added after content is published",
      icon: Camera,
    },
  ];

  return (
    <div className="min-w-0 space-y-5" data-testid="influencer-setup-guide">
      <header className="space-y-1">
        <p className="eyebrow text-teal-800">MONTH 01 · INFLUENCER SETUP SOP</p>
        <h2 className="font-display text-2xl font-medium text-primary sm:text-3xl">
          Your programme setup and creator outreach plan
        </h2>
        <p className="max-w-3xl text-sm text-muted-foreground">
          This first-month view explains how the programme gets started. No creator activity or
          performance has been reported yet.
        </p>
      </header>

      <section
        aria-label="Influencer programme setup summary"
        className="grid min-w-0 grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5"
      >
        {cards.map(({ label, value, note, icon: Icon }) => (
          <article key={label} className="card-surface tile-edge min-w-0 p-4">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-sm font-medium leading-tight text-foreground">{label}</p>
                <p className="mt-2 break-words font-display text-2xl font-medium leading-none tabular-nums text-primary">
                  {value}
                </p>
                <p className="mt-2 text-xs text-muted-foreground">{note}</p>
              </div>
            </div>
          </article>
        ))}
      </section>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(320px,0.9fr)]">
        <section className="card-surface min-w-0 space-y-3 p-4 sm:p-6">
          <div>
            <h3 className="font-display text-xl font-medium text-primary">
              Visits completed vs programme goal
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">
              Visit tracking starts after the first creator stay is confirmed and reported.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <span className="size-2.5 rounded-full bg-teal-700" /> Reported visits · awaiting
            </span>
            {visitGoal != null ? (
              <span className="inline-flex items-center gap-2">
                <span className="w-7 border-t-2 border-dashed border-[var(--gold)]" />
                Approved goal · {int(visitGoal)} visits
              </span>
            ) : null}
          </div>
          <div className="h-[250px] min-w-0" aria-label="Visit progress chart awaiting the first approved report">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={monthWeeks} margin={{ top: 14, right: 16, bottom: 0, left: -12 }}>
                <CartesianGrid stroke="var(--border)" vertical={false} />
                <XAxis dataKey="week" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
                <YAxis
                  hide={visitGoal == null}
                  allowDecimals={false}
                  domain={visitGoal == null ? [0, 5] : [0, visitGoal]}
                  tickLine={false}
                  axisLine={false}
                  tick={{ fontSize: 12 }}
                />
                <Tooltip
                  formatter={() => ["Awaiting approved report", "Visits"]}
                  labelFormatter={(label) => String(label)}
                />
                {visitGoal != null ? (
                  <ReferenceLine
                    y={visitGoal}
                    stroke="var(--gold)"
                    strokeDasharray="7 6"
                    label={{ value: `Goal ${int(visitGoal)}`, position: "insideTopRight", fill: "var(--gold)" }}
                  />
                ) : null}
                <Line
                  type="monotone"
                  dataKey="visits"
                  stroke="var(--chart-1)"
                  strokeWidth={3}
                  dot={false}
                  activeDot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <p className="rounded-xl bg-muted/60 px-3 py-2 text-sm font-medium text-foreground">
            {visitGoal == null
              ? "The visit goal will appear when it is set in the approved programme."
              : `Approved goal: ${int(visitGoal)} visits · completed visits will appear after a report is approved.`}
          </p>
        </section>

        <section className="card-surface min-w-0 space-y-3 p-4 sm:p-5">
          <div>
            <h3 className="font-display text-xl font-medium text-primary">Creator outreach SOP</h3>
            <p className="mt-1 text-sm text-muted-foreground">The steps our influencer team follows</p>
          </div>
          <ol className="space-y-2.5">
            {setupSteps.map(({ icon: Icon, title, detail }, index) => (
              <li key={title} className="flex gap-3 rounded-xl bg-muted/50 p-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-800">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground">
                    <span className="mr-1.5 text-xs text-teal-800">STEP 0{index + 1}</span>
                    {title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-foreground">
            Creator options and proposed visit details are shared for hotel review before they are
            confirmed.
          </p>
        </section>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <section className="card-surface space-y-3 p-4 sm:p-5">
          <h3 className="font-display text-lg font-medium text-primary">Month 1 checklist</h3>
          <dl className="divide-y divide-border text-sm">
            {[
              ["Campaign brief", "Goals, audience, niche and deliverables"],
              ["Creator shortlist", "Profiles reviewed for fit and availability"],
              ["Initial outreach", "Interest, scope and dates discussed"],
            ].map(([label, value]) => (
              <div key={label} className="grid gap-1 py-3 sm:grid-cols-[140px_1fr]">
                <dt className="font-medium text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="card-surface space-y-3 p-4 sm:p-5">
          <h3 className="font-display text-lg font-medium text-primary">What happens next</h3>
          <dl className="divide-y divide-border text-sm">
            {[
              ["Hotel review", "Review the proposed creator options"],
              ["Confirm the plan", "Approve creators, dates and deliverables"],
              ["Track activity", "Visits and content are reported after they happen"],
            ].map(([label, value]) => (
              <div key={label} className="grid gap-1 py-3 sm:grid-cols-[140px_1fr]">
                <dt className="font-medium text-muted-foreground">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>

      <p className="text-xs text-muted-foreground">
        This setup view stays here until the first monthly report has been approved for your hotel.
      </p>
    </div>
  );
}
