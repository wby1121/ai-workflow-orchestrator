import type { Metadata } from "next";
import "@/styles/globals.css";
import Sidebar from "@/components/layout/sidebar";
import Providers from "@/components/providers";

export const metadata: Metadata = {
  title: "CineFlow",
  description: "AI-Powered Video Generation Workflow Platform",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <body className="h-full bg-neutral-950 text-neutral-100 antialiased">
        <Providers>
          <div className="flex h-full">
            <Sidebar />
            <main className="flex flex-1 flex-col overflow-hidden">
              {children}
            </main>
          </div>
        </Providers>
      </body>
    </html>
  );
}
