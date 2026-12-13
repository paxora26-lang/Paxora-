import React from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';
import { Pencil, Trash2, ShieldOff, ShieldCheck, ShieldAlert } from 'lucide-react';

export default function StudentRowActions({ accountStatus, busy, onEdit, onStatus, onDelete }) {
  return (
    <TooltipProvider delayDuration={300}>
      <div className="flex justify-end gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon" variant="ghost" onClick={onEdit} disabled={busy} aria-label="Edit student">
              <Pencil className="w-4 h-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Edit student & password</TooltipContent>
        </Tooltip>

        {accountStatus === 'active' && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="ghost" disabled={busy} onClick={() => onStatus('suspended')} aria-label="Suspend account">
                  <ShieldAlert className="w-4 h-4 text-amber-500" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Suspend account</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="ghost" disabled={busy} onClick={() => onStatus('disabled')} aria-label="Disable account">
                  <ShieldOff className="w-4 h-4 text-red-500" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Disable account</TooltipContent>
            </Tooltip>
          </>
        )}

        {accountStatus !== 'active' && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon" variant="ghost" disabled={busy} onClick={() => onStatus('active')} aria-label="Enable account">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Enable account</TooltipContent>
          </Tooltip>
        )}

        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon" variant="ghost" className="text-destructive" disabled={busy} onClick={onDelete} aria-label="Delete student">
              <Trash2 className="w-4 h-4" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Delete student</TooltipContent>
        </Tooltip>
      </div>
    </TooltipProvider>
  );
}