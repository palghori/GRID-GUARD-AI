import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { Fraunces, Inter } from 'next/font/google'
import AppShell from './components/AppShell'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-fraunces',
})

export const metadata: Metadata = {
  title: 'GridGuard AI | Predictive Grid & Transformer Intelligence for India',
  description:
    'Prevent distribution transformer burnouts, triangulate AT&C losses, and automate regulatory RCA for Indian DISCOMs, industrial parks, and microgrids.',
}

export const viewport: Viewport = {
  colorScheme: 'dark light',
  themeColor: '#30231E',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`antialiased ${inter.variable} ${fraunces.variable}`}>
        <AppShell>
          {children}
        </AppShell>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
