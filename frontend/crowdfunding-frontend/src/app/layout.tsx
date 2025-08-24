import type { Metadata } from "next";
import Providers from "@/components/Providers";

export const metadata: Metadata = {
  title: "Crowdfunding Demo",
  description: "Simple 1-page UI for Anchor crowdfunding program on Devnet",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, Arial" }}>
        <Providers>
          <div style={{ maxWidth: 720, margin: "24px auto", padding: "12px" }}>
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}
