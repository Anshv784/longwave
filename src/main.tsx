import "@fontsource-variable/jost";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { Buffer } from "buffer";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { restore } from "./kit/wallet";
import { usePath } from "./kit/router";
import "./base.css";

globalThis.Buffer ??= Buffer;
restore();

const Landing = lazy(() => import("./landing/Landing"));
const App = lazy(() => import("./app/App"));
const DocsPage = lazy(() => import("./app/DocsPage"));

function Root() {
  const path = usePath();
  const area = path.startsWith("/docs") ? "docs" : path.startsWith("/app") ? "app" : "land";
  useEffect(() => {
    document.documentElement.dataset.area = area;
    document.title = area === "app" ? "Receiver · Longwave" : area === "docs" ? "Docs · Longwave" : "Longwave: live prices for the coins rollups can't see";
  }, [area]);
  return <Suspense fallback={<div className="boot" aria-label="Loading" />}>{area === "land" ? <Landing /> : area === "app" ? <App path={path} /> : <DocsPage path={path} />}</Suspense>;
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
