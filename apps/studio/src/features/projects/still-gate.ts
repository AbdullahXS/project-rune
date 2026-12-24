/** Lets something more important go before the pictures of films, such as opening a new project. */
let gate: Promise<void> = Promise.resolve();
let release = () => {};

/** No more pictures are begun until `resumeStills`. */
export function holdStills() {
  release();
  gate = new Promise((resolve) => {
    release = resolve;
  });
}

export const resumeStills = () => release();

/** Resolves when a picture may be drawn. The window gets a turn first: a click may be waiting. */
export async function turnForStill() {
  await new Promise((resolve) => setTimeout(resolve, 16));
  await gate;
}
