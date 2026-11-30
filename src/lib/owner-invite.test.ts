import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { loginEmailAction, OWNER_LOGIN_CREATION } from "./security-rules";

describe("owner login invites never bypass the email switches", () => {
  it("holds owner login emails while either switch is off", () => {
    expect(loginEmailAction(false, { isOwner: true, ownerEmailsEnabled: false })).toBe("hold");
    expect(loginEmailAction(true, { isOwner: true, ownerEmailsEnabled: false })).toBe("hold");
    expect(loginEmailAction(false, { isOwner: true, ownerEmailsEnabled: true })).toBe("hold");
    expect(loginEmailAction(true, { isOwner: true, ownerEmailsEnabled: true })).toBe("send");
  });
  it("staff logins need only the main switch", () => {
    expect(loginEmailAction(true, { isOwner: false, ownerEmailsEnabled: false })).toBe("send");
  });
  it("no server code calls a Supabase auth method that emails directly", () => {
    expect(OWNER_LOGIN_CREATION).toBe("createUser");
    for (const f of ["src/lib/team.functions.ts", "src/lib/login-email.functions.ts", "src/lib/staff-import.functions.ts", "src/lib/client-import.functions.ts", "src/lib/admin.functions.ts"]) {
      const src = readFileSync(f, "utf8");
      expect(src, f).not.toMatch(/inviteUserByEmail|resetPasswordForEmail|signInWithOtp/);
    }
  });
  it("the login email sender checks the DB gate before making a link", () => {
    const src = readFileSync("src/lib/login-email.server.ts", "utf8");
    expect(src.indexOf("login_email_send_allowed")).toBeGreaterThan(-1);
    expect(src.indexOf("login_email_send_allowed")).toBeLessThan(src.indexOf("generateLink"));
  });
});
