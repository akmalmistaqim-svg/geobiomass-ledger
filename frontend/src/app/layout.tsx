import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GeoBiomass & Carbon Ledger | Analitik Limbah Biomassa Sentinel-2",
  description:
    "Platform web analitik geospasial berbasis Sentinel-2 untuk memetakan potensi limbah biomassa pertanian dan menghitung pengurangan emisi karbon (tCO2e).",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="font-sans antialiased bg-slate-50 text-slate-900">{children}</body>
    </html>
  );
}
