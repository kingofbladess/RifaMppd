import type { Metadata, Viewport } from "next";
import "./globals.css";
import PwaInstall from "@/components/PwaInstall";
import TapFeedback from "@/components/TapFeedback";

export const metadata: Metadata = {
  title: "Rifa",
  description: "Registro de participantes y ruleta de la rifa",
  applicationName: "Rifa",
  appleWebApp: { capable: true, title: "Rifa", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#1d4ed8",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        {children}
        <TapFeedback />
        <PwaInstall />
      </body>
    </html>
  );
}
