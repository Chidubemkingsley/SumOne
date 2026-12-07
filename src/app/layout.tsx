import type { Metadata, Viewport } from "next";
import "@solana/wallet-adapter-react-ui/styles.css";
import "./globals.css";
import { SolanaProvider } from "@/components/solana-provider";
import { getPublicRuntimeConfig } from "@/lib/config";

export const metadata: Metadata = {
  title: "SumOne — Probability Integrity for Prediction Markets",
  description:
    "SumOne monitors multi-outcome PREDICT pm-AMM groups on Solana devnet, detects probability drift, quotes corrective swaps, and verifies the result on-chain.",
  applicationName: "SumOne",
  keywords: [
    "Solana",
    "PREDICT",
    "pm-AMM",
    "prediction markets",
    "probability coherence",
    "devnet",
  ],
  openGraph: {
    title: "SumOne — Probability Integrity for Prediction Markets",
    description:
      "Detect, quote, execute and verify probability drift across multi-outcome prediction markets on Solana devnet.",
    type: "website",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#06090b",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const publicConfig = getPublicRuntimeConfig();
  return (
    <html lang="en">
      <head>
        <link
          rel="preload"
          href="/fonts/InterVariable.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
      </head>
      <body>
        <SolanaProvider endpoint={publicConfig.rpcUrl}>
          {children}
        </SolanaProvider>
      </body>
    </html>
  );
}
