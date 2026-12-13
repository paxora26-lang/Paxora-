import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Trash2, AlertTriangle, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

// Reusable "Danger Zone" card with a Delete My Account button + confirmation
// dialog. Deletes the SchoolUser login record first, then the role-specific
// profile record (best-effort), signs the user out, and redirects home.
export default function DeleteAccountCard({ role, profileEntity }) {
  const { currentUser, logout } = useSchoolAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      // Delete the login account first (the user's primary goal), then remove
      // the role-specific profile record best-effort.
      await base44.entities.SchoolUser.delete(currentUser.id);
      if (profileEntity) {
        try {
          const records = await base44.entities[profileEntity].filter(
            { user_id: currentUser.id },
            undefined,
            1
          );
          if (records?.[0]) await base44.entities[profileEntity].delete(records[0].id);
        } catch {
          /* non-fatal — login is already deleted */
        }
      }
      toast.success('Your account has been deleted.');
      logout();
      navigate('/', { replace: true });
    } catch (e) {
      toast.error('Failed to delete account. Please try again or contact support.');
      setDeleting(false);
    }
  };

  return (
    <>
      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base text-destructive">
            <AlertTriangle className="w-4 h-4" /> Danger Zone
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground mb-4">
            Permanently delete your account. This removes your login and {role} profile and cannot be undone.
          </p>
          <Button variant="destructive" onClick={() => setOpen(true)}>
            <Trash2 className="w-4 h-4" /> Delete My Account
          </Button>
        </CardContent>
      </Card>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete account?</DialogTitle>
            <DialogDescription>
              This permanently deletes your account and profile. You will be signed out immediately. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              Yes, delete my account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}