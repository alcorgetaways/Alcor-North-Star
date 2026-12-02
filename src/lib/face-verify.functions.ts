import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { nn } from "date-fns/locale";

export type VerifyResult = {
  verified: boolean;
  hasReferencePhotos: boolean;
  confidence?: number;
  reason?: string;
};

export const verifyPunchFace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { selfiePath: string }) => input)
  .handler(async ({ data, context }): Promise<VerifyResult> => {
    const { supabase, userId } = context;

    // 1. Fetch user's registered master reference photos
    const { data: references, error: refError } = await supabase
      .from("profile_face_references")
      .select("photo_path, slot_number")
      .eq("user_id", userId)
      .order("slot_number");

    if (refError) throw new Error(refError.message);

    if (!references || references.length === 0) {
      console.warn(`[FaceVerify] User ${userId} has no reference photos registered.`);
      return { 
        verified: true, 
        hasReferencePhotos: false, 
        reason: "No reference photos registered yet." 
      };
    }

    // 2. Generate signed URLs
    const refUrls: { slot: number; url: string }[] = [];
    for (const ref of references) {
      const { data: signed } = await supabase.storage
        .from("attendance-references")
        .createSignedUrl(ref.photo_path, 120);
      if (signed?.signedUrl) {
        refUrls.push({ slot: ref.slot_number, url: signed.signedUrl });
      }
    }

    const { data: selfieSigned } = await supabase.storage
      .from("attendance-selfies")
      .createSignedUrl(data.selfiePath, 120);

    if (!selfieSigned?.signedUrl) {
      throw new Error("Unable to access live selfie for verification.");
    }

    // 3. AI Biometric Comparison (High Detail & Strict)
    try {
      const apiKey = process.env["OPENAI_API_KEY"];
      if (!apiKey) {
        return {
          verified: false,
          hasReferencePhotos: true,
          reason: "Face verification is not configured (missing OPENAI_API_KEY in .env).",
        };
      }

      const promptContent: any[] = [
        {
          type: "text",
          text: `You are an automated biometric face-verification security system for company attendance.
TASK: Determine with 100% certainty if the person in IMAGE 1 (Live Punch Selfie) is the EXACT SAME human individual shown in the Master Reference Photos (Images 2, 3, 4).

CRITICAL BIOMETRIC CRITERIA:
- Compare facial bone structure, nose shape/bridge, eye spacing, ear shape, and lip geometry.
- If the live selfie shows a different person, someone holding a phone/photo, an object, or is covered/unrecognizable, set "matched": false and "confidence": 0.
- If they are two different people, even if they have similar hair or skin tone, you MUST return "matched": false.
- Be extremely strict. When in doubt, reject.

Return ONLY a JSON object:
{
  "matched": boolean, // true ONLY if it is beyond doubt the identical person
  "confidence": number, // 0.0 to 1.0 (strict likeness score)
  "reason": "Brief specific explanation of match or differences observed"
}`,
        },
        {
          type: "text",
          text: "IMAGE 1: [LIVE PUNCH SELFIE - TO VERIFY]",
        },
        {
          type: "image_url",
          image_url: { url: selfieSigned.signedUrl, detail: "high" },
        },
      ];

      refUrls.forEach((ref, idx) => {
        promptContent.push({
          type: "text",
          text: `IMAGE ${idx + 2}: [REGISTERED MASTER REFERENCE PHOTO #${ref.slot}]`,
        });
        promptContent.push({
          type: "image_url",
          image_url: { url: ref.url, detail: "high" },
        });
      });

      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "gpt-4o-mini", // Can also be upgraded to "gpt-4o" for maximum precision
          temperature: 0.0,
          response_format: { type: "json_object" },
          messages: [{ role: "user", content: promptContent }],
        }),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.error("[FaceVerify] OpenAI error:", errorText);
        return {
          verified: false,
          hasReferencePhotos: true,
          reason: "Face verification service error. Please try again.",
        };
      }

      const result = await response.json();
      const content = result.choices?.[0]?.message?.content ?? "{}";
      const parsed = JSON.parse(content);

      // Require matched: true AND high confidence >= 0.82
      const isMatched = parsed.matched === true && Number(parsed.confidence ?? 0) >= 0.82;

      console.log("[FaceVerify Result]:", {
        matched: parsed.matched,
        confidence: parsed.confidence,
        reason: parsed.reason,
        finalDecision: isMatched ? "PASSED" : "REJECTED",
      });

      return {
        verified: isMatched,
        hasReferencePhotos: true,
        confidence: parsed.confidence,
        reason: parsed.reason ?? (isMatched ? "Face verified" : "Face does not match registered profile"),
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Unknown error";
      console.error("[FaceVerify Exception]:", message);
      return {
        verified: false,
        hasReferencePhotos: true,
        reason: `Verification failed: ${message}`,
      };
    }
  });
