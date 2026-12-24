import { useLayoutEffect, useRef } from "react";

/** Says a slider's value in words. The slider writes its plain number as it draws, so the words
    are put back after every drawing. */
export function useSpoken(words: string) {
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    input.current?.setAttribute("aria-valuetext", words);
  });
  return input;
}
