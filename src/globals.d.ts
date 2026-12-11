// Set by vite.config.ts (define) at build time.
interface ImportMetaEnv {
  /** The release this build is: "1.6.1" for a tagged release, "edge" for main, "dev" locally. */
  readonly APP_VERSION: string
  /** The commit it was built from, 7 characters; empty for a local build. */
  readonly APP_COMMIT: string
}
