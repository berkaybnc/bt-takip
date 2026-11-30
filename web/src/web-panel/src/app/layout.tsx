import React from "react";
import "./globals.css";

export const metadata = {
  title: "BT Takip — Medicom Bilişim",
  description: "Kurumsal BT Envanteri, Uzaktan Cihaz İzleme ve Yönetim Platformu",
  icons: {
    icon: "/favicon.png",
    shortcut: "/favicon.png",
    apple: "/apple-touch-icon.png"
  }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
