import "@fontsource/atkinson-hyperlegible/400.css";
import "@fontsource/atkinson-hyperlegible/700.css";
import "@fontsource/stix-two-text/400.css";
import "@fontsource/stix-two-text/600.css";
import "@fontsource/juliamono/400.css";
import "./globals.css";
import type { Metadata } from "next";
import Link from "next/link";
import { currentUser } from "@/lib/session";

export const metadata: Metadata = {
  title: { default: "Proof workbench", template: "%s · Proof workbench" },
  description: "Human review of AI-generated proofs, step by step, with every sign-off on a public record.",
  icons: { icon: "/viewer/favicon.svg" },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body>
        <a className="skip" href="#main">
          Skip to the content
        </a>
        <header className="site">
          <Link href="/" className="brand">
            Proof workbench
          </Link>
          <nav aria-label="Site">
            <Link href="/viewer/index.html">Viewer</Link>
            <a href="https://github.com/TheMaster58/proof-workbench">Code</a>
            {user ? (
              <>
                <Link href="/me">{user.name}</Link>
                <form action="/api/auth/signout" method="post">
                  <button className="link">Sign out</button>
                </form>
              </>
            ) : (
              <Link href="/signin">Sign in</Link>
            )}
          </nav>
        </header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
