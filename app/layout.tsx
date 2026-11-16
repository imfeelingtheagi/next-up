import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Next Up · Your TV release tracker",
  description: "Your shows. Their next chapter. A private calendar of US TV releases.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
