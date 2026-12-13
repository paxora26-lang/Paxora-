import React from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipTrigger, TooltipContent, TooltipProvider } from '@/components/ui/tooltip';

// Icon-only button with an accessible tooltip label.
// Use for every action button that renders just an icon (Edit, Delete,
// View, Print, Export …) so the action is always self-explanatory.
//
//   <IconButton label="Edit" onClick={…}><Pencil /></IconButton>
//
// Passes through all Button props (variant, size, disabled, className …).
/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof Button> & { label: React.ReactNode, side?: "top" | "right" | "bottom" | "left" } & React.RefAttributes<HTMLButtonElement>>} */
export const IconButton = React.forwardRef(function IconButton(
  { label, side = 'top', children, ...props },
  ref
) {
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button ref={ref} size="icon" {...props}>
            {children}
          </Button>
        </TooltipTrigger>
        <TooltipContent side={side}>{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
});

export default IconButton;