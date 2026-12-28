// app/layout.tsx  –  Minimal root layout for next-intl
import "./pretendard.css";
import "./globals.css";

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
