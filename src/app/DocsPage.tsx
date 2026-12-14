import { Docs, type Page } from "../kit/Docs";
import { WalletDialog } from "../kit/WalletDialog";
import { Bar, Foot } from "./App";
import "./app.css";
import "./docs.css";
import start from "../../docs/start.md?raw";
import use from "../../docs/use-a-feed.md?raw";
import open from "../../docs/open-a-feed.md?raw";
import how from "../../docs/how-it-works.md?raw";
import numbers from "../../docs/numbers.md?raw";
import program from "../../docs/program.md?raw";
import coingecko from "../../docs/coingecko.md?raw";
import magicblock from "../../docs/magicblock.md?raw";
import trust from "../../docs/trust.md?raw";
import run from "../../docs/run.md?raw";

const PAGES: Page[] = [
  { slug: "start", title: "Start here", group: "Use it", source: start },
  { slug: "use-a-feed", title: "Use a feed", group: "Use it", source: use },
  { slug: "open-a-feed", title: "Open a feed", group: "Use it", source: open },
  { slug: "how-it-works", title: "How it works", group: "Understand it", source: how },
  { slug: "numbers", title: "The numbers in a feed", group: "Understand it", source: numbers },
  { slug: "coingecko", title: "How CoinGecko is used", group: "Understand it", source: coingecko },
  { slug: "magicblock", title: "How MagicBlock is used", group: "Understand it", source: magicblock },
  { slug: "trust", title: "Trust and limits", group: "Understand it", source: trust },
  { slug: "program", title: "Program reference", group: "Build on it", source: program },
  { slug: "run", title: "Run your own", group: "Build on it", source: run },
];
export default function DocsPage({ path }: { path: string }) {
  return (
    <div className="app">
      <Bar path={path} />
      <Docs pages={PAGES} slug={path.replace(/^\/docs\/?/, "") || "start"} />
      <Foot />
      <WalletDialog note="Longwave runs on devnet." />
    </div>
  );
}
