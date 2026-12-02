import { describe, expect, it } from "vitest";
import { buildSmtpData } from "./smtp.server";

const user = "noreply@alcorgetaways.com";
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));

describe("buildSmtpData", () => {
  it("keeps plain text mail single-part when there are no attachments", () => {
    const data = buildSmtpData({ to: "a@b.co", subject: "Hi", text: "Hello" }, user);
    expect(data).toContain("Content-Type: text/plain; charset=UTF-8");
    expect(data).toContain("Content-Transfer-Encoding: base64");
    expect(data).not.toContain("multipart/");
  });

  it("adds each attachment as a base64 part in multipart/mixed", () => {
    const pdf = btoa("%PDF-1.4 test invoice");
    const data = buildSmtpData(
      { to: "a@b.co", cc: ["c@d.co"], subject: "Invoice", text: "Please find the invoice.", attachments: [{ filename: 'inv"oice\r\n.pdf', mimeType: "application/pdf", contentBase64: pdf }] },
      user,
    );
    const boundary = /boundary="([^"]+)"/.exec(data)?.[1];
    expect(data).toMatch(/^From: Alcor North Star <noreply@alcorgetaways.com>/);
    expect(data).toContain("Content-Type: multipart/mixed;");
    expect(data).toContain("Cc: <c@d.co>");
    expect(data).toContain('Content-Disposition: attachment; filename="inv_oice_.pdf"');
    expect(data).toContain("Content-Type: application/pdf;");
    expect(data.trimEnd().endsWith(`--${boundary}--`)).toBe(true);
    const parts = data.split(`--${boundary}`);
    expect(parts).toHaveLength(4); // headers, body, attachment, closing
    expect(unb64(parts[1]!.split("\r\n\r\n")[1]!)).toBe("Please find the invoice.");
    expect(unb64(parts[2]!.split("\r\n\r\n")[1]!)).toBe("%PDF-1.4 test invoice");
    expect(data.split("\r\n").every((l) => l.length <= 998 && !l.startsWith("."))).toBe(true);
  });

  it("nests the html alternative inside the mixed part", () => {
    const data = buildSmtpData({ to: "a@b.co", subject: "x", text: "t", html: "<p>h</p>", attachments: [{ filename: "a.txt", mimeType: "bad type", contentBase64: btoa("x") }] }, user);
    expect(data).toContain("Content-Type: multipart/mixed;");
    expect(data).toContain("Content-Type: multipart/alternative;");
    expect(data).toContain('Content-Type: application/octet-stream; name="a.txt"');
  });
});
