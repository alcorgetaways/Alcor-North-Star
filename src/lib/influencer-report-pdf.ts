import { jsPDF } from "jspdf";
import { autoTable, type Table } from "jspdf-autotable";
import { int } from "./format";
import {
  influencerPayloadSchema,
  interactionRate,
  reportTotals,
  type InfluencerReport,
  type InfluencerSetupSteps,
} from "./influencer-report";
import { monthLabel } from "./kpi";
import { fmtDate } from "./launch";

const navy = "#102C4E";
const teal = "#075E57";
const gold = "#D5A73C";
const muted = "#455D70";
const margin = 42;

const measured = (value: number | null) => (value == null ? "Awaiting" : int(value));
const rateLabel = (value: number | null) => (value == null ? "Awaiting" : `${value.toFixed(2)}%`);

function pdfText(value: string) {
  return value.replace(/₹\s?/g, "Rs. ").replace(/[–—]/g, "-");
}

export function buildInfluencerReportPdf(report: InfluencerReport, hotelName: string) {
  const payload = influencerPayloadSchema.parse(report.payload);
  const totals = reportTotals(payload, report.month);
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const bodyWidth = width - margin * 2;
  const asOf = fmtDate(report.as_of);
  const period =
    report.kind === "snapshot"
      ? `Programme snapshot / ${asOf}`
      : `${monthLabel(report.month)} monthly report / As of ${asOf}`;
  doc.setProperties({
    title: `Influencer Collaboration Report | ${hotelName}`,
    author: "Alcor Getaways",
  });

  let y = 103;
  function write(text: string, size: number, color = navy, bold = false, serif = false) {
    doc.setFont(serif ? "times" : "helvetica", bold ? "bold" : "normal");
    doc.setFontSize(size);
    doc.setTextColor(color);
    const lines: string[] = doc.splitTextToSize(pdfText(text), bodyWidth);
    for (const line of lines) {
      if (y > height - 62) {
        doc.addPage();
        y = 103;
      }
      doc.text(line, margin, y);
      y += size * 1.3;
    }
  }

  function heading(text: string) {
    if (y + 58 > height - 48) {
      doc.addPage();
      y = 103;
    }
    y += 12;
    write(text, 15, navy, true);
  }

  function title(text: string) {
    write(period.toUpperCase(), 9, teal, true);
    y += 15;
    write(text, 26, navy, true, true);
  }

  function table(headers: string[], rows: string[][], firstColumnWidth?: number) {
    autoTable(doc, {
      startY: y,
      margin: { top: 96, bottom: 52, left: margin, right: margin },
      head: [headers],
      body: rows.map((row) => row.map(pdfText)),
      styles: { fontSize: 8.5, cellPadding: 6, textColor: navy, overflow: "linebreak" },
      headStyles: { fillColor: teal, textColor: "#FFFFFF" },
      alternateRowStyles: { fillColor: "#F8F6F0" },
      columnStyles: {
        0: { fontStyle: "bold", ...(firstColumnWidth ? { cellWidth: firstColumnWidth } : {}) },
      },
      rowPageBreak: "avoid",
    });
    const lastTable = (doc as jsPDF & { lastAutoTable?: Table }).lastAutoTable;
    y = (lastTable?.finalY ?? y) + 12;
  }

  title("Influencer Collaboration Report");
  write(hotelName, 13, muted);
  y += 8;

  const outreachInProgress = payload.creators.filter(
    (creator) => creator.outreach_status === "contacted" || creator.outreach_status === "in_discussion",
  ).length;
  const confirmedCreators = payload.creators.filter((creator) => creator.outreach_status === "confirmed").length;
  const approvedAgreements = payload.creators.filter((creator) => creator.agreement_status === "approved").length;
  const cards = [
    [payload.visit_target == null ? "Awaiting" : int(payload.visit_target), "Programme visit goal"],
    [
      `${int(totals.visits)} / ${payload.visit_target == null ? "-" : int(payload.visit_target)}`,
      "Visits completed",
    ],
    [payload.creators.length ? int(payload.creators.length) : "Awaiting", "Creator outreach"],
    [approvedAgreements ? `${int(approvedAgreements)} approved` : "Awaiting", "Creator agreements"],
    [measured(totals.views), "Content performance"],
  ] as const;
  const cardWidth = bodyWidth / cards.length;
  cards.forEach(([value, label], index) => {
    const x = margin + cardWidth * index;
    doc.setFillColor("#EAF5F1");
    doc.rect(x, y, cardWidth - 2, 48, "F");
    doc.setFillColor(teal);
    doc.rect(x, y, cardWidth - 2, 2, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(teal);
    doc.text(value, x + 7, y + 21, { maxWidth: cardWidth - 16 });
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(navy);
    doc.text(label, x + 7, y + 36);
  });
  y += 62;
  write(
    `Programme-to-date. ${outreachInProgress} creators are in contact and ${confirmedCreators} are confirmed. Follower base sums reported audiences across ${totals.followerCoverage} of ${payload.creators.length} creators and may include overlap. Reel counts are dated snapshots.`,
    8,
    muted,
  );

  heading("Programme overview");
  table(
    ["Item", "Details"],
    [
      ["Programme status", payload.programme_status],
      ["Collaboration model", payload.collaboration_model || "Not specified"],
      ["Visit target", payload.visit_target == null ? "Not specified" : int(payload.visit_target)],
      ["Combined follower base", `${measured(totals.followers)} · not unique reach`],
      ...(report.kind === "monthly" ? [["Visits this month", int(totals.monthVisits)]] : []),
      ["Agreed deliverables", payload.standard_deliverables || "Not specified"],
      ["Posting schedule", payload.posting_schedule || "Not specified"],
    ],
  );

  heading("Creator outreach SOP");
  const setupStatusLabel: Record<InfluencerSetupSteps["campaign_brief"]["status"], string> = {
    awaiting_update: "Awaiting update",
    not_started: "Not started",
    in_progress: "In progress",
    complete: "Complete",
    awaiting_hotel: "Awaiting hotel",
  };
  table(
    ["Step", "Status", "Client update"],
    [
      ["Set the brief", setupStatusLabel[payload.setup_steps.campaign_brief.status], payload.setup_steps.campaign_brief.detail || "Awaiting update"],
      ["Build shortlist", setupStatusLabel[payload.setup_steps.creator_shortlist.status], payload.setup_steps.creator_shortlist.detail || "Awaiting update"],
      ["Contact creators", setupStatusLabel[payload.setup_steps.creator_outreach.status], payload.setup_steps.creator_outreach.detail || "Awaiting update"],
      ["Share for review", setupStatusLabel[payload.setup_steps.hotel_review.status], payload.setup_steps.hotel_review.detail || "Awaiting update"],
    ],
  );

  heading("Creator summary");
  if (payload.creators.length) {
    table(
      ["Creator", "Stay dates", "City", "Followers", "Niche", "Outreach", "Agreement", "Done"],
      payload.creators.map((creator) => [
        [creator.name, creator.handle].filter(Boolean).join("\n") || "Not specified",
        [creator.stay_start, creator.stay_end].filter(Boolean).map(fmtDate).join(" to ") ||
          "Not specified",
        creator.city || "Not specified",
        measured(creator.followers),
        creator.niche || "Not specified",
        creator.outreach_status.replaceAll("_", " "),
        creator.agreement_status.replaceAll("_", " "),
        `${creator.milestones_done ?? "-"} / ${creator.milestones_total ?? "-"}`,
      ]),
    );
  } else write("No creators recorded.", 9, muted);

  heading("Month 1 checklist");
  write(payload.highlights || "No highlights recorded.", 9);

  doc.addPage();
  y = 103;
  title("Performance & deliverables");
  heading("Tracked reel performance");
  if (payload.creators.length) {
    const rows = payload.creators.flatMap((creator) => {
      const name = creator.name || "Not specified";
      if (!creator.reels.length) return [[name, "Awaiting", "Awaiting", "Awaiting", "Awaiting"]];
      return creator.reels.map((reel) => [
        [name, reel.label].filter(Boolean).join("\n"),
        measured(reel.views),
        measured(reel.likes),
        measured(reel.comments),
        rateLabel(interactionRate([reel])),
      ]);
    });
    table(
      ["Creator", "Views", "Likes", "Comments", "Interaction rate"],
      [
        ...rows,
        [
          `Total / weighted (${totals.tracked} tracked)`,
          measured(totals.views),
          measured(totals.likes),
          measured(totals.comments),
          rateLabel(totals.rate),
        ],
      ],
    );
    write(
      "The weighted rate divides total likes and comments by total views for fully measured reels.",
      8,
      muted,
    );
  } else write("Reel performance is awaiting measurement.", 9, muted);

  heading("Deliverable status");
  if (payload.creators.length) {
    table(
      ["Creator", "Done", "Outstanding"],
      payload.creators.map((creator) => [
        creator.name || "Not specified",
        `${creator.milestones_done ?? "-"} / ${creator.milestones_total ?? "-"}`,
        creator.outstanding || "None recorded",
      ]),
      120,
    );
  } else write("No deliverables recorded.", 9, muted);

  heading("What happens next");
  write(payload.next_steps || "No next steps recorded.", 9);

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFillColor(navy);
    doc.rect(0, 0, width, 73, "F");
    doc.setFillColor(gold);
    doc.lines(
      [
        [3, 9],
        [9, 3],
        [-9, 3],
        [-3, 9],
        [-3, -9],
        [-9, -3],
        [9, -3],
      ],
      49,
      23,
      [1, 1],
      "F",
      true,
    );
    doc.setFont("times", "bold");
    doc.setFontSize(20);
    doc.setTextColor("#FFFFFF");
    doc.text("Alcor North Star", 69, 39);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text("INFLUENCER MARKETING", width - margin, 38, { align: "right" });
    doc.setTextColor(gold);
    doc.text("ALCOR GETAWAYS", 70, 54);
    doc.setDrawColor("#DBE4E4");
    doc.line(margin, height - 37, width - margin, height - 37);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(muted);
    const [footer] = doc.splitTextToSize(
      pdfText(`Alcor Getaways  /  Prepared for ${hotelName}`),
      bodyWidth - 48,
    ) as string[];
    doc.text(footer ?? "Alcor Getaways", margin, height - 23);
    doc.text(`${page} / ${pages}`, width - margin, height - 23, { align: "right" });
  }
  return doc;
}

export function downloadInfluencerReportPdf(report: InfluencerReport, hotelName: string) {
  const property = hotelName.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "-").trim();
  buildInfluencerReportPdf(report, hotelName).save(
    `Alcor Influencer Report - ${property} - ${report.as_of}.pdf`,
  );
}
