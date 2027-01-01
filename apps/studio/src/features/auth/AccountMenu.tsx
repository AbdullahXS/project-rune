import { Building2, Cloud, LogOut, Monitor, Settings, User } from "lucide-react";
import { api } from "../../api/client.ts";
import { forgetLocal, localBase, localChosen } from "../../api/local.ts";
import { offersServer, useOffer } from "../../api/server.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";

/**
 * Signed out is a normal state: a quiet "Sign in" button where there is a server, the workspace of
 * the Windows app where there is none, and otherwise nothing.
 */
export function AccountMenu() {
  const session = useSession();
  const show = useAuthDialog((s) => s.show);
  const server = useOffer(offersServer);
  if (session.status !== "signedIn") {
    if (!server)
      return localBase() === null ? null : (
        <Button
          variant="ghost"
          aria-label="Workspace on this computer"
          onPress={() => show("signIn")}
        >
          <Monitor size={15} aria-hidden /> On this computer
        </Button>
      );
    return (
      <Button variant="ghost" onPress={() => show("signIn")}>
        <Cloud size={15} aria-hidden /> Sign in
      </Button>
    );
  }
  if (localChosen())
    return (
      <Menu
        trigger={
          <Button variant="ghost" className="btn-icon" aria-label="Your workspace">
            <Monitor size={16} aria-hidden />
          </Button>
        }
      >
        <MenuItem id="orgs" icon={Building2} onAction={() => (window.location.hash = "#/b/")}>
          Open workspace
        </MenuItem>
        <MenuItem
          id="account"
          icon={Settings}
          onAction={() => (window.location.hash = "#/b/account/profile")}
        >
          Your details
        </MenuItem>
        <MenuItem id="out" icon={LogOut} onAction={() => void api.logout().then(forgetLocal)}>
          Close workspace
        </MenuItem>
      </Menu>
    );
  const label = session.user.display_name || session.user.email;
  return (
    <Menu
      trigger={
        <Button variant="ghost" className="btn-icon" aria-label={`Account: ${label}`}>
          <User size={16} aria-hidden />
        </Button>
      }
    >
      <MenuItem id="who" isDisabled hint={undefined}>
        {session.user.email}
      </MenuItem>
      <MenuItem id="orgs" icon={Building2} onAction={() => (window.location.hash = "#/b/")}>
        Organisations
      </MenuItem>
      <MenuItem
        id="account"
        icon={Settings}
        onAction={() => (window.location.hash = "#/b/account/profile")}
      >
        Account settings
      </MenuItem>
      <MenuItem id="out" icon={LogOut} onAction={() => void api.logout().then(forgetLocal)}>
        Sign out
      </MenuItem>
    </Menu>
  );
}
