import '@/styles/pos.css';

export const metadata = {
  title: 'KSS Retail Store — Fabric POS & Inventory',
  description: 'Sistem POS & Manajemen Stok Kain Roll/Lot, Eceran, BS Kiloan & Kas Kecil KSS Retail Store'
};

export default function RootLayout({ children }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
