import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { Inter, Playfair_Display } from 'next/font/google'
import AppShell from './components/AppShell'

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' })
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-playfair' })

export const metadata: Metadata = {
  title: 'GridGuard AI | Predictive Grid & Transformer Intelligence for India',
  description:
    'Prevent distribution transformer burnouts, triangulate AT&C losses, and automate regulatory RCA for Indian DISCOMs, industrial parks, and microgrids.',
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#f4efe9',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body className={`antialiased ${inter.variable} ${playfair.variable}`}>
        <AppShell>
          {children}
        </AppShell>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
