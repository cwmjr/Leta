import { initBotId } from "botid/client/core";

// Vercel BotID tells people from bots on the public demo pages, where AI feedback costs money and nobody
// is signed in. It isn't loaded anywhere else, and only works on Vercel.
if (process.env.NODE_ENV === "production" && window.location.pathname.startsWith("/share/")) {
  initBotId({ protect: [{ path: "/share/*", method: "POST", advancedOptions: { checkLevel: "basic" } }] });
}
