import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { MessageSquare } from 'lucide-react';
import { format } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';

export default function StaffMessages() {
  // Load ONLY messages targeted at staff (not all school messages).
  const { data: myMessages = [] } = useQuery({
    queryKey: ['messages', 'staff'],
    queryFn: () => base44.entities.Message.filter({ target: { $in: ['all', 'staff'] } }, '-created_date', 200),
  });

  const sorted = [...myMessages].sort((a, b) => new Date(b.created_date).getTime() - new Date(a.created_date).getTime());

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader title="Messages" subtitle={`${sorted.length} messages from admin`} />

      {sorted.length === 0 ? (
        <EmptyState icon={MessageSquare} title="No messages yet" message="Messages from admin will appear here." />
      ) : (
        <div className="space-y-3">
          {sorted.map(m => (
            <div key={m.id} className="bg-card rounded-2xl border border-border p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground leading-snug">{m.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 capitalize">
                    {[m.target === 'all' ? 'Everyone' : m.target, m.sent_by ? `From ${m.sent_by}` : null, m.created_date ? format(new Date(m.created_date), 'PPp') : null].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </div>
              <p className="text-sm text-foreground leading-relaxed">{m.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}