/** Words that only mean something with a server. The tests look for them on every screen. */
export const SERVER_WORDS =
  /\b(?:(?<!web )servers?|cloud|organisations?|sign(?:ed|ing|s)? (?:you )?in|(?<!Windows )accounts?|(?:un)?publish(?:e[ds]|ing)?|your team|colleagues?|sync(?:ed|s|ing)?|share links?|client links?)\b/i;
