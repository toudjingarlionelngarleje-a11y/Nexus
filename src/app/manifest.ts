import type { MetadataRoute } from 'next';
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'VendiAI — Studio marketing',
    short_name: 'VendiAI',
    lang: 'fr',
    dir: 'auto',
    description: 'Your Business. Your Voice. Your Growth.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#F4F6FA',
    theme_color: '#142B4A',
    categories: ['business', 'productivity'],
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [
      { name: 'Créer une publicité', short_name: 'Studio', url: '/creer' },
      { name: 'Mes produits', short_name: 'Catalogue', url: '/produits' },
    ],
  };
}
