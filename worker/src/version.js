// Bump this constant on every release so /api/health can detect a frontend/backend mismatch.
// Deploy may override it with the BUILD_VERSION env var (for example the git sha).
export const BUILD_VERSION = "2026-12-31.9";
