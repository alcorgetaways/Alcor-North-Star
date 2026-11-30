import { useEffect, useState } from "react";
import { DEFAULT_THEME, getStoredTheme, isThemeId, setTheme, type ThemeId } from "@/lib/themes";

export function useTheme() {
  const [theme, setState] = useState<ThemeId>(DEFAULT_THEME);

  useEffect(() => {
    setState(getStoredTheme());
    const onChange = (e: Event) => {
      const id = (e as CustomEvent).detail;
      if (isThemeId(id)) setState(id);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === "ns-theme") {
        const id = isThemeId(e.newValue) ? e.newValue : DEFAULT_THEME;
        setTheme(id);
      }
    };
    window.addEventListener("ns-theme-change", onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("ns-theme-change", onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  return { theme, setTheme };
}
