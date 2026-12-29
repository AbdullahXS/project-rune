/** The few building blocks the business screens share. */
import { ChevronLeft, MoreHorizontal, PanelLeft } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useId, useState } from "react";
import { Form } from "react-aria-components";
import { createPortal } from "react-dom";
import { Button, Dialog, IconButton, Menu, TextField } from "../ui/primitives.tsx";
import { ApiFailure } from "./query.ts";

/** Opens the source list where it is a drawer. Set by the shell. */
export const DrawerContext = createContext<(() => void) | null>(null);

/** Rarely used actions, behind a "…" button. */
export function More({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Menu
      trigger={
        <Button variant="ghost" className="btn-icon" aria-label={label}>
          <MoreHorizontal size={16} strokeWidth={1.5} aria-hidden />
        </Button>
      }
    >
      {children}
    </Menu>
  );
}

const ToolSlot = createContext<HTMLElement | null>(null);

/** Puts a screen's filters and main action in its toolbar. */
export function Tools({ children }: { children: ReactNode }) {
  const slot = useContext(ToolSlot);
  return slot ? createPortal(children, slot) : null;
}

export function Page({
  title,
  context,
  actions,
  back,
  views,
  children,
}: {
  title: string;
  /** Where the chevron before the title leads. */
  back?: { href: string; label: string };
  /** The view switch, beside the title. */
  views?: ReactNode;
  /** Where this is and how it stands, beside the title. */
  context?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  useEffect(() => {
    document.title = `${title} · Rune`;
    return () => {
      document.title = "Rune";
    };
  }, [title]);
  const openDrawer = useContext(DrawerContext);
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  return (
    <div className="bz-page">
      <header className="bz-head">
        {openDrawer ? (
          <span className="bz-drawer-button">
            <IconButton icon={PanelLeft} label="Sidebar" onPress={openDrawer} />
          </span>
        ) : null}
        {back ? (
          <a className="bz-backlink" href={back.href} aria-label={`Back to ${back.label}`}>
            <ChevronLeft size={18} strokeWidth={1.5} aria-hidden />
          </a>
        ) : null}
        <div className="bz-head-text">
          <h1>{title}</h1>
          {context ? <p>{context}</p> : null}
        </div>
        {views}
        <div className="bz-actions">
          <div className="bz-toolslot" ref={setSlot} />
          {actions}
        </div>
      </header>
      <ToolSlot.Provider value={slot}>{children}</ToolSlot.Provider>
    </div>
  );
}

export function Section({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section className="bz-section" aria-labelledby={id}>
      <div className="bz-section-head">
        <h2 id={id}>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="bz-empty">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p className="bz-loading" role="status">
      {label}
    </p>
  );
}

export function Notice({
  tone = "info",
  children,
}: {
  tone?: "info" | "error";
  children: ReactNode;
}) {
  return (
    <div className="bz-notice" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      {children}
    </div>
  );
}

export function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  const offline = error instanceof ApiFailure && error.error.kind === "network";
  return (
    <div className="bz-empty" role="alert">
      <h3>{offline ? "Can't reach the server" : "This didn't load"}</h3>
      <p>
        {error instanceof Error ? error.message : "Something went wrong."}
        {offline ? " Your projects on this device still work in Studio." : ""}
      </p>
      <Button onPress={retry}>Try again</Button>
    </div>
  );
}

interface Loadable<T> {
  data: T | undefined;
  error: unknown;
  refetch: () => unknown;
}

/** Loading, failure or content. Stale content stays up if only a refresh failed. */
export function Load<T>({
  query,
  children,
}: {
  query: Loadable<T>;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <Failed error={query.error} retry={() => void query.refetch()} />;
  return <Loading />;
}

export function Select({
  label,
  value,
  onChange,
  options,
  hideLabel,
  isDisabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string; group?: string }[];
  hideLabel?: boolean;
  isDisabled?: boolean;
}) {
  const groups = [...new Set(options.map((o) => o.group))];
  const items = (group: string | undefined) =>
    options
      .filter((o) => o.group === group)
      .map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ));
  return (
    <label className={hideLabel ? "bz-select" : "field"}>
      <span className={hideLabel ? "bz-sr" : "field-label"}>{label}</span>
      <select
        className="input"
        value={value}
        disabled={isDisabled}
        onChange={(e) => onChange(e.target.value)}
      >
        {groups.map((g) =>
          g === undefined ? (
            items(undefined)
          ) : (
            <optgroup key={g} label={g}>
              {items(g)}
            </optgroup>
          ),
        )}
      </select>
    </label>
  );
}

export function Check({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="bz-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint ? <small>{hint}</small> : null}
      </span>
    </label>
  );
}

/**
 * A dialog that submits. `onSubmit` resolves to an error message to stay open, or nothing to
 * close. Mount it only while open so its fields start fresh.
 */
export function FormDialog({
  title,
  submitLabel,
  onSubmit,
  onClose,
  children,
  danger,
  canSubmit = true,
  stoppable = false,
}: {
  title: string;
  submitLabel: string;
  onSubmit: () => Promise<string | null | undefined>;
  onClose: () => void;
  children: ReactNode;
  danger?: boolean;
  canSubmit?: boolean;
  /** Closing the dialog ends the work, so it can be closed while that is under way. */
  stoppable?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (busy || !canSubmit) return;
    setBusy(true);
    setError(null);
    const message = await onSubmit();
    setBusy(false);
    if (message) setError(message);
    // An empty string keeps the dialog open: the caller has more to show.
    else if (message !== "") onClose();
  };
  return (
    <Dialog
      title={title}
      isOpen
      onOpenChange={(open) => !open && (stoppable || !busy) && onClose()}
    >
      <Form
        className="bz-form"
        validationBehavior="aria"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {error ? <Notice tone="error">{error}</Notice> : null}
        {children}
        <div className="dialog-actions">
          <Button onPress={onClose} isDisabled={busy && !stoppable}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={danger ? "danger" : "primary"}
            isDisabled={busy || !canSubmit}
          >
            {busy ? "Working…" : submitLabel}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

/** Confirmation, optionally by typing a name for things that cannot be undone. */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  typeToConfirm,
  onConfirm,
  onClose,
}: {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  typeToConfirm?: string;
  onConfirm: () => Promise<string | null | undefined>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  return (
    <FormDialog
      title={title}
      submitLabel={confirmLabel}
      onSubmit={onConfirm}
      onClose={onClose}
      danger
      canSubmit={!typeToConfirm || typed.trim() === typeToConfirm}
    >
      <div>{body}</div>
      {typeToConfirm ? (
        <TextField
          label={`Type "${typeToConfirm}" to confirm`}
          value={typed}
          onChange={setTyped}
          autoFocus
          autoComplete="off"
        />
      ) : null}
    </FormDialog>
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
