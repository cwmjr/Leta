import { expect, it } from "vitest";
import { describeAction, describeDetails, peopleIn } from "./events";

it("says what happened, also for an action it doesn't know", () => {
  expect(describeAction("lesson.published")).toBe("Published a lesson");
  expect(describeAction("thing.went_well")).toBe("Thing went well");
  expect(describeDetails({ title: " A ", note: "Because" })).toEqual({ about: "A", reason: "Because" });
  expect(describeDetails({ name: "Terry", reason: 3 })).toEqual({ about: "Terry", reason: "" });
});

it("knows who it was about", () => {
  const users = new Map([["m1", "u1"], ["s1", "u2"]]);
  expect(peopleIn({ target_type: "user", target_id: "u9", details: {} }, users)).toEqual(["u9"]);
  expect(peopleIn({ target_type: "membership", target_id: "m1", details: {} }, users)).toEqual(["u1"]);
  expect(peopleIn({ target_type: "submission", target_id: "s1", details: {} }, users)).toEqual(["u2"]);
  expect(peopleIn({ target_type: null, target_id: null, details: { ftoUserId: "f", traineeUserId: "t" } }, users)).toEqual(["t", "f"]);
  expect(peopleIn({ target_type: "lesson", target_id: "l1", details: {} }, users)).toEqual([]);
});
