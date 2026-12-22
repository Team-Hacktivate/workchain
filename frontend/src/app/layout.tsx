import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  weight: ["400", "500", "600", "700", "800"],
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600", "700"],
});

export const metadata: Metadata = {
  title: "WorkChain | Global Talent, Creator & Onchain Financial OS",
  description:
    "Seedless onboarding, AI skill vetting + ZK credentials, milestone escrow + creator tips, invoice & royalty RWAs, and guardrail-enforced AI Ops Agent on Base Sepolia.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <body className="min-h-screen bg-[#eef2f7] text-[#0f172a] font-sans" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
