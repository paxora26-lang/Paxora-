"use client"

import * as React from "react"
import * as SelectPrimitive from "@radix-ui/react-select"
import { Check, ChevronDown, ChevronUp } from "lucide-react"
import { useIsMobile } from "@/hooks/use-mobile"
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerTitle,
} from "@/components/ui/drawer"

import { cn } from "@/lib/utils"

// ── Shared styling (desktop + mobile trigger/item look identical at rest) ──
const triggerClass =
  "flex h-9 w-full items-center justify-between whitespace-nowrap rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm ring-offset-background data-[placeholder]:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1"

const itemClass =
  "relative flex w-full cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50"

// ── Mobile-aware Select context ──
// On desktop, Select renders the standard Radix Select popover. On mobile
// viewports it renders a vaul bottom-sheet drawer with the same API, so every
// existing <Select> call site gets a native-feeling bottom-sheet picker with
// no changes. `isMobile` lives in context so each sub-component branches once.
const SelectContext = React.createContext(null)
const useSelectCtx = () => React.useContext(SelectContext)

// Recursively collect SelectItem {value → label} pairs from the Select children
// so the mobile trigger can display the selected option's text (Radix does
// this automatically; the drawer picker needs the map explicitly).
function collectItems(children) {
  const items = {}
  const visit = (node) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement(child)) return
      if (
        child.type &&
        /** @type {{ __isSelectItem?: boolean }} */ (child.type).__isSelectItem &&
        child.props.value != null &&
        child.props.value !== ""
      ) {
        items[String(child.props.value)] = child.props.children
      }
      if (child.props && child.props.children != null) visit(child.props.children)
    })
  }
  visit(children)
  return items
}

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Root> & { children?: React.ReactNode } & React.RefAttributes<unknown>>} */
const Select = React.forwardRef(
  ({ value, onValueChange, children, disabled, open: controlledOpen, onOpenChange, ...props }, ref) => {
    const isMobile = useIsMobile()
    const [internalOpen, setInternalOpen] = React.useState(false)
    const open = controlledOpen ?? internalOpen
    const setOpen = React.useCallback(
      (next) => {
        setInternalOpen(next)
        onOpenChange?.(next)
      },
      [onOpenChange]
    )
    const itemsMap = React.useMemo(
      () => collectItems(children),
      [children]
    )
    const ctx = React.useMemo(
      () => ({ isMobile, value, onValueChange, open, setOpen, itemsMap, disabled }),
      [isMobile, value, onValueChange, open, setOpen, itemsMap, disabled]
    )

    if (!isMobile) {
      // Only pass open/onOpenChange when the caller actually provides them.
      // Passing open={undefined} explicitly can confuse Radix's
      // controlled/uncontrolled detection in some edge cases.
      /** @type {React.ComponentPropsWithoutRef<typeof SelectPrimitive.Root>} */
      const rootProps = {
        value: value ?? "",
        onValueChange,
        disabled,
        ...props,
      }
      if (controlledOpen !== undefined) rootProps.open = controlledOpen
      if (onOpenChange) rootProps.onOpenChange = onOpenChange
      return (
        <SelectContext.Provider value={ctx}>
          <SelectPrimitive.Root {...rootProps}>
            {children}
          </SelectPrimitive.Root>
        </SelectContext.Provider>
      )
    }

    return (
      <SelectContext.Provider value={ctx}>
        <Drawer open={open} onOpenChange={setOpen} dismissible shouldScaleBackground={false}>
          {children}
        </Drawer>
      </SelectContext.Provider>
    )
  }
)
Select.displayName = "Select"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Group> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Group>>>} */
const SelectGroup = React.forwardRef(({ className, children, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.Group ref={ref} className={className} {...props}>
        {children}
      </SelectPrimitive.Group>
    )
  }
  return (
    <div ref={/** @type {React.Ref<HTMLDivElement>} */ (ref)} className={cn("space-y-0.5", className)} {...props}>
      {children}
    </div>
  )
})
SelectGroup.displayName = "SelectGroup"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Value> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Value>>>} */
const SelectValue = React.forwardRef(({ placeholder, children, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    // Resolve the selected label from itemsMap and pass it explicitly as
    // children to SelectPrimitive.Value. Radix's built-in value mirroring
    // can fail when SelectItem children contain mixed content (text + JSX
    // elements), leaving the trigger showing the placeholder even after a
    // selection. Passing the resolved label as children guarantees the
    // trigger displays the selected option's text. When no value is
    // selected, Radix shows the placeholder prop (children are ignored).
    if (children != null) {
      return (
        <SelectPrimitive.Value ref={ref} placeholder={placeholder} {...props}>
          {children}
        </SelectPrimitive.Value>
      )
    }
    const v = ctx?.value
    const label = v ? ctx?.itemsMap?.[String(v)] : undefined
    return (
      <SelectPrimitive.Value ref={ref} placeholder={placeholder} {...props}>
        {label}
      </SelectPrimitive.Value>
    )
  }
  const v = ctx.value
  const label = v ? ctx.itemsMap[String(v)] : undefined
  return (
    <span
      ref={ref}
      className={cn("truncate text-left flex-1", !label && "text-muted-foreground")}
      {...props}
    >
      {label || placeholder}
    </span>
  )
})
SelectValue.displayName = "SelectValue"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Trigger>>>} */
const SelectTrigger = React.forwardRef(({ className, children, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.Trigger ref={ref} className={cn(triggerClass, className)} {...props}>
        {children}
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="h-4 w-4 opacity-50" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
    )
  }
  return (
    <DrawerTrigger asChild>
      <button
        ref={ref}
        type="button"
        disabled={ctx?.disabled}
        className={cn(triggerClass, className)}
        {...props}
      >
        {children}
        <ChevronDown className="h-4 w-4 opacity-50 shrink-0" />
      </button>
    </DrawerTrigger>
  )
})
SelectTrigger.displayName = "SelectTrigger"

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.ScrollUpButton>>>} */
const SelectScrollUpButton = React.forwardRef(({ className, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.ScrollUpButton
        ref={ref}
        className={cn("flex cursor-default items-center justify-center py-1", className)}
        {...props}
      >
        <ChevronUp className="h-4 w-4" />
      </SelectPrimitive.ScrollUpButton>
    )
  }
  return null
})
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.ScrollDownButton>>>} */
const SelectScrollDownButton = React.forwardRef(({ className, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.ScrollDownButton
        ref={ref}
        className={cn("flex cursor-default items-center justify-center py-1", className)}
        {...props}
      >
        <ChevronDown className="h-4 w-4" />
      </SelectPrimitive.ScrollDownButton>
    )
  }
  return null
})
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Content>>>} */
const SelectContent = React.forwardRef(
  ({ className, children, position = "popper", ...props }, ref) => {
    const ctx = useSelectCtx()
    if (!ctx?.isMobile) {
      return (
        <SelectPrimitive.Portal>
          <SelectPrimitive.Content
            ref={ref}
            className={cn(
              "relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-md border bg-popover text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
              position === "popper" &&
                "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
              className
            )}
            position={position}
            {...props}
          >
            <SelectScrollUpButton />
            <SelectPrimitive.Viewport
              className={cn(
                "p-1",
                position === "popper" &&
                  "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
              )}
            >
              {children}
            </SelectPrimitive.Viewport>
            <SelectScrollDownButton />
          </SelectPrimitive.Content>
        </SelectPrimitive.Portal>
      )
    }
    return (
      <DrawerContent className="max-h-[85vh]">
        <DrawerTitle className="sr-only">Select an option</DrawerTitle>
        <div className="overflow-y-auto overscroll-contain px-2 pb-6 pt-1 max-h-[75vh]">
          {children}
        </div>
      </DrawerContent>
    )
  }
)
SelectContent.displayName = SelectPrimitive.Content.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Label>>>} */
const SelectLabel = React.forwardRef(({ className, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.Label
        ref={ref}
        className={cn("px-2 py-1.5 text-sm font-semibold", className)}
        {...props}
      />
    )
  }
  return (
    <div
      ref={/** @type {React.Ref<HTMLDivElement>} */ (ref)}
      className={cn("px-2 py-1.5 text-sm font-semibold text-muted-foreground", className)}
      {...props}
    />
  )
})
SelectLabel.displayName = SelectPrimitive.Label.displayName

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Item>>> & { __isSelectItem?: boolean }} */
const SelectItem = React.forwardRef(({ className, children, value, disabled, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.Item
        ref={ref}
        className={cn(itemClass, className)}
        value={value}
        disabled={disabled}
        {...props}
      >
        <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
          <SelectPrimitive.ItemIndicator>
            <Check className="h-4 w-4" />
          </SelectPrimitive.ItemIndicator>
        </span>
        <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      </SelectPrimitive.Item>
    )
  }
  const selected = String(ctx?.value) === String(value)
  return (
    <button
      ref={/** @type {React.Ref<HTMLButtonElement>} */ (/** @type {unknown} */ (ref))}
      type="button"
      disabled={disabled || ctx?.disabled}
      onClick={() => {
        ctx?.onValueChange?.(value)
        ctx?.setOpen?.(false)
      }}
      className={cn(
        itemClass,
        "text-left",
        selected && "bg-accent text-accent-foreground font-medium",
        className
      )}
      {.../** @type {React.ButtonHTMLAttributes<HTMLButtonElement>} */ (/** @type {unknown} */ (props))}
    >
      <span className="flex-1 truncate">{children}</span>
      {selected && <Check className="h-4 w-4 shrink-0" />}
    </button>
  )
})
SelectItem.displayName = SelectPrimitive.Item.displayName
// Tag used by collectItems() to find SelectItem elements during child traversal.
SelectItem.__isSelectItem = true

/** @type {React.ForwardRefExoticComponent<React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator> & React.RefAttributes<React.ElementRef<typeof SelectPrimitive.Separator>>>} */
const SelectSeparator = React.forwardRef(({ className, ...props }, ref) => {
  const ctx = useSelectCtx()
  if (!ctx?.isMobile) {
    return (
      <SelectPrimitive.Separator
        ref={ref}
        className={cn("-mx-1 my-1 h-px bg-muted", className)}
        {...props}
      />
    )
  }
  return <div ref={/** @type {React.Ref<HTMLDivElement>} */ (ref)} className={cn("-mx-1 my-1 h-px bg-muted", className)} {...props} />
})
SelectSeparator.displayName = SelectPrimitive.Separator.displayName

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
}