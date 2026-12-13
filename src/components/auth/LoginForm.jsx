import React, { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ArrowLeft, LogIn, Loader2, Shield, Users, GraduationCap, AlertCircle, Heart } from 'lucide-react';

const portalConfig = {
  admin: { label: 'Admin Portal', icon: Shield, idLabel: 'Email', idPlaceholder: 'admin@school.com', idType: 'email' },
  staff: { label: 'Staff Portal', icon: Users, idLabel: 'Email', idPlaceholder: 'staff@school.com', idType: 'email' },
  student: { label: 'Student Portal', icon: GraduationCap, idLabel: 'Admission Number', idPlaceholder: 'e.g. STD001', idType: 'text' },
  parent: { label: 'Parent Portal', icon: Heart, idLabel: 'Email', idPlaceholder: 'parent@email.com', idType: 'email' },
};

export default function LoginForm({ portal, onBack, onSubmit, error, loading }) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const config = portalConfig[portal];

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!loginId.trim() || !password.trim()) return;
    onSubmit(loginId.trim(), password);
  };

  return (
    <Card className="border-border shadow-xl shadow-black/5">
      <CardHeader className="pb-4">
        <button onClick={onBack} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors mb-3">
          <ArrowLeft className="w-4 h-4" />
          Back to portals
        </button>
        <div className="flex items-center gap-3">
          <config.icon className="w-5 h-5 text-primary" />
          <CardTitle className="text-lg">{config.label}</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="login_id">{config.idLabel}</Label>
            <Input
              id="login_id"
              type={config.idType}
              placeholder={config.idPlaceholder}
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              autoFocus
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              type="password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg bg-destructive/10 text-destructive text-sm">
              <AlertCircle className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <LogIn className="w-4 h-4 mr-2" />}
            Sign In
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}