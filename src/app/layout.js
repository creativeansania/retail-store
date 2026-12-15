import '@/styles/pos.css';
import { SessionProvider } from '@/components/SessionProvider';

export const metadata = {
  title: 'KSS Retail Store — Fabric POS & Inventory',
  description: 'Sistem POS & Manajemen Stok Kain Roll/Lot, Eceran, BS Kiloan & Kas Kecil KSS Retail Store'
};

export default function RootLayout({ children }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <body suppressHydrationWarning>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
