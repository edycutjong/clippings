import { describe, expect, it } from "vitest";
import { runLoopProbe } from "./probe.ts";
import { FakeKV, FakeReddit } from "./__tests__/fakes.ts";
import { APP, COMMENTS, POSTS } from "./tiles/__fixtures__/sample.ts";

describe("loop probe (dev subs)", () => {
  it("runs the whole loop under a prefix, posts nothing, and leaves no unprefixed key", async () => {
    const kv = new FakeKV();
    const reddit = new FakeReddit(structuredClone(POSTS), structuredClone(COMMENTS), APP);
    const logs: string[] = [];
    const r = await runLoopProbe(kv, reddit, "kitchenmishaps", (l) => logs.push(l));
    expect(Object.entries(r).filter(([, v]) => v !== "ok")).toEqual([]);
    expect(reddit.submitted).toHaveLength(0);
    expect(reddit.appComments).toHaveLength(0);
    expect([...kv.data.keys()].filter((k) => !k.startsWith("probe:") && k !== "loop-probe:last")).toEqual([]);
  });
});
