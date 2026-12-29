/** The smallest valid module: a name and a version, and nothing in it. */
const EMPTY = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);

let answer: boolean | undefined;

/**
 * Whether this copy of Rune may run compiled helpers (WebAssembly). The content policy of the Windows
 * app and of a hosted Studio decides (ADR-0026), so it is asked and not read from a setting. What needs
 * them is not offered where they cannot run: cutting and joining bodies, falling bodies, AI on this PC.
 */
export function canCompile(): boolean {
  if (answer === undefined) {
    try {
      answer = new WebAssembly.Module(EMPTY) instanceof WebAssembly.Module;
    } catch {
      answer = false;
    }
  }
  return answer;
}
