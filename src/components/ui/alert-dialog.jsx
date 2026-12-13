import * as React from "react"
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog"
import { Drawer as DrawerPrimitive } from "vaul"

import { cn } from "@/lib/utils"
import { useIsMobile } from "@/hooks/use-mobile"
import { buttonVariants } from "@/components/ui/button"

// Context: shares isMobile + close handler so Action/Cancel can close
// the mobile Drawer (Radix AlertDialog closes automatically; vaul does not).
const AlertDialogContext = React.createContext({ isMobile: false, close: () => {} })
const useAlertDialogCtx = () => React.useContext(AlertDialogContext)

/** @param {React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Root>} props */
const AlertDialog = ({ children, onOpenChange, ...props }) => {
  const isMobile = useIsMobile()
  const close = React.useCallback(() => onOpenChange?.(false), [onOpenChange])
  return (
    <AlertDialogContext.Provider value={{ isMobile, close }}>
      {isMobile
        ? <DrawerPrimitive.Root shouldScaleBackground onOpenChange={onOpenChange} {...props}>{children}</DrawerPrimitive.Root>
        : <AlertDialogPrimitive.Root onOpenChange={onOpenChange} {...props}>{children}</AlertDialogPrimitive.Root>
      }
    </AlertDialogContext.Provider>
  )
}

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Trigger> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Trigger>>>} */
const AlertDialogTrigger = React.forwardRef((props, ref) => {
  const { isMobile } = useAlertDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Trigger : AlertDialogPrimitive.Trigger
  return <Comp ref={ref} {...props} />
})
AlertDialogTrigger.displayName = "AlertDialogTrigger"

const AlertDialogPortal = AlertDialogPrimitive.Portal

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Overlay> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Overlay>>>} */
const AlertDialogOverlay = React.forwardRef(({ className, ...props }, ref) => (
  <AlertDialogPrimitive.Overlay
    className={cn(
      "fixed inset-0 z-50 bg-black/80 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
    ref={ref} />
))
AlertDialogOverlay.displayName = AlertDialogPrimitive.Overlay.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Content> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Content>>>} */
const AlertDialogContent = React.forwardRef(({ className, ...props }, ref) => {
  const { isMobile } = useAlertDialogCtx()
  if (isMobile) {
    return (
      <DrawerPrimitive.Portal>
        <DrawerPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80" />
        <DrawerPrimitive.Content
          ref={ref}
          className={cn(
            "fixed inset-x-0 bottom-0 z-50 mt-24 flex max-h-[92vh] flex-col overflow-y-auto rounded-t-[10px] border bg-background p-6",
            className
          )}
          {...props}
        >
          <div className="mx-auto mb-4 h-2 w-[100px] rounded-full bg-muted shrink-0" />
          {props.children}
        </DrawerPrimitive.Content>
      </DrawerPrimitive.Portal>
    )
  }
  return (
    <AlertDialogPortal>
      <AlertDialogOverlay />
      <AlertDialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed left-[50%] top-[50%] z-50 grid w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-lg",
          className
        )}
        {...props} />
    </AlertDialogPortal>
  )
})
AlertDialogContent.displayName = AlertDialogPrimitive.Content.displayName

/** @param {React.HTMLAttributes<HTMLDivElement>} props */
const AlertDialogHeader = ({
  className = '',
  ...props
}) => (
  <div
    className={cn("flex flex-col space-y-2 text-center sm:text-left", className)}
    {...props} />
)
AlertDialogHeader.displayName = "AlertDialogHeader"

/** @param {React.HTMLAttributes<HTMLDivElement>} props */
const AlertDialogFooter = ({
  className = '',
  ...props
}) => (
  <div
    className={cn("flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2", className)}
    {...props} />
)
AlertDialogFooter.displayName = "AlertDialogFooter"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Title> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Title>>>} */
const AlertDialogTitle = React.forwardRef(({ className, ...props }, ref) => {
  const { isMobile } = useAlertDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Title : AlertDialogPrimitive.Title
  return <Comp ref={ref} className={cn("text-lg font-semibold", className)} {...props} />
})
AlertDialogTitle.displayName = AlertDialogPrimitive.Title.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Description> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Description>>>} */
const AlertDialogDescription = React.forwardRef(({ className, ...props }, ref) => {
  const { isMobile } = useAlertDialogCtx()
  const Comp = isMobile ? DrawerPrimitive.Description : AlertDialogPrimitive.Description
  return <Comp ref={ref} className={cn("text-sm text-muted-foreground", className)} {...props} />
})
AlertDialogDescription.displayName = AlertDialogPrimitive.Description.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Action> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Action>>>} */
const AlertDialogAction = React.forwardRef(({ className, onClick, ...props }, ref) => {
  const { isMobile, close } = useAlertDialogCtx()
  if (isMobile) {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants(), className)}
        onClick={(e) => { onClick?.(e); close(); }}
        {...props}
      />
    )
  }
  return <AlertDialogPrimitive.Action ref={ref} className={cn(buttonVariants(), className)} {...props} />
})
AlertDialogAction.displayName = AlertDialogPrimitive.Action.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof AlertDialogPrimitive.Cancel> & React.RefAttributes<React.ElementRef<typeof AlertDialogPrimitive.Cancel>>>} */
const AlertDialogCancel = React.forwardRef(({ className, onClick, ...props }, ref) => {
  const { isMobile, close } = useAlertDialogCtx()
  if (isMobile) {
    return (
      <button
        ref={ref}
        className={cn(buttonVariants({ variant: "outline" }), "mt-2 sm:mt-0", className)}
        onClick={(e) => { onClick?.(e); close(); }}
        {...props}
      />
    )
  }
  return (
    <AlertDialogPrimitive.Cancel
      ref={ref}
      className={cn(buttonVariants({ variant: "outline" }), "mt-2 sm:mt-0", className)}
      {...props} />
  )
})
AlertDialogCancel.displayName = AlertDialogPrimitive.Cancel.displayName

export {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogOverlay,
  AlertDialogTrigger,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogAction,
  AlertDialogCancel,
}