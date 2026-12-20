/** Everything the outside world provides. Tests hand in their own. */
export interface FileSystem {
  exists (path: string): boolean
  /** The text of a regular file; anything else, such as a device or a pipe behind a link, is refused. */
  read (path: string): string
  write (path: string, text: string): void
  mkdir (path: string): void
  list (dir: string): Array<{ name: string, directory: boolean }>
  /** Whether `path` is a folder, or a link to one. */
  folder (path: string): boolean
  /** The path with every link in it followed: the same folder reached two ways gives the same answer. */
  real (path: string): string
  /**
   * Where a symbolic link at `path` points, as an absolute path; nothing when `path` itself is not
   * one. The others follow links, as the disk does, and `write` writes into what a link points to.
   */
  link (path: string): string | undefined
}

export interface Clock {
  now (): Date
}

export interface Ids {
  uuid (): string
}

export interface Deps {
  fs: FileSystem
  clock: Clock
  ids: Ids
  cwd: string
  /** Home directory, where a user-wide config may live. */
  home: string
  env: Record<string, string | undefined>
  /** Reads the body from standard input; empty when there is none. */
  readStdin: () => Promise<string>
  /** Path of the metaschema shipped with the CLI. */
  metaschema: string
  /** Path of the skill shipped with the CLI. */
  skill: string
  /** Version of minter itself, as its package.json gives it. */
  version: string
  /** Config named on the command line, if any. */
  config?: string
}
