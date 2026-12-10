import { describe, expect, it } from "vitest";
import { addedEmail, demoRequestEmail, newWorkEmail, reviewBackEmail, summaryEmail, waitingEmail, when } from "./compose";

const agency = { name: "Alpha Police Department", slug: "alpha", state: "UT" };
const site = "https://leta.example";

describe("when", () => {
  it("gives the time in the agency's state", () => {
    expect(when("2026-12-12T00:00:00Z", "UT")).toBe("Friday, December 11 at 5:00 PM MST");
    expect(when("2026-12-12T00:00:00Z", "ny")).toBe("Friday, December 11 at 7:00 PM EST");
  });
  it("falls back to UTC, and says so", () => {
    expect(when("2026-12-12T00:00:00Z", null)).toBe("Saturday, December 12 at 12:00 AM UTC");
  });
});

describe("emails", () => {
  it("tells platform admins who asked for a demo, from where, and how to reach them", () => {
    const e = demoRequestEmail({
      to: "Pat Platform",
      request: { name: "Jo Chief", email: "jo@pd.gov", phone: null, agency: "Springfield PD", title: "Training Sergeant", state: "UT", officers: "26_to_100", message: "We train 6 recruits a year.", source: "share", source_title: "Report Writing Basics" },
      site,
    });
    expect(e.subject).toBe("Demo request: Springfield PD");
    expect(e.text).toContain("Jo Chief, Training Sergeant, asked for a demo for Springfield PD (UT). Reply to them at jo@pd.gov.");
    expect(e.text).toContain('They wrote: "We train 6 recruits a year."');
    expect(e.text).toContain("- Sworn officers: 26 to 100");
    expect(e.text).toContain("- From: Demo link: Report Writing Basics");
    expect(e.text).toContain("See every request: https://leta.example/platform/requests");
  });

  it("tells someone who already signs in which agency added them, by whom, and as what", () => {
    const e = addedEmail({ to: "Pat Platform", agency, role: "fto", invitedBy: "Alex Admin", site });
    expect(e.subject).toBe("You've been added to Alpha Police Department");
    expect(e.text).toContain("Alex Admin added you to Alpha Police Department on Elassan as an FTO.");
    expect(e.text).toContain("Open Alpha Police Department: https://leta.example/a/alpha");
    expect(addedEmail({ to: "Pat", agency, role: "trainee", invitedBy: null, site }).text).toContain("You've been added to Alpha Police Department on Elassan as a trainee.");
  });

  it("tells a trainee about new work, with its due time and where to find it", () => {
    const e = newWorkEmail({ to: "Pat Platform", agency, title: "Week 3", opensAt: null, dueAt: "2026-12-12T00:00:00Z", site });
    expect(e.subject).toBe("New work: Week 3");
    expect(e.text).toContain("Hi Pat,");
    expect(e.text).toContain(`You have new work in Alpha Police Department: "Week 3". It's due Friday, December 11 at 5:00 PM MST.`);
    expect(e.text).toContain("Open it in Elassan: https://leta.example/a/alpha/test");
    expect(e.text).toContain("Choose which emails you get: https://leta.example/account/notifications");
  });

  it("keeps what people typed from becoming HTML", () => {
    const e = newWorkEmail({ to: "Pat", agency, title: `<script>x</script> & "quotes"`, opensAt: null, dueAt: null, site });
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain("&lt;script&gt;x&lt;/script&gt; &amp; &quot;quotes&quot;");
  });

  it("says whether a test came back for changes or with results", () => {
    const back = reviewBackEmail({ to: "Pat", agency, scenario: "Quarry Lane", reviewer: "Alex Admin", decision: "returned", submissionId: "s1", site });
    expect(back.subject).toBe("Changes asked for: Quarry Lane");
    expect(back.text).toContain("Alex Admin sent \"Quarry Lane\" back for changes.");
    expect(back.text).toContain("https://leta.example/a/alpha/test/work/s1");
    const done = reviewBackEmail({ to: "Pat", agency, scenario: "Quarry Lane", reviewer: null, decision: "approved", submissionId: "s1", site });
    expect(done.subject).toBe("Your results: Quarry Lane");
    expect(done.text).toContain("Your reviewer reviewed");
  });

  it("lists what's waiting, longest first, and caps the list", () => {
    const items = Array.from({ length: 12 }, (_, i) => ({ trainee: `T${i}`, scenario: "S", days: i }));
    const e = waitingEmail({ to: "Fran FTO", agency, items, site });
    expect(e.subject).toBe("12 tests to review");
    expect(e.text).toContain("- T0: S (handed in today)");
    expect(e.text).toContain("- T1: S (waiting 1 day)");
    expect(e.text).toContain("- and 2 more");
    expect(e.text).not.toContain("T11");
    expect(waitingEmail({ to: "Fran", agency, items: items.slice(0, 1), site }).subject).toBe("1 test to review");
  });

  it("sums up an admin's week", () => {
    const e = summaryEmail({ to: "Alex", agency, handedIn: 1, reviewed: 0, waiting: 0, unpaired: 2, aiSpent: "$5.89", aiBudget: "$50.00", site });
    expect(e.text).toContain("- 1 test handed in, and 0 reviews finished.");
    expect(e.text).toContain("- Nothing is waiting for review now.");
    expect(e.text).toContain("- 2 trainees have no FTO, so their tests come to admins.");
    expect(e.text).toContain("- AI this month: $5.89 of $50.00.");
  });
});
