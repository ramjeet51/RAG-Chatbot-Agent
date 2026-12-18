import "./globals.css";
import { Instrument_Sans, Newsreader, Noto_Sans_Devanagari, Noto_Sans_Gurmukhi } from "next/font/google";

const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const serif = Newsreader({ subsets: ["latin"], variable: "--font-serif", display: "swap" });
const deva = Noto_Sans_Devanagari({ subsets: ["devanagari", "latin"], variable: "--font-deva", display: "swap" });
const guru = Noto_Sans_Gurmukhi({ subsets: ["gurmukhi", "latin"], variable: "--font-guru", display: "swap" });

export const metadata = { title: "BookMind AI", description: "Ask your books anything, in any language." };
export const viewport = { themeColor: "#080a14" };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${deva.variable} ${guru.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
