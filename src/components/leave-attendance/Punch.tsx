import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Camera, MapPin, CheckCircle2, Loader2, AlertTriangle, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { geoError, istTime, MODE_LABEL } from "@/lib/leave-attendance";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { verifyPunchFace } from "@/lib/face-verify.functions";
import { useServerFn } from "@tanstack/react-start";

export const SELFIE_BUCKET = "attendance-selfies";
type Punch = { id: string; kind: string; at: string; within_fence: boolean | null; distance_m: number | null; source: string };
const todayIST = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

function getPosition(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      return reject(new Error("Your browser does not support geolocation."));
    }

    // Attempt 1: Standard network/Wi-Fi accuracy FIRST (instant on PCs & laptops)
    navigator.geolocation.getCurrentPosition(
      (p) => {
        resolve({
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
        });
      },
      (err1) => {
        console.warn(`[Geolocation] Standard scan failed (${err1.message}). Trying high accuracy fallback...`);

        // Attempt 2: Fallback to high accuracy if standard failed
        navigator.geolocation.getCurrentPosition(
          (p2) => {
            resolve({
              lat: p2.coords.latitude,
              lng: p2.coords.longitude,
              accuracy: p2.coords.accuracy,
            });
          },
          (err2) => {
            console.error("[Geolocation Final Error]:", err2);
            let msg = "Could not capture location: ";
            if (err2.code === 1) {
              msg = "Location permission denied. Please allow location in Chrome and Windows Privacy settings.";
            } else if (err2.code === 2) {
              msg = "Location unavailable. Please make sure your laptop Wi-Fi is turned ON so Windows can detect your office location.";
            } else if (err2.code === 3) {
              msg = "Location request timed out. Please refresh and ensure Windows Location service is ON.";
            } else {
              msg += err2.message || "Unknown error";
            }
            reject(new Error(msg));
          },
          { enableHighAccuracy: true, timeout: 10_000, maximumAge: 120_000 }
        );
      },
      // enableHighAccuracy: false + 2-minute cache tolerance = instant response
      { enableHighAccuracy: false, timeout: 6_000, maximumAge: 120_000 }
    );
  });
}



/** Today's login / logout with selfie + location. Time is stamped by the server. */
export function PunchCard() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [cam, setCam] = useState<"in" | "out" | null>(null);
  const info = useQuery({
    queryKey: ["attendance-today", user?.id],
    enabled: Boolean(user),
    queryFn: async () => {
      const [p, prof, s] = await Promise.all([
        supabase.from("attendance_punches").select("id, kind, at, within_fence, distance_m, source").eq("user_id", user!.id).eq("day", todayIST()).order("at"),
        supabase.from("profiles").select("attendance_mode").eq("id", user!.id).single(),
        supabase.from("attendance_settings").select("shift_start, grace_minutes, selfie_required").single(),
      ]);
      if (p.error) throw p.error;
      return {
        punches: (p.data ?? []) as Punch[],
        mode: (prof.data as { attendance_mode?: string } | null)?.attendance_mode ?? "office_geofence",
        settings: s.data as { shift_start: string; grace_minutes: number; selfie_required: boolean } | null,
      };
    },
  });
  const last = info.data?.punches.at(-1);
  const next: "in" | "out" = last?.kind === "in" ? "out" : "in";
  const mode = info.data?.mode ?? "office_geofence";
  const verifyFace = useServerFn(verifyPunchFace);

  const punch = useMutation({
    mutationFn: async ({ kind, selfie, pos }: { kind: "in" | "out"; selfie: Blob | null; pos: GeoPos | null }) => {
      let path: string | null = null;
      if (selfie) {
        path = `${user!.id}/${todayIST()}-${kind}-${Date.now()}.jpg`;
        const up = await supabase.storage.from(SELFIE_BUCKET).upload(path, selfie, { contentType: "image/jpeg" });
        if (up.error) throw up.error;
  
        // Face verification
        const faceResult = await verifyFace({ data: { selfiePath: path } });
        if (!faceResult.hasReferencePhotos) {
          throw new Error("No face registered yet! Please upload your 3 reference photos in Settings.");
        }
        if (!faceResult.verified) {
          throw new Error(`Face mismatch: ${faceResult.reason ?? "Selfie does not match registered profile."}`);
        }
      }
  
      const { data, error } = await supabase.rpc("attendance_punch", {
        _kind: kind,
        _lat: (pos?.lat ?? null) as number,
        _lng: (pos?.lng ?? null) as number,
        _accuracy: (pos?.accuracy ?? null) as number,
        _selfie_path: path as string,
      });
      if (error) throw new Error(error.message);
      return data as { within_fence: boolean; distance_m: number | null; location: string | null };
    },
    onSuccess: (r, v) => {
      toast.success(`${v.kind === "in" ? "Logged in" : "Logged out"}${r.location ? ` · ${r.distance_m ?? 0} m from ${r.location}` : ""}`);
      setCam(null);
      void qc.invalidateQueries({ queryKey: ["attendance-today"] });
      void qc.invalidateQueries({ queryKey: ["attendance-summary"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  

  const start = (kind: "in" | "out") => (info.data?.settings?.selfie_required === false ? punch.mutate({ kind, selfie: null, pos: null }) : setCam(kind));
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-section-title font-semibold">Today</h2>
          <p className="text-label text-muted-foreground">{MODE_LABEL[mode] ?? mode}{info.data?.settings ? ` · shift ${info.data.settings.shift_start.slice(0, 5)} (+${info.data.settings.grace_minutes} min grace)` : ""}</p>
        </div>
        <Button size="lg" disabled={punch.isPending || info.isLoading} onClick={() => start(next)}>
          <Camera className="mr-2 h-5 w-5" />{punch.isPending ? "Saving…" : next === "in" ? "Log in" : "Log out"}
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {(info.data?.punches ?? []).map((p) => (
          <span key={p.id} className="inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm">
            {p.kind === "in" ? "In" : "Out"} {istTime(p.at)}
            {p.source === "regularization" ? " · regularized" : p.within_fence ? <MapPin className="h-3.5 w-3.5 text-emerald-600" aria-label="inside office" /> : p.distance_m !== null ? ` · ${p.distance_m} m away` : ""}
          </span>
        ))}
        {!info.isLoading && !(info.data?.punches ?? []).length ? <span className="text-sm text-muted-foreground">Not logged in yet today.</span> : null}
      </div>
      <SelfieDialog open={cam !== null} kind={cam ?? "in"} busy={punch.isPending} mode={mode} onClose={() => setCam(null)} onCapture={(blob, pos) => punch.mutate({ kind: cam ?? "in", selfie: blob, pos })} />
    </section>
  );
}

type GeoPos = { lat: number; lng: number; accuracy: number };

function SelfieDialog({
  open,
  kind,
  busy,
  mode,
  onClose,
  onCapture,
}: {
  open: boolean;
  kind: "in" | "out";
  busy: boolean;
  mode: string;
  onClose: () => void;
  onCapture: (b: Blob, pos: GeoPos | null) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [locState, setLocState] = useState<
    | { status: "detecting" }
    | { status: "verified"; pos: GeoPos }
    | { status: "error"; message: string }
  >({ status: "detecting" });

  // 1. Fetch location as soon as dialog opens
  const detectLocation = () => {
    if (mode === "field") {
      setLocState({ status: "verified", pos: { lat: 0, lng: 0, accuracy: 0 } });
      return;
    }
    setLocState({ status: "detecting" });

    if (!("geolocation" in navigator)) {
      setLocState({ status: "error", message: "Browser does not support geolocation." });
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (p) => {
        const pos: GeoPos = {
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          accuracy: p.coords.accuracy,
        };
        const err = geoError(pos, mode);
        if (err) {
          setLocState({ status: "error", message: err });
        } else {
          setLocState({ status: "verified", pos });
        }
      },
      (err) => {
        let msg = "Could not get location.";
        if (err.code === 1) msg = "Location permission denied. Please allow location in your browser.";
        else if (err.code === 2) msg = "Location unavailable. Please make sure Wi-Fi is turned ON.";
        else if (err.code === 3) msg = "Location request timed out. Please retry.";
        setLocState({ status: "error", message: msg });
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 60_000 }
    );
  };

  useEffect(() => {
    if (!open) return;
    detectLocation();
  }, [open, mode]);

  // 2. Camera feed
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    setCamError(null);
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: "user", width: 640, height: 640 }, audio: false })
      .then((s) => {
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          void video.current.play();
        }
      })
      .catch(() => setCamError("Camera not available — allow camera access to punch."));
    return () => stream?.getTracks().forEach((t) => t.stop());
  }, [open]);

  // 3. Capture image + pass verified location
  const snap = () => {
    const v = video.current;
    if (!v || !v.videoWidth || locState.status !== "verified") return;
    const c = document.createElement("canvas");
    const size = Math.min(v.videoWidth, v.videoHeight);
    c.width = 480;
    c.height = 480;
    c.getContext("2d")?.drawImage(v, (v.videoWidth - size) / 2, (v.videoHeight - size) / 2, size, size, 0, 0, 480, 480);
    c.toBlob((b) => b && onCapture(b, mode === "field" ? null : locState.pos), "image/jpeg", 0.85);
  };

  const isReady = locState.status === "verified" && !camError && !busy;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{kind === "in" ? "Log in selfie" : "Log out selfie"}</DialogTitle>
        </DialogHeader>

        {camError ? (
          <p role="alert" className="text-sm text-destructive">{camError}</p>
        ) : (
          <video ref={video} playsInline muted className="aspect-square w-full rounded-lg bg-black object-cover" />
        )}

        {/* --- DYNAMIC LOCATION STATUS BOX (Your Red Marked Area) --- */}
        <div className="rounded-lg border p-2.5 text-xs transition-colors">
          {locState.status === "detecting" && (
            <div className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
              <span>Detecting your location… please wait.</span>
            </div>
          )}

          {locState.status === "verified" && (
            <div className="flex items-center justify-between gap-2 text-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 dark:text-emerald-400 -m-2.5 p-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="font-medium">
                  Location verified {locState.pos.accuracy ? `(±${Math.round(locState.pos.accuracy)}m)` : ""} · Ready
                </span>
              </div>
            </div>
          )}

          {locState.status === "error" && (
            <div className="flex items-start justify-between gap-2 text-destructive bg-destructive/10 -m-2.5 p-2.5 rounded-lg border border-destructive/20">
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{locState.message}</span>
              </div>
              <button
                type="button"
                onClick={detectLocation}
                className="inline-flex items-center gap-1 font-medium underline hover:opacity-80 shrink-0 ml-2"
              >
                <RefreshCw className="h-3 w-3" /> Retry
              </button>
            </div>
          )}
        </div>

        {/* --- CAPTURE BUTTON (Enabled ONLY when location is verified) --- */}
        <Button disabled={!isReady} onClick={snap}>
          {busy ? "Saving…" : isReady ? "Capture & confirm" : "Waiting for location…"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
