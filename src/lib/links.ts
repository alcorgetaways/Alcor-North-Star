/** Split a stored notification link ("/tasks?task=…") into router `to` + `search`. */
export function linkTarget(link: string): { to: string; search: Record<string, string> } {
  const [path, query = ""] = link.split("?", 2) as [string, string?];
  const search: Record<string, string> = {};
  new URLSearchParams(query).forEach((v, k) => {
    search[k] = v;
  });
  return { to: path || "/", search };
}
