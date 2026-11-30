import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SiteHeader } from "@/components/SiteHeader";
import { SwRegister } from "@/components/SwRegister";

export const metadata: Metadata = {
  title: "Ofie: a home made for its climate",
  description: "Free, open-source house designer. Pick a place, get a small house designed for its climate, with a reason for every choice and an honest comfort estimate.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f2ea" },
    { media: "(prefers-color-scheme: dark)", color: "#141310" },
  ],
};

// Set the theme before first paint so there is no flash.
const themeScript = `try{var t=localStorage.getItem("ofie-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <SiteHeader />
        <main id="main">{children}</main>
        <footer className="site-foot">
          <p>
            Weather data by{" "}
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">
              Open-Meteo.com
            </a>{" "}
            (ERA5 reanalysis from the Copernicus Climate Change Service), licensed{" "}
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">
              CC BY 4.0
            </a>
            . Search by Open-Meteo geocoding. Map tiles © OpenStreetMap contributors.
          </p>
          <p>
            Ofie is free and open source (MIT). Comfort and energy figures are estimates. It does not check structure or building rules.
          </p>
        </footer>
        <SwRegister />
      </body>
    </html>
  );
}
