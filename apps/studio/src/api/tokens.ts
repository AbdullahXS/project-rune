/**
 * How this client proves who it is. The browser uses HttpOnly cookies the page cannot read (plus a
 * CSRF header). A desktop build supplies its own strategy that keeps bearer tokens in the operating
 * system's credential store; nothing else in the app knows the difference.
 */
export interface IssuedTokens {
  access_token?: string | null;
  refresh_token?: string | null;
}

export interface TokenStrategy {
  /** Sent to the sign-in endpoints so the server knows whether to set cookies or return tokens. */
  readonly client: "web" | "desktop";
  readonly credentials: RequestCredentials;
  /** Headers that authenticate a request with this method. */
  headers(method: string): Promise<Record<string, string>>;
  /** Body of `/auth/refresh` and `/auth/logout`; undefined sends none. */
  refreshBody(): Promise<{ client: "web" | "desktop"; refresh_token?: string } | undefined>;
  /** Whether another tab got new tokens after this moment, so that asking again is enough. */
  renewedSince?(moment: number): boolean;
  /** Keeps the tokens of a successful sign-in or refresh. */
  accept(issued: IssuedTokens): Promise<void>;
  clear(): Promise<void>;
}

export const CSRF_HEADER = "X-Rune-CSRF";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/** All tabs share the cookies. When they were renewed is kept beside them; the tokens never are. */
const RENEWED = "rune.session-renewed";

export const cookieTokens: TokenStrategy = {
  client: "web",
  credentials: "include",
  headers: async (method): Promise<Record<string, string>> =>
    SAFE_METHODS.has(method.toUpperCase()) ? {} : { [CSRF_HEADER]: "1" },
  refreshBody: async () => undefined,
  renewedSince: (moment) => {
    try {
      return Number(localStorage.getItem(RENEWED)) > moment;
    } catch {
      return false; // no storage: this tab asks for itself
    }
  },
  accept: async () => {
    try {
      localStorage.setItem(RENEWED, String(Date.now()));
    } catch {
      // The same.
    }
  },
  clear: async () => {},
};
