import { expect, it } from "vitest";
import { blankCreator, blankPayload, type InfluencerReport } from "./influencer-report";
import { buildInfluencerReportPdf } from "./influencer-report-pdf";

const snapshot: InfluencerReport = {
  id: "snapshot",
  kind: "snapshot",
  month: "2026-11-01",
  as_of: "2026-11-26",
  status: "approved",
  attachment_path: null,
  payload: {
    ...blankPayload(),
    visit_target: 5,
    creators: [
      {
        ...blankCreator(),
        name: "Measured Creator",
        followers: 123000,
        visit_completed: true,
        reels: [{ label: "First Reel", url: "", views: 150000, likes: 4436, comments: 11 }],
      },
      { ...blankCreator(), name: "Unmeasured Creator", outstanding: "First Feed Post" },
    ],
  },
};

it("generates the client-branded snapshot from structured data without an attachment", () => {
  const doc = buildInfluencerReportPdf(snapshot, "Example Hotel");
  expect(doc.getNumberOfPages()).toBe(2);
  const pdf = doc.output();
  for (const text of [
    "Alcor North Star",
    "Example Hotel",
    "PROGRAMME SNAPSHOT",
    "1,23,000",
    "1,50,000",
    "2.96%",
    "Awaiting",
    "First Feed Post",
    "1 / 2",
    "2 / 2",
  ])
    expect(pdf).toContain(text);
});

it("paginates long approved report sections and preserves the end of the report", () => {
  const details = "Outstanding work for the next reporting cycle. ".repeat(145);
  const doc = buildInfluencerReportPdf(
    {
      ...snapshot,
      kind: "monthly",
      payload: {
        ...snapshot.payload,
        creators: [
          { ...blankCreator(), name: "Creator", outstanding: details + "Final deliverable" },
        ],
        next_steps: details + "Final next step",
      },
    },
    "Another Hotel",
  );
  expect(doc.getNumberOfPages()).toBeGreaterThan(2);
  expect(doc.output()).toContain("Final deliverable");
  expect(doc.output()).toContain("Final next step");
});
