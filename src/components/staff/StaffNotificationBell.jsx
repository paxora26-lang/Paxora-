import React, { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Bell, X, Check, Trophy, CheckCircle2 } from 'lucide-react';
import { format, isValid } from 'date-fns';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'sonner';

const TYPE_ICONS = {
  bonus_approved: CheckCircle2,
  bonus_paid: Trophy,
  general: Bell,
};

const TYPE_COLORS = {
  bonus_approved: 'text-blue-500 bg-blue-100 dark:bg-blue-500/20',
  bonus_paid: 'text-emerald-500 bg-emerald-100 dark:bg-emerald-500/20',
  general: 'text-amber-500 bg-amber-100 dark:bg-amber-500/20',
};

export default function StaffNotificationBell() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  const { data: notifications = [] } = useQuery({
    queryKey: ['myStaffNotifications', currentUser?.id],
    queryFn: () => base44.entities.StaffNotification.filter({ staff_user_id: currentUser.id }),
    enabled: !!currentUser?.id,
  });

  const unread = notifications.filter(n => !n.is_read);
  const sorted = [...notifications].sort((a, b) => {
    const ta = a.created_date ? new Date(a.created_date).getTime() : 0;
    const tb = b.created_date ? new Date(b.created_date).getTime() : 0;
    return (isNaN(tb) ? 0 : tb) - (isNaN(ta) ? 0 : ta);
  });

  // Show toast for new unread bonus_paid notifications on mount
  useEffect(() => {
    const newPaid = unread.find(n => n.type === 'bonus_paid' && !n._toastShown);
    if (newPaid) {
      toast.success('✅ Payment Successfully Recorded', {
        description: `Your bonus of ₦${(newPaid.bonus_amount || 0).toLocaleString()} has been paid.`,
        duration: 5000,
      });
    }
  }, [notifications.length]);

  useEffect(() => {
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const markRead = async (id) => {
    try {
      await base44.entities.StaffNotification.update(id, { is_read: true });
      queryClient.invalidateQueries({ queryKey: ['myStaffNotifications'] });
    } catch { /* ignore */ }
  };

  const markAllRead = async () => {
    try {
      await Promise.all(unread.map(n => base44.entities.StaffNotification.update(n.id, { is_read: true })));
      queryClient.invalidateQueries({ queryKey: ['myStaffNotifications'] });
    } catch { /* ignore */ }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(o => !o)}
        className="relative w-9 h-9 flex items-center justify-center rounded-lg hover:bg-muted transition-colors"
        title="Notifications"
      >
        <Bell className="w-5 h-5 text-muted-foreground" />
        {unread.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center text-[10px] font-bold text-white bg-red-500 rounded-full">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className="absolute right-0 top-full mt-2 w-80 sm:w-96 bg-card border border-border rounded-2xl shadow-2xl z-50 max-h-[70vh] flex flex-col"
          >
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h3 className="font-semibold text-foreground text-sm">Notifications</h3>
              <div className="flex items-center gap-2">
                {unread.length > 0 && (
                  <button onClick={markAllRead} className="text-xs text-primary hover:underline">Mark all read</button>
                )}
                <button onClick={() => setOpen(false)} className="w-6 h-6 flex items-center justify-center rounded hover:bg-muted"><X className="w-3.5 h-3.5" /></button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {sorted.length === 0 ? (
                <div className="p-8 text-center">
                  <Bell className="w-10 h-10 text-muted-foreground mx-auto mb-2" />
                  <p className="text-sm text-muted-foreground">No notifications yet</p>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {sorted.map(n => {
                    const Icon = TYPE_ICONS[n.type] || Bell;
                    const colorCls = TYPE_COLORS[n.type] || TYPE_COLORS.general;
                    return (
                      <div key={n.id} className={`p-3 flex gap-3 ${!n.is_read ? 'bg-primary/5' : ''}`}>
                        <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${colorCls}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground">{n.title}</p>
                          <p className="text-xs text-muted-foreground mt-0.5 whitespace-pre-line">{n.body}</p>
                          <p className="text-xs text-muted-foreground mt-1">
                            {n.created_date && isValid(new Date(n.created_date)) ? format(new Date(n.created_date), 'dd MMM yyyy, HH:mm') : ''}
                          </p>
                        </div>
                        {!n.is_read && (
                          <button onClick={() => markRead(n.id)} className="w-6 h-6 flex items-center justify-center rounded shrink-0 hover:bg-muted" title="Mark as read">
                            <Check className="w-3.5 h-3.5 text-muted-foreground" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}