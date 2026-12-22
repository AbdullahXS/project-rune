import { Moon, Sun } from "lucide-react";
import { IconButton } from "./primitives.tsx";
import { useTheme } from "./theme.ts";

export function ThemeToggle() {
  const [theme, toggle] = useTheme();
  return (
    <IconButton
      icon={theme === "dark" ? Sun : Moon}
      label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
      onPress={toggle}
    />
  );
}
