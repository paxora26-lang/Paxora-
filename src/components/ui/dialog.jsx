"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { Drawer as DrawerPrimitive } from "vaul"
import { X } from "lucide-react"
import { useIsMobile } from "@/hooks/use-mobile"

import { cn } from "@/lib/utils"

// Context: shares isMobile so each sub-component branches once.
// On mobile, Dialog renders vaul Drawer primitives; on desktop, Radix Dialog.
const DialogContext = React.createContext(false)
const useDialogCtx = () => React.useContext(DialogContext)

/** @param {React.ComponentPropsWithoutRef<typeof DialogPrimitive.Root>} props */
const Dialog = ({ children, ...props }) => {
  const isMobile = useIsMobile()
  return (
    <DialogContext.Provider value={isMobile}>
      {isMobile
        ? <DrawerPrimitive.Root shouldScaleBackground {...props}>{children}</DrawerPrimitive.Root>
        : <DialogPrimitive.Root {...props}>{children}</DialogPrimitive.Root>
      }
    </DialogContext.Provider>
  )
}

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Trigger> & React.RefAttributes<React.ElementRef<typeof DialogPrimitive.Trigger>>>} */
const DialogTrigger = React.forwardRef((props, ref) => {
  const isMobile = useDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Trigger : DialogPrimitive.Trigger
  return <Comp ref={ref} {...props} />
})
DialogTrigger.displayName = "DialogTrigger"

const DialogPortal = DialogPrimitive.Portal

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Close> & React.RefAttributes<React.ElementRef<typeof DialogPrimitive.Close>>>} */
const DialogClose = React.forwardRef((props, ref) => {
  const isMobile = useDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Close : DialogPrimitive.Close
  return <Comp ref={ref} {...props} />
})
DialogClose.displayName = "DialogClose"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay> & React.RefAttributes<React.ElementRef<typeof DialogPrimitive.Overlay>>>} */
const DialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props} />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & React.RefAttributes<React.ElementRef<typeof DialogPrimitive.Content>>>} */
const DialogContent = React.forwardRef(({ className, children, ...props }, ref) => {
  const isMobile = useDialogCtx()
  if (isMobile) {
    return (
      <DrawerPrimitive.Portal>
        <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80" />
        <DrawerPrimitive.Content
          ref={ref}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mx-auto mt-16 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-y-auto overflow-x-hidden rounded-t-2xl border bg-background p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]",
            className
          )}
          {...props}
        >
          <div className="mx-auto mb-4 h-1.5 w-14 rounded-full bg-muted shrink-0" />
          {children}
        </DrawerPrimitive.Content>
      </DrawerPrimitive.Portal>
    )
  }
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed left-[50%] top-[50%] z-50 grid w-[calc(100vw-2rem)] max-w-lg max-h-[90dvh] overflow-y-auto overflow-x-hidden translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
          className
        )}
        {...props}>
        {children}
        <DialogPrimitive.Close
          className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground">
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPortal>
  )
})
DialogContent.displayName = DialogPrimitive.Content.displayName

/** @param {React.HTMLAttributes<HTMLDivElement>} props */
const DialogHeader = ({
  className = '',
  ...props
}) => (
  <div
    className={cn("flex flex-col space-y-1.5 text-center sm:text-left", className)}
    {...props} />
)
DialogHeader.displayName = "DialogHeader"

/** @param {React.HTMLAttributes<HTMLDivElement>} props */
const DialogFooter = ({
  className = '',
  ...props
}) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props} />
)
DialogFooter.displayName = "DialogFooter"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title> & React.RefAttributes<React.ElementRef<typeof DialogPrimitive.Title>>>} */
const DialogTitle = React.forwardRef(({ className, ...props }, ref) => {
  const isMobile = useDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Title : DialogPrimitive.Title
  return <Comp ref={ref} className={cn("text-lg font-semibold leading-none tracking-tight", className)} {...props} />
})
DialogTitle.displayName = "DialogTitle"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description> & React.RefAttributes<React.ElementRef<typeof DialogPrimitive.Description>>>} */
const DialogDescription = React.forwardRef(({ className, ...props }, ref) => {
  const isMobile = useDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Description : DialogPrimitive.Description
  return <Comp ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
})
DialogDescription.displayName = "DialogDescription"

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}