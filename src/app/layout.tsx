import type { Metadata, Viewport } from 'next';
import { ThemeSync } from '@/components/theme';
import './globals.css';

export const metadata: Metadata = {
  title: 'Reno — renovation planner',
  description: 'Floorplans, flooring layouts, trim, materials, shopping lists and woodworking plans.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
};

// Sets dark mode before the first paint so pages don't flash. Keep in step with components/theme.tsx.
const themeScript = `(function(){try{var t=localStorage.getItem("reno:theme");if(t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}})()`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="font-sans">
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
