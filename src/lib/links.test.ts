import { describe, expect, it } from "vitest";
import { linkTarget } from "./links";
describe("linkTarget", () => {
  it("splits query", () => {
    expect(linkTarget("/tasks?task=abc&view=all")).toEqual({
      to: "/tasks",
      search: { task: "abc", view: "all" },
    });
    expect(linkTarget("/my-tasks")).toEqual({ to: "/my-tasks", search: {} });
  });
});
