import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";

const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const actorEmail = process.env.ADMIN_ACTOR_EMAIL?.trim().toLowerCase();

if (!supabaseUrl || !serviceRoleKey || !actorEmail) {
  throw new Error("Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and ADMIN_ACTOR_EMAIL before running this script.");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  global: {
    fetch: (input, init) => {
      const headers = new Headers(typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined);
      if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
      headers.set("apikey", serviceRoleKey);
      if (serviceRoleKey.startsWith("sb_secret_") && headers.get("Authorization") === `Bearer ${serviceRoleKey}`) {
        headers.delete("Authorization");
      }
      return fetch(input, { ...init, headers });
    },
  },
  auth: { autoRefreshToken: false, persistSession: false },
});

async function requireData(result, label) {
  if (result.error) throw new Error(`${label}: ${result.error.message}`);
  return result.data;
}

const actor = await requireData(
  await supabase.from("profiles").select("id,email").ilike("email", actorEmail).maybeSingle(),
  "Find management actor",
);
if (!actor) throw new Error(`No profile found for ADMIN_ACTOR_EMAIL=${actorEmail}`);
const isManager = await requireData(
  await supabase.rpc("is_manager", { _user_id: actor.id }),
  "Verify management actor",
);
if (!isManager) throw new Error("ADMIN_ACTOR_EMAIL must belong to an admin or management account.");

const ronak = await requireData(
  await supabase.from("profiles").select("id,full_name,email").ilike("full_name", "%ronak%"),
  "Find Ronak profile",
);
const ashish = await requireData(
  await supabase.from("profiles").select("id,full_name,email").ilike("full_name", "%ashish%"),
  "Find Aashish/Ashish profile",
);
if (ronak?.length !== 1 || ashish?.length !== 1) {
  throw new Error(`Expected exactly one Ronak and one Ashish profile; found ${ronak?.length ?? 0} and ${ashish?.length ?? 0}. No changes made.`);
}

const [ronakUser, ashishUser] = await Promise.all([
  supabase.auth.admin.getUserById(ronak[0].id),
  supabase.auth.admin.getUserById(ashish[0].id),
]);
if (ronakUser.error || ashishUser.error) {
  throw new Error(`Could not read both Auth users: ${ronakUser.error?.message ?? ashishUser.error?.message}`);
}

const targetRonakEmail = "hotelsalesmastery@gmail.com";
const targetAshishEmail = "alcorsparesort@gmail.com";
const ronakCurrent = ronakUser.data.user.email?.toLowerCase();
const ashishCurrent = ashishUser.data.user.email?.toLowerCase();
const isTempEmail = (email) => /^northstar-email-swap-[a-z0-9-]+@example\.com$/.test(email ?? "");
const tempEmail = isTempEmail(ashishCurrent)
  ? ashishCurrent
  : `northstar-email-swap-${randomUUID()}@example.com`;

async function setAuthEmail(userId, email) {
  const { error } = await supabase.auth.admin.updateUserById(userId, {
    email,
    email_confirm: true,
  });
  if (error) throw new Error(`Auth email update to ${email} failed: ${error.message}`);
}

async function setProfileEmail(userId, email) {
  await requireData(
    await supabase.from("profiles").update({ email }).eq("id", userId),
    `Update profile email to ${email}`,
  );
}

// Recognize the completed state and safe intermediate states so the script can
// be re-run if a network interruption occurs partway through the swap.
if (ronakCurrent === targetRonakEmail && ashishCurrent === targetAshishEmail) {
  await setProfileEmail(ronak[0].id, targetRonakEmail);
  await setProfileEmail(ashish[0].id, targetAshishEmail);
  console.log("Login emails already match the requested people; profile email fields are synchronized.");
} else {
  const allowedRonak = new Set(["alcorsparesort@gmail.com", targetRonakEmail]);
  const allowedAshish = new Set(["hotelsalesmastery@gmail.com", targetAshishEmail]);
  if (!allowedRonak.has(ronakCurrent) || (!allowedAshish.has(ashishCurrent) && !isTempEmail(ashishCurrent))) {
    throw new Error(`Unexpected current Auth emails (Ronak: ${ronakCurrent}, Ashish: ${ashishCurrent}). No swap attempted.`);
  }

  let aEmail = ashishCurrent;
  let rEmail = ronakCurrent;
  if (aEmail !== targetAshishEmail) {
    if (aEmail !== tempEmail) {
      await setAuthEmail(ashish[0].id, tempEmail);
      aEmail = tempEmail;
    }
    await setProfileEmail(ashish[0].id, tempEmail);
  }
  if (rEmail !== targetRonakEmail) {
    await setAuthEmail(ronak[0].id, targetRonakEmail);
    rEmail = targetRonakEmail;
  }
  await setProfileEmail(ronak[0].id, targetRonakEmail);
  if (aEmail !== targetAshishEmail) {
    await setAuthEmail(ashish[0].id, targetAshishEmail);
  }
  await setProfileEmail(ashish[0].id, targetAshishEmail);
}

const { error: auditError } = await supabase.rpc("log_admin_action", {
  _actor: actor.id,
  _action: "swap_staff_login_emails",
  _target_type: "staff_accounts",
  _target_id: `${ronak[0].id},${ashish[0].id}`,
  _details: {
    ronak_email: targetRonakEmail,
    ashish_email: targetAshishEmail,
    permissions_changed: false,
  },
});
if (auditError) throw new Error(`Email swap completed, but the audit entry failed: ${auditError.message}`);

console.log(`Done. Ronak (${ronak[0].full_name}) now signs in with ${targetRonakEmail}.`);
console.log(`Done. Ashish (${ashish[0].full_name}) now signs in with ${targetAshishEmail}.`);
