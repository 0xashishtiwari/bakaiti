import { Suspense } from "react";
import type { Metadata } from "next";
import Script from "next/script";
import { Geist, Geist_Mono, Noto_Sans_Devanagari } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/hooks/use-auth";
import { AppShell } from "@/components/app-shell";
import { MotionRoot } from "@/components/motion-root";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
  display: "swap",
  // Mono is only used for occasional numeric/code flourishes — don't block
  // first paint preloading it on every route.
  preload: false,
});

// Devanagari subset so Hindi meme text renders with a real font (also inside
// the Fabric canvas) instead of an unpredictable system fallback. Full
// 400–700 range so semibold Hindi UI text isn't synthesized, and not
// preloaded — most routes never render Devanagari glyphs.
const notoDevanagari = Noto_Sans_Devanagari({
  variable: "--font-devanagari",
  subsets: ["devanagari"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  title: "BAKAITI — Internet pe bakaiti, yahan hoti hai",
  description:
    "Create memes. Share laughs. Join the chaos. A desi community for memes, trending posts and templates.",
  openGraph: {
    title: "BAKAITI",
    description: "Internet pe bakaiti, yahan hoti hai. Create memes. Share laughs. Join the chaos.",
    siteName: "BAKAITI",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "BAKAITI",
    description: "Internet pe bakaiti, yahan hoti hai. Create memes. Share laughs. Join the chaos.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${notoDevanagari.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-background font-sans text-foreground">
        {/* Sets the theme class before first paint (stored preference, else
            OS preference) so there is no light-flash for dark users. Must
            stay in the root layout for beforeInteractive to work. */}
        <Script
          id="bakaiti-theme-init"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=window.localStorage.getItem('bakaiti-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';}catch(e){}})();`,
          }}
        />
        <ThemeProvider>
        <AuthProvider>
          <MotionRoot>
            <TooltipProvider delay={400}>
            <Suspense
              fallback={
                <header className="sticky top-0 z-40 border-b border-border bg-background/90">
                  <div className="mx-auto flex h-14 max-w-6xl items-center px-4 text-title font-bold tracking-[-0.03em] sm:px-6">
                    bakaiti
                  </div>
                </header>
              }
            >
              <AppShell>{children}</AppShell>
            </Suspense>
            </TooltipProvider>
          </MotionRoot>
        </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
