import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const instrumentSerif = Instrument_Serif({
  variable: "--font-instrument-serif",
  weight: "400",
  style: ["normal", "italic"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Molecule — 把一个想法变成能用的应用",
    template: "%s · Molecule",
  },
  description:
    "描述你的想法，Molecule 的智能体会规划并构建一个可以直接使用的网页应用。免注册，支持继续迭代、实时预览、导出与分享。",
  applicationName: "Molecule",
  openGraph: {
    type: "website",
    title: "Molecule — 把一个想法变成能用的应用",
    description:
      "从一个想法出发，智能体帮你规划、构建并交付一个可以直接使用的应用。",
    siteName: "Molecule",
  },
  twitter: {
    card: "summary_large_image",
    title: "Molecule — 把一个想法变成能用的应用",
    description:
      "从一个想法出发，智能体帮你规划、构建并交付一个可以直接使用的应用。",
  },
};

export const viewport: Viewport = {
  themeColor: "#f4efe2",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="zh-CN"
      className={`${geistSans.variable} ${geistMono.variable} ${instrumentSerif.variable}`}
    >
      <body className="min-h-dvh bg-paper font-sans text-ink">{children}</body>
    </html>
  );
}
