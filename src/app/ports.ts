/** Everything the outside world provides. Tests hand in their own. */
export interface FileSystem {
  exists (path: string): boolean
  read (path: string): string
  write (path: string, text: string): void
  mkdir (path: string): void
  list (dir: string): Array<{ name: string, directory: boolean }>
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
  /** Config named on the command line, if any. */
  config?: string
}
