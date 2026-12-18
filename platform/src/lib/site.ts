import { headers } from "next/headers";

/** This site's address, for instructions shown on pages. */
export async function siteUrl(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** The workflow to add. For a proof built by another repository, `project` names the proof's repository. */
export function workflowYaml(site: string, orcid: string, project?: string, mapping = "mapping.yaml"): string {
  return `name: proof-workbench
on:
  push:
    branches: [main]
permissions:
  contents: read
  id-token: write # lets the job prove which repository and commit it is
jobs:
  bundle:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: TheMaster58/proof-workbench/action@main
        with:
          mapping: ${mapping}
          upload-to: ${site}
          orcid: ${orcid}${project ? `
          project: ${project}` : ""}
`;
}

export const short = (commit: string) => commit.slice(0, 7);

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
}
