import { describe, expect, it } from "vitest";
import { makePost } from "../../__tests__/fixtures";
import { e6Id, e6Number } from "../../ib/ids";
import { kindOf, whyOf } from "./why";

describe("why a post is there", () => {
  it("is what added most above the usual", () => {
    expect(kindOf({ taste: 0.95, twins: 0.2, looks: 0.1 })).toBeNull();
    expect(kindOf({ taste: 0.6, twins: 0.4, looks: 0.1 })).toBe("twins");
    expect(kindOf({ taste: 0.6, twins: 0, looks: 0.4 })).toBe("looks");
    // nothing stands out: the tags, as today
    expect(kindOf({ taste: 0.1, twins: 0, looks: -0.3 })).toBeNull();
  });
  it("names the tags you stop at, never one that names nobody", () => {
    const p = makePost({ id: e6Id(1), tagList: ["paws", "tail", "ears", "unknown_artist"] } as never);
    const why = whyOf(new Map([[1, "looks"]]), { n: 9, nos: 0, pass: [], sure: { long: 1, pass: 1 }, long: [["paws", 1], ["tail", 3], ["ears", 2], ["unknown_artist", 9]] }, (x) => e6Number(x.id));
    expect(why(p)).toEqual({ kind: "looks", tags: ["tail", "ears"] });
    const one = whyOf(new Map([[1, "looks"]]), { n: 9, nos: 0, pass: [], sure: { long: 1, pass: 1 }, long: [["tail", 3], ["ears", 1]] }, (x) => e6Number(x.id));
    expect(one(p)?.tags).toEqual(["tail"]);
    expect(whyOf(new Map([[1, "looks"]]), null, (x) => e6Number(x.id))(p)).toBeNull();
  });
});
