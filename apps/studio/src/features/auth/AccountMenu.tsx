import { Building2, Cloud, LogOut, Settings, User } from "lucide-react";
import { api } from "../../api/client.ts";
import { forgetLocal } from "../../api/local.ts";
import { useSession } from "../../sync/hooks.ts";
import { Button, Menu, MenuItem } from "../../ui/primitives.tsx";
import { useAuthDialog } from "./auth-dialog-store.ts";

/** Signed out is a normal state: a quiet "Sign in" button, nothing alarming. */
export function AccountMenu() {
  const session = useSession();
  const show = useAuthDialog((s) => s.show);
  if (session.status !== "signedIn") {
    return (
      <Button variant="ghost" onPress={() => show("signIn")}>
        <Cloud size={15} aria-hidden /> Sign in
      </Button>
    );
  }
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
