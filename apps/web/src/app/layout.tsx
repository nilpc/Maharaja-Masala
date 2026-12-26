import type { Metadata } from "next";
import localFont from "next/font/local";
import { SEED_PRODUCTS } from "@maharaja/shared";
import { StoreProvider } from "@/context/StoreContext";
import { Header } from "@/components/layout/Header";
import { Footer } from "@/components/layout/Footer";
import { GlobalDialogs } from "@/components/layout/GlobalDialogs";
import "./globals.css";

const dmSans = localFont({
  src: [
    { path: "../../public/fonts/dm-sans-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "../../public/fonts/dm-sans-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "../../public/fonts/dm-sans-latin-600-normal.woff2", weight: "600", style: "normal" },
    { path: "../../public/fonts/dm-sans-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-dm",
  display: "swap",
});

const cormorant = localFont({
  src: [
    {
      path: "../../public/fonts/cormorant-garamond-latin-600-normal.woff2",
      weight: "600",
      style: "normal",
    },
    {
      path: "../../public/fonts/cormorant-garamond-latin-600-italic.woff2",
      weight: "600",
      style: "italic",
    },
  ],
  variable: "--font-cg",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL("https://maharaja-masala-web.nilpc06.workers.dev"),
  title: {
    default: "Spices from Silchar, Assam | Maharaja Masala",
    template: "%s | Maharaja Masala",
  },
  description:
    "Explore Maharaja Masala ground spices, whole seeds, dry chillies and Maharaja Besan from Star Food Udyog in Silchar, Assam.",
  openGraph: {
    type: "website",
    siteName: "Maharaja Masala",
    title: "Spices from Silchar, Assam | Maharaja Masala",
    description:
      "Ground spices, whole seeds, dry chillies and Maharaja Besan packed in Silchar, Assam for home and wholesale quotes.",
    images: [
      {
        url: "/images/motion-poster.webp?v=2",
        width: 1280,
        height: 720,
        alt: "Maharaja Masala spice packs from Silchar, Assam",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Spices from Silchar, Assam | Maharaja Masala",
    description:
      "Ground spices, whole seeds, dry chillies and Maharaja Besan packed in Silchar, Assam.",
    images: ["/images/motion-poster.webp?v=2"],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const initialProducts = SEED_PRODUCTS;

  return (
    <html lang="en" className={`${dmSans.variable} ${cormorant.variable}`}>
      <body>
        <StoreProvider initialProducts={initialProducts}>
          <a href="#main" className="skip">
            Skip to main content
          </a>
          <div className="notice">
            Pure Assam spices &amp; Maharaja Besan
            <span>✦</span>
            Packs from ₹10 to 10 kg · Cash on delivery quote workflow
          </div>
          <Header />
          <main id="main" tabIndex={-1}>
            {children}
          </main>
          <Footer />
          <GlobalDialogs />
        </StoreProvider>
      </body>
    </html>
  );
}
