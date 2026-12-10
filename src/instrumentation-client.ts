import { initBotId } from "botid/client/core";

// Vercel BotID tells people from bots on the public pages that take input: the demo links, where AI feedback costs
// money and nobody is signed in, and the form for requesting a demo. It isn't loaded anywhere else, and only works on
// Vercel. Links to /request-demo are full page loads, so this runs there whichever page they came from.
const PUBLIC = ["/share/", "/request-demo"];

if (process.env.NODE_ENV === "production" && PUBLIC.some((p) => window.location.pathname.startsWith(p))) {
  initBotId({
    protect: [
      { path: "/share/*", method: "POST", advancedOptions: { checkLevel: "basic" } },
      { path: "/request-demo", method: "POST", advancedOptions: { checkLevel: "basic" } },
    ],
  });
}
