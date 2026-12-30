// Prints the published guides as JSON. next-sitemap.config.js runs this so the sitemap and the site share one gate.
import { manifest } from "../../lib/content/load.ts";
process.stdout.write(JSON.stringify(manifest()));
