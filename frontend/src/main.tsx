import { createRoot } from "react-dom/client";
import { Results, resultsRoute } from "./results/Results";
import { Workspace } from "./Workspace";
import { Cloud } from "./Cloud";
import "./style.css";

const root = createRoot(document.getElementById("root")!);

function embeddedRun(): string | null {
  const element = document.getElementById("embedded-run");
  return element instanceof HTMLScriptElement &&
    element.type === "application/json"
    ? (element.textContent ?? "")
    : null;
}

function cloudConfigured(): boolean {
  if (import.meta.env.VITE_DEMO === "true") return false;
  const {
    VITE_API_URL: base,
    VITE_USER_POOL_ID: pool,
    VITE_CLIENT_ID: client,
    VITE_AUTH_URL: domain,
  } = import.meta.env;
  return Boolean(base && pool && domain && client);
}

function start() {
  const embedded = embeddedRun();
  // Saved results routes stay exactly as before.
  if (embedded === null) {
    const route = resultsRoute(location.hash);
    if (route) {
      root.render(<Results key={location.hash} route={route} />);
      return;
    }
  }
  if (embedded !== null || !cloudConfigured()) {
    // Private embedded reports and local demo/default sessions use the
    // IDE-style conversation workspace. Everything stays in this browser.
    root.render(<Workspace key={location.pathname} embeddedText={embedded} />);
    return;
  }
  root.render(<Cloud />);
}

addEventListener("hashchange", () => {
  if (embeddedRun() === null) void start();
});
void start();
