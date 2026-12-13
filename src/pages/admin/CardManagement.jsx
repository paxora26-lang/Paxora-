import React, { useState } from 'react';
import IdCardManager from '@/components/cards/IdCardManager';
import CertificateManager from '@/components/cards/CertificateManager';
import { CreditCard, Award } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';

const TABS = [
  { key: 'idcards', label: 'ID Cards', icon: CreditCard },
  { key: 'certificates', label: 'Certificates', icon: Award },
];

export default function CardManagement() {
  const [tab, setTab] = useState('idcards');
  return (
    <div className="space-y-4">
      <PageHeader title="Card Management" subtitle="Generate, print, and manage ID cards and certificates" />
      <div className="flex gap-1 bg-muted rounded-xl p-1 w-fit">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-2 py-2 px-4 rounded-lg text-sm font-medium transition-all ${
              tab === t.key ? 'bg-card shadow text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <t.icon className="w-4 h-4" />{t.label}
          </button>
        ))}
      </div>
      {tab === 'idcards' && <IdCardManager />}
      {tab === 'certificates' && <CertificateManager />}
    </div>
  );
}