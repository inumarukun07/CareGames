import type { Metadata, Viewport } from 'next';
import '@fontsource/cormorant-garamond/latin-600.css';
import '@fontsource/cormorant-garamond/latin-500.css';
import '@fontsource-variable/manrope';
import './style.css';

export const metadata: Metadata = {
  title: 'CARE AUCTION',
  description: 'Live auction presentation and event controls.',
  openGraph: { title: 'CARE AUCTION', description: 'Every Bid Counts' },
};
export const viewport: Viewport = { themeColor: '#080808' };

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><a className="skip-link" href="#main">Skip to content</a>{children}</body></html>;
}
