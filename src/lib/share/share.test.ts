import { describe, expect, it } from "vitest";
import { networkOf } from "./network";
import { parseProgress } from "./progress";
import { endOfDay, lastDay, linkState } from "./types";

describe("which addresses count as one network", () => {
  it("keeps IPv4 addresses apart", () => {
    expect(networkOf("203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(networkOf("203.0.113.8")).not.toBe(networkOf("203.0.113.7"));
  });

  it("puts every address of an IPv6 /64 together, however it's written", () => {
    const one = networkOf("2001:db8:1:2:aaaa:bbbb:cccc:dddd");
    for (const same of ["2001:db8:1:2::1", "2001:0DB8:0001:0002::", "[2001:db8:1:2:1:2:3:4]", "2001:db8:1:2::5%eth0"]) expect(networkOf(same), same).toBe(one);
    expect(networkOf("2001:db8:1:3::1")).not.toBe(one);
    expect(networkOf("::1")).toBe("0:0:0:0::/64");
  });

  it("copes without an address", () => {
    expect(networkOf("")).toBe("unknown");
  });
});

describe("whether a link is on", () => {
  const link = { revoked_at: null, expires_at: null, published: true };
  const now = Date.parse("2026-12-03T12:00:00Z");
  it("says why it isn't", () => {
    expect(linkState(link, now)).toBe("on");
    expect(linkState({ ...link, published: false }, now)).toBe("unpublished");
    expect(linkState({ ...link, expires_at: "2026-12-03T11:59:59Z" }, now)).toBe("expired");
    expect(linkState({ ...link, expires_at: "2026-12-03T12:00:01Z" }, now)).toBe("on");
    expect(linkState({ ...link, revoked_at: "2026-12-01T00:00:00Z", published: false }, now)).toBe("off");
  });

  it("ends after the chosen day is over everywhere in the US", () => {
    expect(endOfDay("2026-12-03")).toBe("2026-12-04T11:59:59.000Z");
    expect(lastDay("2026-12-04T11:59:59.000Z")).toBe("Dec 3, 2026");
    for (const bad of ["", "soon", "2026-13-40", "12/3/2026"]) expect(endOfDay(bad)).toBeNull();
  });
});

describe("a visitor's saved progress", () => {
  it("reads what it wrote and ignores anything else", () => {
    const saved = { attempts: { a: { response: {}, result: {}, passed: true } }, passed: ["a"], completed: true };
    expect(parseProgress(JSON.stringify(saved))).toEqual(saved);
    for (const bad of [null, "", "{", "null", "[]", "5", '{"attempts":null,"passed":[]}', '{"attempts":{}}']) expect(parseProgress(bad), String(bad)).toBeNull();
    expect(parseProgress('{"attempts":{},"passed":[1,"b"],"completed":"yes"}')).toEqual({ attempts: {}, passed: ["b"], completed: false });
  });
});
