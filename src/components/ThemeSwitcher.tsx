import { Check, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useTheme } from "@/hooks/useTheme";
import { THEMES, getTheme } from "@/lib/themes";
import { cn } from "@/lib/utils";

/** Top-bar palette button: every user picks their own portal theme. */
export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme();
  const current = getTheme(theme);

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Change theme (current: ${current.name})`}
          title="Change theme"
        >
          <Palette className="h-5 w-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(92vw,380px)] p-3">
        <div className="mb-2 flex items-baseline justify-between px-1">
          <p className="text-card-title font-semibold text-popover-foreground">Portal theme</p>
          <p className="text-label text-muted-foreground">Saved on this device</p>
        </div>
        <div
          role="radiogroup"
          aria-label="Portal theme"
          className="grid max-h-[60vh] grid-cols-2 gap-2 overflow-y-auto pr-0.5"
        >
          {THEMES.map((t) => {
            const active = t.id === theme;
            const [bg, surface, primary, accent] = t.swatches;
            return (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setTheme(t.id)}
                className={cn(
                  "group relative rounded-lg border p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-primary/50",
                )}
              >
                <div
                  className="relative h-14 overflow-hidden rounded-md"
                  style={{ background: bg }}
                >
                  <div
                    className="absolute inset-y-0 left-0 w-1/4"
                    style={{ background: primary, opacity: 0.92 }}
                  />
                  <div
                    className="absolute left-[32%] right-2 top-2 h-4 rounded-sm"
                    style={{ background: surface, boxShadow: "0 1px 2px rgb(0 0 0 / 15%)" }}
                  />
                  <div
                    className="absolute bottom-2 left-[32%] h-3 w-8 rounded-sm"
                    style={{ background: accent }}
                  />
                  <div
                    className="absolute bottom-2 left-[calc(32%+2.25rem)] h-3 w-5 rounded-sm"
                    style={{ background: primary }}
                  />
                  {active ? (
                    <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-primary text-primary-foreground">
                      <Check className="h-3 w-3" />
                    </span>
                  ) : null}
                </div>
                <p className="mt-1.5 px-0.5 text-small font-medium text-popover-foreground">
                  {t.name}
                </p>
                <p className="line-clamp-1 px-0.5 text-label text-muted-foreground">
                  {t.description}
                </p>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
