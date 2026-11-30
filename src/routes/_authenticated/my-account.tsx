import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, UserRound } from "lucide-react";
import { toast } from "sonner";
import { WhoPays } from "@/components/WhoPays";
import { InfluencerPrograms } from "@/components/InfluencerPrograms";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/finance/Invoices";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { useMyHotel } from "@/lib/my-hotel";
import { INVOICE_TYPE_LABEL, type InvoiceStatus } from "@/lib/invoices";
import { CardSkeleton } from "@/components/Skeletons";

type OwnerInvoice = {
  id: string;
  hotel_name: string;
  invoice_no: string;
  invoice_type: keyof typeof INVOICE_TYPE_LABEL;
  amount_inr: number;
  due_on: string;
  status: InvoiceStatus;
  paid_amount_inr: number;
  late_interest_pct: number | null;
};

type OwnerDocument = { id: string; type: string; file_path: string; status: string };

export const Route = createFileRoute("/_authenticated/my-account")({
  head: () => ({ meta: [{ title: "Account — Alcor North Star" }] }),
  component: MyAccount,
});

function MyAccount() {
  const { profile, loading } = useAuth();
  const clientId = profile?.client_id ?? "";
  const { data: hotel } = useMyHotel(clientId);
  const { data: documents = [] } = useQuery({
    queryKey: ["my-documents", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_documents");
      if (error) throw error;
      return data as unknown as OwnerDocument[];
    },
  });
  const { data: contact } = useQuery({
    queryKey: ["my-alcor-contact", clientId],
    enabled: !!clientId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_my_alcor_contact");
      if (error) throw error;
      return (data ?? [])[0] ?? null;
    },
  });

  if (loading && !clientId) return <CardSkeleton className="h-72" />;
  if (!clientId) {
    return <div className="client-home-theme space-y-5"><PageHeader title="Account" /><p className="card-surface p-5 text-sm text-muted-foreground">Your account details will appear once your login is linked to your hotel.</p></div>;
  }

  return (
    <div className="client-home-theme space-y-6">
      <PageHeader title="Account" description={hotel?.hotel_name ? `Account details for ${hotel.hotel_name}.` : "Your account details, documents and billing information."} />
      <section className="card-surface flex items-start gap-3 p-5">
        <UserRound className="mt-0.5 h-5 w-5 text-gold" />
        <div>
          <h2 className="text-section-title font-semibold">Alcor contact</h2>
          <p className="mt-1 text-sm text-muted-foreground">{contact?.full_name ?? "Your account manager"}</p>
          {contact?.email ? <a className="text-sm text-primary underline-offset-4 hover:underline" href={`mailto:${contact.email}`}>{contact.email}</a> : null}
        </div>
      </section>
      <section className="card-surface p-5">
        <h2 className="mb-2 text-section-title font-semibold">My documents</h2>
        {documents.length ? documents.map((doc) => (
          <div key={doc.id} className="flex items-center justify-between gap-3 border-b border-border/60 py-2 last:border-0">
            <span className="flex items-center gap-2 text-sm"><FileText className="h-4 w-4 text-muted-foreground" />{doc.type}</span>
            <Button variant="outline" size="sm" onClick={async () => {
              const { data, error } = await supabase.storage.from("client-files").createSignedUrl(doc.file_path, 60);
              if (error) toast.error(error.message);
              else if (data) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
            }}><Download className="mr-2 h-4 w-4" />Download</Button>
          </div>
        )) : <p className="text-sm text-muted-foreground">No agreement files available yet.</p>}
      </section>
      <OwnerInvoices />
      <WhoPays clientId={clientId} />
      <InfluencerPrograms clientId={clientId} />
    </div>
  );
}

/** Only this client's invoices are returned by my_invoices(); internal notes are not exposed. */
function OwnerInvoices() {
  const { data = [] } = useQuery({
    queryKey: ["my-invoices"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_invoices");
      if (error) throw error;
      return data as unknown as OwnerInvoice[];
    },
  });
  if (!data.length) return null;
  const multi = new Set(data.map((invoice) => invoice.hotel_name)).size > 1;
  const date = (value: string) => new Date(`${value}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
  return (
    <section>
      <h2 className="mb-3 text-section-title font-semibold">Invoices</h2>
      <ul className="divide-y divide-border/60 card-surface">
        {data.map((invoice) => (
          <li key={invoice.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
            <span className="font-medium">{invoice.invoice_no}</span>
            <span className="text-muted-foreground">{INVOICE_TYPE_LABEL[invoice.invoice_type]}{multi ? ` · ${invoice.hotel_name}` : ""}</span>
            <span className="text-muted-foreground">Due {date(invoice.due_on)}</span>
            <span className="ml-auto tabular-nums">₹{Number(invoice.amount_inr).toLocaleString("en-IN")}</span>
            {invoice.status === "part_paid" ? <span className="text-xs text-muted-foreground">paid ₹{Number(invoice.paid_amount_inr).toLocaleString("en-IN")}</span> : null}
            <StatusBadge s={invoice.status} />
          </li>
        ))}
      </ul>
      {data.some((invoice) => invoice.status === "overdue" && invoice.late_interest_pct) ? <p className="mt-2 text-xs text-muted-foreground">Overdue invoices carry late interest as per your agreement.</p> : null}
    </section>
  );
}
