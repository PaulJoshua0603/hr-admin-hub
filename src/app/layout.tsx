import type { Metadata } from "next";
import { Open_Sans, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import AppShell from "@/components/AppShell";
import { AuthProvider } from "@/lib/authContext";
import { NotificationProvider } from "@/lib/notificationContext";
import { ThemeProvider } from "@/lib/themeContext";

// Premium heading font for the highlighted section titles.
// Open Sans for everything else in the app.
const openSans = Open_Sans({ subsets: ["latin"], variable: "--font-open-sans" });
const premium = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-premium" });

export const metadata: Metadata = {
  title: "HR Admin Hub",
  description: "Task, requirements, and reminder tracker for HR/Admin work",
  icons: {
    icon: [
      { url: "/logo-32.png", sizes: "32x32", type: "image/png" },
      { url: "/logo-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: "/logo-180.png",
  },
};

const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem('hr-admin-theme');
    var dark = stored ? stored === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (dark) document.documentElement.classList.add('dark');
  } catch (e) {}
})();
`;

// Defensive cleanup: unregister any stray service worker and clear old
// Cache Storage entries from earlier testing, so localhost:3000 never
// serves a stale cached build and a normal refresh always shows the
// latest code.
const SW_CLEANUP_SCRIPT = `
(function () {
  try {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistrations().then(function (regs) {
        regs.forEach(function (r) { r.unregister(); });
      });
    }
    if (window.caches && caches.keys) {
      caches.keys().then(function (keys) {
        keys.forEach(function (k) { caches.delete(k); });
      });
    }
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`h-full antialiased ${openSans.variable} ${premium.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: SW_CLEANUP_SCRIPT }} />
      </head>
      <body className="min-h-full">
        <ThemeProvider>
          <AuthProvider>
            <NotificationProvider>
              <AppShell>{children}</AppShell>
            </NotificationProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
