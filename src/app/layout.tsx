import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = {
  title: "Slate — Your money, in focus",
  description:
    "A personal finance workspace for income, expenses, accounts, payments, and everything in between.",
  icons: { icon: "/favicon.svg" },
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
