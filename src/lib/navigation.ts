import { BrainCircuit, CreditCard, History, LayoutGrid, Package, Settings, Sparkles } from 'lucide-react';
export const navigation = [
  {
    label: 'nav.work',
    links: [
      { label: 'nav.dashboard', href: '/', icon: LayoutGrid },
      { label: 'nav.create', href: '/creer', icon: Sparkles },
      { label: 'nav.assistant', href: '/assistant', icon: BrainCircuit },
      { label: 'nav.products', href: '/produits', icon: Package },
      { label: 'nav.history', href: '/historique', icon: History },
    ],
  },
  {
    label: 'nav.manage',
    links: [
      { label: 'nav.plans', href: '/abonnement', icon: CreditCard },
      { label: 'nav.settings', href: '/parametres', icon: Settings },
    ],
  },
] as const;
