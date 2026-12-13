import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { BookOpen, FileStack, Archive, ExternalLink, Download } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { stripHtmlToText, sanitizeUrl } from '@/lib/htmlUtils';
import { AppSearchFilterBar, AppSegmentedTabs } from '@/components/mobile';

const TABS = [
  { key: 'enotes', label: 'E-Notes', icon: BookOpen },
  { key: 'schemes', label: 'E-Schemes', icon: FileStack },
  { key: 'qbox', label: 'Q-Box', icon: Archive },
];

function ResourceCard({ item }) {
  const TYPE_COLORS = {
    'Past Questions': 'text-blue-600 dark:text-blue-400',
    'Quiz': 'text-violet-600 dark:text-violet-400',
    'Practice Test': 'text-emerald-600 dark:text-emerald-400',
    'Exam Questions': 'text-red-600 dark:text-red-400',
  };
  const fileUrl = item.file_url;
  const isValidUrl = fileUrl && /^https?:\/\//.test(fileUrl);
  const fileExt = fileUrl ? fileUrl.split('.').pop()?.split('?')[0].toLowerCase() : '';
  const isImage = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg'].includes(fileExt);
  const isPdf = fileExt === 'pdf';
  const safeFileUrl = sanitizeUrl(fileUrl);
  const metaLine = [item.subject, item.section || 'All', item.term, item.session].filter(Boolean).join(' · ');

  return (
    <div className="bg-card border border-border rounded-2xl p-4 space-y-2.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-semibold text-foreground text-sm leading-snug">{item.title}</p>
          {metaLine && <p className="text-xs text-muted-foreground mt-0.5 truncate">{metaLine}</p>}
        </div>
        {item.type && (
          <span className={`text-xs font-semibold shrink-0 ${TYPE_COLORS[item.type] || 'text-muted-foreground'}`}>
            {item.type}
          </span>
        )}
      </div>
      {item.content && <p className="text-xs text-muted-foreground line-clamp-2">{stripHtmlToText(item.content)}</p>}
      {item.description && <p className="text-xs text-muted-foreground line-clamp-1">{item.description}</p>}
      {isImage && safeFileUrl && (
        <img src={safeFileUrl} alt={item.title} className="w-full max-h-40 object-cover rounded-xl" />
      )}
      {isValidUrl && (
        <div className="flex items-center gap-4 pt-1">
          <a href={fileUrl} target="_blank" rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline font-semibold">
            <ExternalLink className="w-3.5 h-3.5" />{isPdf ? 'View PDF' : 'Open File'}
          </a>
          <a href={fileUrl} download
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground font-medium">
            <Download className="w-3.5 h-3.5" />Download
          </a>
        </div>
      )}
      {fileUrl && !isValidUrl && (
        <p className="text-xs text-amber-600 mt-1">File URL is not accessible</p>
      )}
      {item.created_by_name && <p className="text-[11px] text-muted-foreground">By {item.created_by_name}</p>}
    </div>
  );
}

export default function StudentResources() {
  const { currentUser } = useSchoolAuth();
  const [tab, setTab] = useState('enotes');
  const [search, setSearch] = useState('');

  const { data: myProfile = null } = useQuery({
    queryKey: ['my-student-profile', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser.id }),
    enabled: !!currentUser?.id,
    staleTime: 300000,
    select: (list) => (list && list.length ? list[0] : null),
  });
  const { data: notes = [] } = useQuery({ queryKey: ['enotes'], queryFn: () => base44.entities.ENote.filter({ is_published: true }), staleTime: 60000 });
  const { data: schemes = [] } = useQuery({ queryKey: ['eschemes'], queryFn: () => base44.entities.EScheme.filter({ is_published: true }), staleTime: 60000 });
  const { data: qbox = [] } = useQuery({ queryKey: ['qbox'], queryFn: () => base44.entities.QBox.filter({ is_published: true }), staleTime: 60000 });

  const filter = (items) => items.filter(i => {
    const matchSection = !myProfile || !i.section || i.section === 'All' || i.section === myProfile.section;
    const matchSearch = !search || i.title?.toLowerCase().includes(search.toLowerCase()) || i.subject?.toLowerCase().includes(search.toLowerCase());
    return matchSection && matchSearch;
  });

  const dataMap = { enotes: filter(notes), schemes: filter(schemes), qbox: filter(qbox) };

  return (
    <div className="space-y-4">
      <PageHeader title="Academic Resources" subtitle="Notes, schemes, and question banks from your teachers" />

      <AppSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search resources or subjects..."
      />

      <AppSegmentedTabs
        value={tab}
        onChange={setTab}
        items={TABS.map(t => ({ value: t.key, label: t.label, count: dataMap[t.key].length }))}
      />

      {dataMap[tab].length === 0 ? (
        <div className="text-center py-12 text-muted-foreground bg-card rounded-2xl border border-border">
          {React.createElement(TABS.find(t => t.key === tab).icon, { className: 'w-10 h-10 mx-auto mb-3 opacity-40' })}
          <p className="text-sm">No resources available yet</p>
        </div>
      ) : (
        <div className="grid gap-3">
          {dataMap[tab].map(item => <ResourceCard key={item.id} item={item} />)}
        </div>
      )}
    </div>
  );
}