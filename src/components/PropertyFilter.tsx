import { useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Building2, Check, ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { parsePropertyIds } from "@/lib/property-filter";

export function usePropertySelection() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  // A GBP view is always scoped to one property. Ignore older multi-select URLs.
  const ids = parsePropertyIds(search.props).slice(0, 1);
  const includeInternal = search.internal === true;
  const update = (nextIds: string[], internal = includeInternal) => {
    const scrollY = window.scrollY;
    const selected = nextIds.slice(0, 1);
    void navigate({
      to: ".",
      search: (prev) => {
        const { props: _props, internal: _internal, ...rest } = prev;
        return { ...rest, ...(selected.length ? { props: selected[0] } : {}), ...(internal ? { internal: true } : {}) };
      },
    }).then(() => requestAnimationFrame(() => window.scrollTo({ top: scrollY, behavior: "auto" })));
  };
  return { ids, includeInternal, update };
}

export type PropertyOption = { id: string; name: string; internal: boolean };

/** Click-to-open property picker. Selection is deliberately single-property only. */
export function PropertyFilter({
  options,
  selectedId,
  onSelect,
  showInternalToggle = true,
}: {
  options: PropertyOption[];
  selectedId?: string;
  onSelect?: (id: string) => void;
  showInternalToggle?: boolean;
}) {
  const { ids, includeInternal, update } = usePropertySelection();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const available = [...new Map(options.map((o) => [o.id, o])).values()].filter((o) => includeInternal || !o.internal);
  const filtered = available.filter((o) => o.name.toLowerCase().includes(query.toLowerCase()));
  const selected = selectedId ?? ids[0] ?? "";
  const selectedProperty = options.find((o) => o.id === selected);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="max-w-full gap-2" aria-label="Select one property" aria-expanded={open}>
          <Building2 className="h-4 w-4 shrink-0" />
          <span className="max-w-48 truncate">{selectedProperty?.name ?? "Select a property"}</span>
          <ChevronDown className="h-4 w-4 shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={4}
        avoidCollisions={false}
        collisionPadding={8}
        sticky="partial"
        className="w-80 max-w-[calc(100vw-1rem)] max-h-[min(22rem,calc(100dvh-8rem))] space-y-3 overflow-hidden"
      >
        <p className="font-semibold">Select one property</p>
        <div className="relative">
          <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input aria-label="Search properties" placeholder="Search properties" value={query} onChange={(e) => setQuery(e.target.value)} className="pl-8" />
        </div>
        {showInternalToggle ? <label className="flex items-center justify-between gap-2 text-sm">
          <span>Include internal profiles</span>
          <Switch checked={includeInternal} onCheckedChange={(value) => update(ids, value)} />
        </label> : null}
        <div className="max-h-[min(12rem,calc(100dvh-20rem))] min-h-20 space-y-1 overflow-y-auto overscroll-contain">
          {filtered.map((property) => (
            <Button
              key={property.id}
              type="button"
              variant="ghost"
              className="w-full justify-between font-normal"
              onClick={() => {
                if (onSelect) onSelect(property.id);
                else update([property.id]);
                setOpen(false);
              }}
            >
              <span className="truncate">
                {property.name}
                {property.internal ? <span className="ml-1 text-xs text-muted-foreground">Internal</span> : null}
              </span>
              {selected === property.id ? <Check className="ml-2 h-4 w-4 shrink-0 text-primary" /> : null}
            </Button>
          ))}
          {!filtered.length ? <p className="py-3 text-sm text-muted-foreground">No matching properties</p> : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
