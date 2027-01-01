/** What comes before Rune goes away: the window closes, or an update takes its place. */
type Ready = () => Promise<boolean>;

const LONGEST = 5000;

/** `files` brings the projects up to date that are kept in a file of the person's. */
export function createLeaving(files: () => Promise<unknown>) {
  const asked = new Set<Ready>();
  return {
    /** `ready` saves, and says whether everything is kept. */
    add(ready: Ready): () => void {
      asked.add(ready);
      return () => void asked.delete(ready);
    },
    /** Asks the question when something would be lost. False: the person stays. */
    async may(question: string): Promise<boolean> {
      const kept = await Promise.all([...asked].map((ready) => ready()));
      // An app gets no such event when it ends. A film export or an open photo answers to it.
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      const loses = event.defaultPrevented || kept.includes(false);
      // Tauri's dialog plugin puts an asynchronous function in the place of the browser's.
      if (loses && !(await window.confirm(question))) return false;
      // In time or not: what is left behind is written at the next start.
      const waited = new Promise((done) => setTimeout(done, LONGEST));
      await Promise.race([files(), waited]).catch(() => {});
      return true;
    },
  };
}
