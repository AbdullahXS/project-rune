/** How long deleted work can be brought back, in words. */
import { formatDate } from "../ui.tsx";

/** What a dialog says before something is deleted. `days` is what the server keeps; 0 is for ever. */
export const keptFor = (days: number | undefined) =>
  days === undefined
    ? "You can bring it back from Recently deleted."
    : days === 0
      ? "Kept in Recently deleted until you erase it."
      : `Kept for ${days} ${days === 1 ? "day" : "days"} in Recently deleted, then erased.`;

/** What the clients of an organisation lose with it. Nothing to say without working links. */
export const linksStop = (working: number | undefined, forGood: boolean): string => {
  if (!working) return "";
  const links = `${working} client ${working === 1 ? "link stops" : "links stop"} working`;
  return forGood ? `${links} and ${working === 1 ? "its" : "their"} files are gone.` : `${links}.`;
};

/** Review links end with their project; files that were delivered stay available. */
export const reviewLinksStop = (working: number | undefined): string =>
  working ? `${working} review ${working === 1 ? "link stops" : "links stop"} working. ` : "";

const DAY = 86_400_000;

/** The day something goes for good. Nothing is erased before that moment, perhaps a little after. */
export function eraseDay(eraseOn: string | null, now = Date.now()): { day: string; left: string } {
  if (eraseOn === null) return { day: "Kept", left: "" };
  const left = Math.ceil((Date.parse(eraseOn) - now) / DAY);
  return {
    day: formatDate(eraseOn),
    left: left <= 0 ? "Any moment" : left === 1 ? "In 1 day" : `In ${left} days`,
  };
}
