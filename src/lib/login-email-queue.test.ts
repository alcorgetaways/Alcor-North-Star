import { describe, expect, it, vi } from "vitest";

vi.mock("./email.server", () => ({
  sendEmail: vi.fn(),
  EmailNotConfiguredError: class extends Error {},
}));

import { pendingLoginEmails, sendLoginEmailRow } from "./login-email.server";
import { sendEmail } from "./email.server";

type Admin = Parameters<typeof pendingLoginEmails>[0];

describe("eligible login email queue", () => {
  it("uses the database eligible batch without a second unfiltered queue read", async () => {
    const staff = { id: "staff-row", user_id: "staff", to_address: "staff@example.invalid", attempts: 0 };
    const rpc = vi.fn().mockResolvedValue({ data: [staff], error: null });
    const from = vi.fn();
    expect(await pendingLoginEmails({ rpc, from } as unknown as Admin)).toEqual([staff]);
    expect(rpc).toHaveBeenCalledWith("pending_login_emails");
    expect(from).not.toHaveBeenCalled();
  });

  it("propagates eligible-batch read failures instead of silently treating them as an empty queue", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: "queue unavailable" } });
    await expect(pendingLoginEmails({ rpc } as unknown as Admin)).rejects.toThrow("queue unavailable");
  });

  it("rechecks the send gate if a previously eligible row becomes held, without generating links or touching attempts", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
    const from = vi.fn();
    const generateLink = vi.fn();
    const admin = { rpc, from, auth: { admin: { generateLink } } } as unknown as Admin;
    expect(await sendLoginEmailRow(admin, { id: "owner-row", user_id: "owner", to_address: "owner@example.invalid", attempts: 0 })).toBe("held");
    expect(rpc).toHaveBeenCalledWith("login_email_send_allowed", { _user_id: "owner" });
    expect(from).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});