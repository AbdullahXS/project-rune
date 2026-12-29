import { useEffect } from "react";
import { MyAssets } from "./MyAssets.tsx";

export default function Screen() {
  useEffect(() => {
    document.title = "My assets · Rune";
    return () => {
      document.title = "Rune";
    };
  }, []);
  return <MyAssets />;
}
