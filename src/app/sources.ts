import type { Sources } from '../domain/template.ts'
import { formatDate } from '../domain/template.ts'
import type { Deps } from './ports.ts'

/** The sources a template may read, each one backed by a port. */
export function sourcesFor (deps: Deps): Sources {
  return {
    now: (format) => formatDate(deps.clock.now(), format),
    uuid: () => deps.ids.uuid()
  }
}
