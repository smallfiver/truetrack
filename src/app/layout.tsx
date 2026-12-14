import type { Metadata, Viewport } from 'next';
import { Figtree, Montserrat } from 'next/font/google';
import './globals.css';
import { ToastProvider } from '@/components/ui/Toast';
import { ThemeScript } from '@/components/ui/ThemeScript';
import { ServiceWorkerRegistration } from '@/components/pwa/ServiceWorkerRegistration';
import { AtualizarApp } from '@/components/pwa/AtualizarApp';

// Figtree: a gratuita mais perto da UberMove que a UTMify usa (UberMove é paga).
const inter = Figtree({
  subsets: ['latin'],
  variable: '--font-app',
  display: 'swap',
});
// Montserrat: a fonte do menu lateral da UTMify. Só a sidebar usa (var --font-menu); o resto segue Figtree.
const montserrat = Montserrat({
  subsets: ['latin'],
  variable: '--font-menu',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'TrueTrack – Google Ads AI Analytics',
  description: 'Analytics avançado e otimização de campanhas Google Ads com inteligência artificial.',
  // Ícones: arquivos em src/app (favicon.ico, icon.svg, apple-icon.png) — o Next gera as tags.
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'TrueTrack',
  },
  openGraph: {
    title: 'TrueTrack – Google Ads AI Analytics',
    description: 'Analytics avançado e otimização de campanhas Google Ads com inteligência artificial.',
    type: 'website',
  },
};

export const viewport: Viewport = {
  themeColor: '#161D31',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" className={`${inter.variable} ${montserrat.variable} h-full antialiased`} suppressHydrationWarning>
      <head>
        <ThemeScript />
      </head>
      <body className="min-h-full flex flex-col">
        <ToastProvider>
          <ServiceWorkerRegistration />
          <AtualizarApp />
          {children}
        </ToastProvider>
      </body>
    </html>
  );
}
