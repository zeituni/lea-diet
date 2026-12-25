import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "תזונה ביחד | לאה גולדברג",
  description: "מענה להורים על תזונה וכיבוד בבית הספר, מתוך המסמכים של בית הספר.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="he" dir="rtl">
      <body>{children}</body>
    </html>
  );
}
