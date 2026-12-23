/** The gradient bar for gradients without a centre of their own, such as those in letters. */
import type { ComponentProps } from "react";
import { GradientBar } from "../colour/GradientBar.tsx";
import "../colour/colour.css";

export const GradientEditor = (props: Omit<ComponentProps<typeof GradientBar>, "centred">) => (
  <GradientBar {...props} centred />
);
