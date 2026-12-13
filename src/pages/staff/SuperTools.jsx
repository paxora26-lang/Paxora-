import React, { useState } from 'react';
import ENoteManager from '@/components/supertools/ENoteManager';
import ESchemeManager from '@/components/supertools/ESchemeManager';
import QBoxManager from '@/components/supertools/QBoxManager';
import { BookOpen, FileStack, Archive } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';

const TABS = [
  { key: 'enotes', label: 'E-Notes', icon: BookOpen },
  { key: 'schemes', label: 'E-Schemes', icon: FileStack },
  { key: 'qbox', label: 'Q-Box', icon: Archive },
];

export default function SuperTools() {
  const [tab, setTab] = useState('enotes');
  return (
    <div className="space-y-4">
      <PageHeader title="Super Tools" subtitle="Manage academic resources for students" />
      <div className="flex gap-1 bg-muted rounded-xl p-1">
        {TABS.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-sm font-medium transition-all ${
              tab === t.key ? 'bg-card shadow text-foreground' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <t.icon className="w-4 h-4" />{t.label}
          </button>
        ))}
      </div>
      {tab === 'enotes' && <ENoteManager />}
      {tab === 'schemes' && <ESchemeManager />}
      {tab === 'qbox' && <QBoxManager />}
    </div>
  );
}