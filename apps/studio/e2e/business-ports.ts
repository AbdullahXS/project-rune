/**
 * Where the business tests run. Another RUNE_E2E_PORT moves all three together, so that two
 * worktrees do not meet: 8031 is the backend, 5195 the app and 8040 the published sites.
 */
const PORT = Number(process.env.RUNE_E2E_PORT) || 8031;

export const BACKEND_PORT = PORT;
export const APP_PORT = PORT - 8031 + 5195;
export const SITES = `http://sites.localhost:${PORT + 9}`;
