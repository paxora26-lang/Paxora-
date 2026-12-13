import React, { useEffect, useState } from 'react';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { getSmsBalance, getSmsCost } from '@/lib/smsCreditClient';
import { Send } from 'lucide-react';

// Admin dashboard widget showing the school's current SMS credit balance,
// how many SMS that represents (₦6 each), and total credit used.
export default function SmsBalanceWidget() {
  const { currentUser } = useSchoolAuth();
  const [data, setData] = useState(null);
  const [cost, setCost] = useState(6);

  useEffect(() => {
    if (currentUser?.school_id) {
      getSmsBalance(currentUser.school_id).then(setData).catch(() => setData(null));
    }
    getSmsCost().then(setCost).catch(() => {});
  }, [currentUser?.school_id]);

  const balance = data?.balance || 0;
  const used = data?.total_used || 0;
  const smsLeft = Math.floor(balance / cost);

  return (
    <div className="card flex items-center gap-4">
      <div className="stat-card-icon bg-primary">
        <Send className="w-6 h-6" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-muted-foreground">SMS Credit Balance</p>
        <p className="text-2xl font-bold leading-none mt-1 tabular-nums">₦{balance.toLocaleString()}</p>
        <p className="text-xs text-muted-foreground mt-1.5">
          ≈ {smsLeft.toLocaleString()} SMS remaining · ₦{cost} per message · ₦{used.toLocaleString()} used
        </p>
      </div>
    </div>
  );
}