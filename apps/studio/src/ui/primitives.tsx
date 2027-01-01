import type { LucideIcon } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import {
  FieldError,
  Heading,
  Input,
  Label,
  type MenuItemProps,
  MenuTrigger,
  Modal,
  ModalOverlay,
  Popover,
  Button as RacButton,
  type ButtonProps as RacButtonProps,
  Dialog as RacDialog,
  Menu as RacMenu,
  MenuItem as RacMenuItem,
  TextField as RacTextField,
  type TextFieldProps as RacTextFieldProps,
  SelectionIndicator,
  Text,
  TextArea,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  TooltipTrigger,
} from "react-aria-components";
import { writtenKeys } from "./keys.ts";

export type ButtonVariant = "default" | "primary" | "danger" | "ghost";

export function Button({
  variant = "default",
  className,
  ...props
}: RacButtonProps & { variant?: ButtonVariant }) {
  const v = variant === "default" ? "" : `btn-${variant}`;
  return (
    <RacButton
      {...props}
      className={`btn ${v} ${typeof className === "string" ? className : ""}`}
    />
  );
}

export function IconButton({
  icon: Icon,
  label,
  shortcut,
  ...props
}: Omit<RacButtonProps, "children" | "aria-label"> & {
  icon: LucideIcon;
  label: string;
  shortcut?: string;
}) {
  return (
    <TooltipTrigger delay={400} closeDelay={0}>
      <RacButton {...props} aria-label={label} className="btn btn-icon">
        <Icon size={16} strokeWidth={1.5} aria-hidden />
      </RacButton>
      <Tooltip className="tooltip" offset={6}>
        {label}
        {shortcut ? (
          <span style={{ color: "var(--text-faint)", marginLeft: 8 }}>{writtenKeys(shortcut)}</span>
        ) : null}
      </Tooltip>
    </TooltipTrigger>
  );
}

export function TextField({
  label,
  hint,
  error,
  multiline,
  placeholder,
  ...props
}: Omit<RacTextFieldProps, "children"> & {
  label: string;
  hint?: string;
  error?: string | null | undefined;
  multiline?: boolean;
  placeholder?: string;
}) {
  return (
    <RacTextField {...props} className="field" isInvalid={props.isInvalid || Boolean(error)}>
      <Label className="field-label">{label}</Label>
      {multiline ? (
        <TextArea className="input" rows={3} placeholder={placeholder} />
      ) : (
        <Input className="input" placeholder={placeholder} />
      )}
      {hint && !error ? (
        <Text slot="description" className="field-hint">
          {hint}
        </Text>
      ) : null}
      {error ? (
        <Text slot="errorMessage" className="field-error" role="alert">
          {error}
        </Text>
      ) : (
        <FieldError className="field-error" />
      )}
    </RacTextField>
  );
}

/** A focused button that is disabled or taken away drops the focus out of the window, and Escape and
 * Tab with it. The window takes it back. */
function KeepFocus() {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const dialog = mark.current?.closest<HTMLElement>("[role='dialog'], [role='alertdialog']");
    if (!dialog) return;
    const watch = new MutationObserver(() => {
      const lost = !document.activeElement || document.activeElement === document.body;
      const all = document.querySelectorAll("[role='dialog'], [role='alertdialog']");
      if (lost && all[all.length - 1] === dialog) dialog.focus({ preventScroll: true });
    });
    watch.observe(dialog, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["disabled"],
    });
    return () => watch.disconnect();
  }, []);
  return <span ref={mark} hidden />;
}

export function Dialog({
  title,
  isOpen,
  onOpenChange,
  children,
  isDismissable = true,
  wide = false,
}: {
  title: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
  isDismissable?: boolean;
  /** Roomier dialog for galleries. */
  wide?: boolean;
}) {
  return (
    <ModalOverlay
      className="overlay"
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      isDismissable={isDismissable}
    >
      <Modal>
        <RacDialog className={wide ? "dialog dialog-wide" : "dialog"}>
          <Heading slot="title">{title}</Heading>
          {children}
          <KeepFocus />
        </RacDialog>
      </Modal>
    </ModalOverlay>
  );
}

export function Menu({ trigger, children }: { trigger: ReactNode; children: ReactNode }) {
  return (
    <MenuTrigger>
      {trigger}
      <Popover placement="bottom start" offset={4}>
        <RacMenu className="menu">{children}</RacMenu>
      </Popover>
    </MenuTrigger>
  );
}

export function MenuItem({
  icon: Icon,
  children,
  hint,
  note,
  ...props
}: Omit<MenuItemProps, "children"> & {
  icon?: LucideIcon;
  children: ReactNode;
  hint?: string;
  /** A second line below the name. */
  note?: string;
}) {
  return (
    <RacMenuItem
      {...props}
      className="menu-item"
      textValue={typeof children === "string" ? children : undefined}
    >
      {Icon ? <Icon size={15} strokeWidth={1.5} aria-hidden /> : null}
      <span>
        {children}
        {note ? <span className="menu-note">{note}</span> : null}
      </span>
      {hint ? <small>{writtenKeys(hint)}</small> : null}
    </RacMenuItem>
  );
}

// Without the Web Animations API (tests, old browsers) the choice is filled in place instead.
const CAN_GLIDE = typeof Element !== "undefined" && "getAnimations" in Element.prototype;

/** The filled shape behind the chosen segment or tab; it glides to the next one. */
export function Glide() {
  return CAN_GLIDE ? <SelectionIndicator className="glide" /> : null;
}

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  title?: string;
}

export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  iconOnly,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: SegmentOption<T>[];
  iconOnly?: boolean;
}) {
  return (
    <ToggleButtonGroup
      aria-label={label}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={[value]}
      onSelectionChange={(keys) => {
        const next = [...keys][0];
        if (next !== undefined) onChange(String(next) as T);
      }}
      className="segmented"
    >
      {options.map(({ id, label: text, icon: Icon, title }) => (
        <ToggleButton
          key={id}
          id={id}
          className="seg"
          aria-label={iconOnly ? (title ?? text) : undefined}
        >
          <Glide />
          {Icon ? <Icon size={14} strokeWidth={1.5} aria-hidden /> : null}
          {iconOnly ? null : text}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
