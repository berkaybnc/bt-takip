import React from "react";
import "./globals.css";

export const metadata = {
  title: "Kontrol Paneli — IT Platform",
  description: "Kurumsal BT Envanteri, Uzaktan Cihaz İzleme ve Yönetim Platformu"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
