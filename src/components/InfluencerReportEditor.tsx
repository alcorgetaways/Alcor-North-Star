import { useState } from "react";
import { Plus, Save, Send, Trash2, Check, Undo2, FileUp } from "lucide-react";
import { toast } from "sonner";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InfluencerReportView } from "@/components/InfluencerReportView";
import { OwnerInfluencerDashboard } from "@/components/OwnerInfluencerDashboard";
import { monthLabel } from "@/lib/kpi";
import {
  blankCreator,
  blankPayload,
  blankReel,
  copyReportPayload,
  influencerPayloadSchema,
  lastDayOfMonth,
  previousReportingMonth,
  reportPayloadChanged,
  type InfluencerSetupSteps,
  type InfluencerWorkspace,
  type InfluencerReport,
  type InfluencerPayload,
  type InfluencerCreator,
} from "@/lib/influencer-report";

const OUTREACH_STATUS_OPTIONS = [
  ["awaiting_update", "Awaiting update"],
  ["shortlisted", "Shortlisted"],
  ["contacted", "Contacted"],
  ["in_discussion", "In discussion"],
  ["confirmed", "Confirmed"],
  ["not_proceeding", "Not proceeding"],
] as const;
const AGREEMENT_STATUS_OPTIONS = [
  ["awaiting_update", "Awaiting update"],
  ["not_started", "Not started"],
  ["terms_shared", "Terms shared"],
  ["awaiting_hotel_approval", "Awaiting hotel approval"],
  ["approved", "Approved"],
  ["declined", "Declined"],
] as const;
const SETUP_STEP_FIELDS: Array<{ key: keyof InfluencerSetupSteps; title: string }> = [
  { key: "campaign_brief", title: "Set the brief" },
  { key: "creator_shortlist", title: "Build shortlist" },
  { key: "creator_outreach", title: "Contact creators" },
  { key: "hotel_review", title: "Share for review" },
];
const SETUP_STEP_STATUS_OPTIONS = [
  ["awaiting_update", "Awaiting update"],
  ["not_started", "Not started"],
  ["in_progress", "In progress"],
  ["complete", "Complete"],
  ["awaiting_hotel", "Awaiting hotel"],
] as const;

const todayIST = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
function Field({
  label,
  value,
  onChange,
  type = "text",
  multiline = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  multiline?: boolean;
}) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="text-sm font-medium">{label}</span>
      {multiline ? (
        <Textarea value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      ) : (
        <Input
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={label}
        />
      )}
    </label>
  );
}
function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  return (
    <Field
      label={label}
      type="number"
      value={value == null ? "" : String(value)}
      onChange={(v) => onChange(v === "" ? null : Number(v))}
    />
  );
}
export function InfluencerReportEditor({
  clientId,
  selectedMonth,
  fullDashboard = false,
}: {
  clientId: string;
  selectedMonth?: string;
  fullDashboard?: boolean;
}) {
  const qc = useQueryClient();
  const [selection, setSelection] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const query = useQuery({
    queryKey: ["influencer-reports", clientId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("influencer_report_workspace", {
        _client: clientId,
      });
      if (error) throw error;
      return data as InfluencerWorkspace | null;
    },
  });
  const workspace = query.data;
  if (query.error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {query.error.message}
      </p>
    );
  if (!workspace) return null;
  const report = selectedMonth
    ? workspace.reports.find((r) => r.kind === "monthly" && r.month === selectedMonth)
    : workspace.reports.find((r) => r.id === selection) ?? workspace.reports[0];
  const canManage = workspace.can_edit || workspace.can_approve;
  if (!canManage) {
    return fullDashboard ? (
      <p role="status" className="card-surface p-4 text-sm text-muted-foreground">
        This property is read-only for your account. Reports are editable by the assigned influencer
        lead and approvable by management.
      </p>
    ) : (
      <OwnerInfluencerDashboard clientId={clientId} />
    );
  }
  const refresh = async (id: string) => {
    setSelection(id);
    setNewOpen(false);
    await qc.invalidateQueries({ queryKey: ["influencer-reports", clientId] });
  };
  return (
    <section className={`min-w-0 space-y-4 ${fullDashboard ? "" : "border-t border-border pt-5"}`}>
      {!fullDashboard ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-xl text-primary">Monthly collaboration reports</h3>
          {workspace.can_edit ? (
            <Button variant="outline" onClick={() => setNewOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              New monthly report
            </Button>
          ) : null}
        </div>
      ) : null}
      {workspace.reports.length && !fullDashboard && !selectedMonth ? (
        <Select
          value={report?.id ?? ""}
          onValueChange={(id) => {
            setSelection(id);
            setNewOpen(false);
          }}
        >
          <SelectTrigger aria-label="Staff influencer report" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {workspace.reports.map((r) => (
              <SelectItem key={r.id} value={r.id}>
                {monthLabel(r.month)} · {r.kind} · {r.status}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {newOpen || report || (fullDashboard && workspace.can_edit && Boolean(selectedMonth)) ? (
        <ReportForm
          key={newOpen ? `new-${selectedMonth ?? ""}` : `${report?.id ?? "new"}-${selectedMonth ?? ""}`}
          workspace={workspace}
          report={newOpen ? undefined : report}
          previous={workspace.reports[0]}
          initialMonth={selectedMonth}
          fullDashboard={fullDashboard}
          saved={refresh}
        />
      ) : (
        <p className="text-sm text-muted-foreground">No collaboration report yet.</p>
      )}
    </section>
  );
}
function ReportForm({
  workspace,
  report,
  previous,
  initialMonth,
  fullDashboard,
  saved,
}: {
  workspace: InfluencerWorkspace;
  report: InfluencerReport | undefined;
  previous: InfluencerReport | undefined;
  initialMonth: string | undefined;
  fullDashboard: boolean;
  saved: (id: string) => Promise<void>;
}) {
  const [month, setMonth] = useState(
    report?.month ?? initialMonth ?? previousReportingMonth(todayIST()),
  );
  const monthEnd = lastDayOfMonth(month);
  const today = todayIST();
  const [asOf, setAsOf] = useState(report?.as_of ?? (monthEnd > today ? today : monthEnd));
  const [payload, setPayload] = useState<InfluencerPayload>(() =>
    report ? influencerPayloadSchema.parse(report.payload) : blankPayload(),
  );
  const [attachment, setAttachment] = useState(report?.attachment_path ?? null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const readonly = report?.status === "approved" || !workspace.can_edit;
  const setText = (
    key:
      | "collaboration_model"
      | "standard_deliverables"
      | "posting_schedule"
      | "highlights"
      | "next_steps",
    value: string,
  ) => setPayload((p) => ({ ...p, [key]: value }));
  const setSetupStep = (
    key: keyof InfluencerSetupSteps,
    value: Partial<InfluencerSetupSteps[keyof InfluencerSetupSteps]>,
  ) =>
    setPayload((p) => ({
      ...p,
      setup_steps: { ...p.setup_steps, [key]: { ...p.setup_steps[key], ...value } },
    }));
  const updateCreator = (index: number, update: Partial<InfluencerCreator>) =>
    setPayload((p) => ({
      ...p,
      creators: p.creators.map((c, i) => (i === index ? { ...c, ...update } : c)),
    }));
  async function save() {
    const parsed = influencerPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Check the report fields");
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("save_influencer_report", {
        _cp: workspace.pipeline_id,
        _month: month,
        _as_of: asOf,
        _kind: report?.kind ?? "monthly",
        _payload: parsed.data,
        ...(report ? { _id: report.id } : {}),
        ...(attachment ? { _attachment: attachment } : {}),
      });
      if (error) throw error;
      toast.success("Report draft saved");
      await saved(data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save report");
    } finally {
      setBusy(false);
    }
  }
  async function decide(action: string) {
    if (!report) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("decide_influencer_report", {
        _id: report.id,
        _action: action,
      });
      if (error) throw error;
      toast.success(
        action === "approve"
          ? "Report approved for client"
          : action === "submit"
            ? "Report submitted to management"
            : "Report returned to draft",
      );
      await saved(report.id);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not update report");
    } finally {
      setBusy(false);
    }
  }
  if (readonly && report) return <InfluencerReportView report={report} />;
  const dirty =
    !report ||
    reportPayloadChanged(payload, report.payload) ||
    asOf !== report.as_of ||
    attachment !== report.attachment_path;
  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setPreview((v) => !v)}>
          {preview ? "Edit report" : "Preview report"}
        </Button>
        {!report && previous ? (
          <Button
            variant="outline"
            onClick={() => {
              setPayload(copyReportPayload(previous.payload));
              toast.info(
                "Previous measurements copied; update all figures for the new report date",
              );
            }}
          >
            Copy previous report
          </Button>
        ) : null}
      </div>
      {preview ? (
        <InfluencerReportView
          report={{
            id: report?.id ?? "draft",
            month,
            as_of: asOf,
            kind: report?.kind ?? "monthly",
            status: "draft",
            payload,
            attachment_path: attachment,
          }}
        />
      ) : (
        <fieldset disabled={busy} className="min-w-0 space-y-5">
          {!fullDashboard ? (
            <div className="grid gap-3 sm:grid-cols-2">
              {initialMonth ? (
                <div className="space-y-1.5">
                  <Label>Reporting month</Label>
                  <p className="rounded-md border border-input bg-background px-3 py-2 text-sm">
                    {monthLabel(month)}
                  </p>
                </div>
              ) : (
                <Field
                  label="Reporting month"
                  type="month"
                  value={month.slice(0, 7)}
                  onChange={(v) => {
                    if (!report && v) {
                      setMonth(`${v}-01`);
                      setAsOf(lastDayOfMonth(`${v}-01`));
                    }
                  }}
                />
              )}
              <Field label="Data as of" type="date" value={asOf} onChange={setAsOf} />
            </div>
          ) : null}
          <section className="card-surface space-y-4 p-4 sm:p-5">
            <div>
              <h4 className="font-display text-lg font-medium text-primary">Programme visit goal</h4>
              <p className="text-sm text-muted-foreground">This goal feeds the client KPI card and visits chart.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <NumberField
                label="Programme visit goal"
                value={payload.visit_target}
                onChange={(v) => setPayload((p) => ({ ...p, visit_target: v }))}
              />
              <div className="space-y-1.5">
                <Label htmlFor="influencer-programme-status">Programme status</Label>
                <Select
                  value={payload.programme_status}
                  onValueChange={(v) =>
                    setPayload((p) => ({ ...p, programme_status: v as InfluencerPayload["programme_status"] }))
                  }
                >
                  <SelectTrigger id="influencer-programme-status" aria-label="Programme status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {["Active", "Completed", "On hold"].map((v) => (
                      <SelectItem key={v} value={v}>{v}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="rounded-xl bg-muted/60 px-3 py-2 text-sm">
              <span className="font-semibold">Visits completed:</span>{" "}
              {payload.creators.filter((creator) => creator.visit_completed).length}
              {payload.visit_target == null ? " · goal not set" : ` / ${payload.visit_target}`}
              <span className="ml-1 text-muted-foreground">· derived from creator visit records</span>
            </div>
          </section>

          <section className="card-surface space-y-4 p-4 sm:p-5">
            <div>
              <h4 className="font-display text-lg font-medium text-primary">Creator outreach</h4>
              <p className="text-sm text-muted-foreground">Add every shortlisted creator and keep the contact stage current.</p>
            </div>
            {payload.creators.map((c, index) => (
            <section key={index} className="min-w-0 space-y-3 rounded-xl border border-border p-4">
              <div className="flex items-center justify-between">
                <h5 className="font-semibold">Creator {index + 1}</h5>
                <Button
                  title="Remove creator"
                  aria-label={`Remove creator ${index + 1}`}
                  size="icon"
                  variant="ghost"
                  onClick={() =>
                    setPayload((p) => ({
                      ...p,
                      creators: p.creators.filter((_, i) => i !== index),
                    }))
                  }
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ["name", "Influencer name"],
                    ["handle", "Handle"],
                    ["city", "City"],
                    ["niche", "Niche"],
                  ] as const
                ).map(([key, label]) => (
                  <Field
                    key={key}
                    label={label}
                    value={c[key]}
                    onChange={(v) => updateCreator(index, { [key]: v })}
                  />
                ))}
                <NumberField
                  label="Followers"
                  value={c.followers}
                  onChange={(v) => updateCreator(index, { followers: v })}
                />
                <Field
                  label="Stay start"
                  type="date"
                  value={c.stay_start}
                  onChange={(v) => updateCreator(index, { stay_start: v })}
                />
                <Field
                  label="Stay end"
                  type="date"
                  value={c.stay_end}
                  onChange={(v) => updateCreator(index, { stay_end: v })}
                />
                <div className="space-y-1.5">
                  <Label htmlFor={`creator-${index + 1}-outreach`}>Creator outreach</Label>
                  <Select
                    value={c.outreach_status}
                    onValueChange={(v) => updateCreator(index, { outreach_status: v as InfluencerCreator["outreach_status"] })}
                  >
                    <SelectTrigger id={`creator-${index + 1}-outreach`} aria-label={`Creator ${index + 1} outreach status`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {OUTREACH_STATUS_OPTIONS.map(([value, label]) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`creator-${index + 1}-agreement`}>Creator agreements</Label>
                  <Select
                    value={c.agreement_status}
                    onValueChange={(v) => updateCreator(index, { agreement_status: v as InfluencerCreator["agreement_status"] })}
                  >
                    <SelectTrigger id={`creator-${index + 1}-agreement`} aria-label={`Creator ${index + 1} agreement status`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {AGREEMENT_STATUS_OPTIONS.map(([value, label]) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={c.visit_completed}
                  onCheckedChange={(v) => updateCreator(index, { visit_completed: v === true })}
                />
                Visit completed
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberField
                  label="Milestones completed"
                  value={c.milestones_done}
                  onChange={(v) => updateCreator(index, { milestones_done: v })}
                />
                <NumberField
                  label="Milestone target"
                  value={c.milestones_total}
                  onChange={(v) => updateCreator(index, { milestones_total: v })}
                />
              </div>
              <Field
                label="Outstanding deliverables"
                value={c.outstanding}
                onChange={(v) => updateCreator(index, { outstanding: v })}
                multiline
              />
              <div className="space-y-3 border-t border-border pt-3">
                <h6 className="text-sm font-semibold text-primary">Content performance</h6>
              {c.reels.map((r, ri) => (
                <div key={ri} className="space-y-3 border-l-2 border-border pl-3">
                  <div className="flex justify-between">
                    <p className="text-sm font-medium">Reel {ri + 1}</p>
                    <Button
                      title="Remove reel"
                      aria-label={`Remove creator ${index + 1} reel ${ri + 1}`}
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        updateCreator(index, { reels: c.reels.filter((_, n) => n !== ri) })
                      }
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {(["label", "url"] as const).map((key) => (
                      <Field
                        key={key}
                        label={key === "label" ? "Reel title" : "Content link"}
                        value={r[key]}
                        onChange={(v) =>
                          updateCreator(index, {
                            reels: c.reels.map((x, n) => (n === ri ? { ...x, [key]: v } : x)),
                          })
                        }
                      />
                    ))}
                    {(["views", "likes", "comments"] as const).map((key) => (
                      <NumberField
                        key={key}
                        label={key === "views" ? "Views" : key === "likes" ? "Likes" : "Comments"}
                        value={r[key]}
                        onChange={(v) =>
                          updateCreator(index, {
                            reels: c.reels.map((x, n) => (n === ri ? { ...x, [key]: v } : x)),
                          })
                        }
                      />
                    ))}
                  </div>
                </div>
              ))}
              <Button
                variant="outline"
                onClick={() => updateCreator(index, { reels: [...c.reels, blankReel()] })}
              >
                <Plus className="mr-2 h-4 w-4" />
                Add tracked reel
              </Button>
              </div>
            </section>
          ))}
          <Button
            variant="outline"
            onClick={() => setPayload((p) => ({ ...p, creators: [...p.creators, blankCreator()] }))}
          >
            <Plus className="mr-2 h-4 w-4" />
            Add creator
          </Button>
          </section>

          <section className="card-surface space-y-4 p-4 sm:p-5">
            <h4 className="font-display text-lg font-medium text-primary">Programme overview</h4>
            <Field
              label="Collaboration model"
              value={payload.collaboration_model}
              onChange={(v) => setText("collaboration_model", v)}
            />
            <Field
              label="Agreed deliverables"
              value={payload.standard_deliverables}
              onChange={(v) => setText("standard_deliverables", v)}
              multiline
            />
            <Field
              label="Posting schedule"
              value={payload.posting_schedule}
              onChange={(v) => setText("posting_schedule", v)}
              multiline
            />
          </section>

          <section className="card-surface space-y-4 p-4 sm:p-5">
            <div>
              <h4 className="font-display text-lg font-medium text-primary">Creator outreach SOP</h4>
              <p className="text-sm text-muted-foreground">These same steps and updates appear in the client dashboard after approval.</p>
            </div>
            {SETUP_STEP_FIELDS.map(({ key, title }, index) => (
              <div key={key} className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
                <div className="space-y-1.5">
                  <Label htmlFor={`setup-${key}-status`}>Step 0{index + 1} · {title}</Label>
                  <Select
                    value={payload.setup_steps[key].status}
                    onValueChange={(v) => setSetupStep(key, { status: v as InfluencerSetupSteps[typeof key]["status"] })}
                  >
                    <SelectTrigger id={`setup-${key}-status`} aria-label={`${title} status`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {SETUP_STEP_STATUS_OPTIONS.map(([value, label]) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Field
                  label={`${title} · client update`}
                  value={payload.setup_steps[key].detail}
                  onChange={(v) => setSetupStep(key, { detail: v })}
                  multiline
                />
              </div>
            ))}
          </section>

          <section className="card-surface space-y-4 p-4 sm:p-5">
            <h4 className="font-display text-lg font-medium text-primary">Month 1 checklist</h4>
            <p className="text-sm text-muted-foreground">Add concise client-facing highlights for this reporting month.</p>
          <Field
            label="Month 1 checklist · completed or in progress"
            value={payload.highlights}
            onChange={(v) => setText("highlights", v)}
            multiline
          />
          </section>

          <section className="card-surface space-y-4 p-4 sm:p-5">
            <h4 className="font-display text-lg font-medium text-primary">What happens next</h4>
          <Field
            label="Next steps for the client update"
            value={payload.next_steps}
            onChange={(v) => setText("next_steps", v)}
            multiline
          />
          </section>
          {report?.status === "draft" ? (
            <label className="block space-y-2">
              <span className="inline-flex items-center gap-2 text-sm font-medium">
                <FileUp className="h-4 w-4" />
                Report PDF
              </span>
              <Input
                type="file"
                accept="application/pdf"
                aria-label="Report PDF"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  if (file.type !== "application/pdf" || file.size > 10 * 1024 * 1024) {
                    toast.error("Choose a PDF up to 10 MB");
                    return;
                  }
                  setBusy(true);
                  const path = `${workspace.client_id}/influencer-reports/${report.id}/${crypto.randomUUID()}.pdf`;
                  try {
                    const { error } = await supabase.storage
                      .from("client-files")
                      .upload(path, file, { contentType: "application/pdf" });
                    if (error) throw error;
                    setAttachment(path);
                    toast.success("PDF uploaded; save the draft to attach it");
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : "Upload failed");
                  } finally {
                    setBusy(false);
                  }
                }}
              />
              {attachment ? (
                <p className="text-sm text-muted-foreground">PDF attached to draft</p>
              ) : null}
            </label>
          ) : null}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || !dirty} onClick={save}>
          <Save className="mr-2 h-4 w-4" />
          Save draft
        </Button>
        {report?.status === "draft" ? (
          <Button variant="outline" disabled={busy || dirty} onClick={() => decide("submit")}>
            <Send className="mr-2 h-4 w-4" />
            Submit to management
          </Button>
        ) : null}
        {report?.status === "submitted" && workspace.can_approve ? (
          <>
            <Button disabled={busy || dirty} onClick={() => decide("approve")}>
              <Check className="mr-2 h-4 w-4" />
              Approve for client
            </Button>
            <Button variant="outline" disabled={busy || dirty} onClick={() => decide("return")}>
              <Undo2 className="mr-2 h-4 w-4" />
              Return to draft
            </Button>
          </>
        ) : null}
      </div>
    </div>
  );
}
