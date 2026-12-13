import React, { useState } from 'react';
import { superAdmin } from '@/lib/superAdminClient';
import { hashPasswordClient } from '@/lib/credentialSync';
import { changePassword } from '@/lib/passwordSecurity';
import { usePlatformAuth } from '@/lib/platformAuth.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Loader2, KeyRound } from 'lucide-react';
import { toast } from 'sonner';

/**
 * Shared password change dialog.
 *
 * mode="self"  — current user changes their OWN password via server-side Supabase Auth.
 * mode="reset" — OWNER sets a new password for any admin (no current_password needed).
 */
export default function ChangePasswordDialog({ open, onOpenChange, targetAdmin = null, mode = 'self' }) {
  const { platformUser } = usePlatformAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const isSelf = mode === 'self';

  const reset = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
  };

  const handleClose = (v) => {
    if (!v) reset();
    onOpenChange(v);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (isSelf && !currentPassword.trim()) {
      toast.error('Please enter your current password');
      return;
    }
    if (!newPassword.trim()) {
      toast.error('Please enter a new password');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('Passwords do not match');
      return;
    }

    setLoading(true);
    try {
      if (isSelf) {
        const result = await changePassword(platformUser?.id, currentPassword, newPassword);
        if (!result.success) {
          throw new Error(result.error || 'Failed to change password');
        }
      } else {
        const newHash = await hashPasswordClient(newPassword);
        await superAdmin.entities.PlatformAdmin.update(targetAdmin.id, { password: newHash });
      }

      toast.success(
        isSelf
          ? 'Your password has been changed'
          : `Password reset for ${targetAdmin?.full_name || 'admin'}`
      );
      handleClose(false);
    } catch (err) {
      toast.error(err.message || 'Failed to change password');
    } finally {
      setLoading(false);
    }
  };

  const title = isSelf
    ? 'Change My Password'
    : `Reset Password: ${targetAdmin?.full_name || ''}`;

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="w-4 h-4" />
            {title}
          </DialogTitle>
          <DialogDescription>
            {isSelf
              ? 'Enter your current password and a new password below.'
              : `Set a new password for ${targetAdmin?.email || 'this admin'}. They will need to use it on next login.`}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {isSelf && (
            <div className="space-y-2">
              <Label>Current Password</Label>
              <Input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Enter current password"
                autoFocus
              />
            </div>
          )}
          <div className="space-y-2">
            <Label>
              New Password <span className="text-xs text-muted-foreground">(min 8 characters)</span>
            </Label>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password"
              autoFocus={!isSelf}
            />
          </div>
          <div className="space-y-2">
            <Label>Confirm New Password</Label>
            <Input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => handleClose(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {isSelf ? 'Change Password' : 'Reset Password'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}