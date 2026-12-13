import React, { useState } from 'react';
import LibraryBooksManager from '@/components/library/LibraryBooksManager';
import IssuedBooksManager from '@/components/library/IssuedBooksManager';
import PageHeader from '@/components/shared/PageHeader';
import { AppSegmentedTabs } from '@/components/mobile';

const TABS = [
  { value: 'books', label: 'Books' },
  { value: 'issued', label: 'Issued Books' },
];

export default function AdminLibrary() {
  const [tab, setTab] = useState('books');
  return (
    <div className="space-y-4">
      <PageHeader title="Library Management" subtitle="Manage books and track issued copies" />
      <AppSegmentedTabs value={tab} onChange={setTab} items={TABS} />
      {tab === 'books' && <LibraryBooksManager />}
      {tab === 'issued' && <IssuedBooksManager />}
    </div>
  );
}