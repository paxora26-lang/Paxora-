import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Bell, Megaphone } from 'lucide-react';
import { format } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import EmptyState from '@/components/shared/EmptyState';

export default function ParentNotifications() {
  // Load ONLY messages targeted at parents/students (not all school messages).
  const { data: filtered = [], isLoading } = useQuery({
    queryKey: ['messages', 'parent'],
    queryFn: () => base44.entities.Message.filter({ target: { $in: ['all', 'students', 'parents'] } }, '-created_date', 200),
  });

  return (
    <div className="space-y-5 max-w-3xl">
      <PageHeader title="Notifications" subtitle="School announcements and academic updates" />

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState icon={Bell} title="No Notifications" message="No school announcements yet." />
      ) : (
        <div className="space-y-3">
          {filtered.map(msg => (
            <div key={msg.id} className="bg-card rounded-2xl border border-border p-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                  <Megaphone className="w-4 h-4 text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground leading-snug">{msg.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {[msg.sent_by ? `From ${msg.sent_by}` : null, msg.created_date ? format(new Date(msg.created_date), 'PPp') : null].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-sm text-foreground/90 mt-2 leading-relaxed">{msg.body}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}