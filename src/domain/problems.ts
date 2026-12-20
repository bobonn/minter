/**
 * Several things wrong at once: `about` says with what, and each of `problems` is a line a person
 * reads. The message holds both, so the error reads whole wherever it is printed; a caller that
 * lays them out, as a list or as JSON, takes them apart.
 */
export class Problems extends Error {
  readonly about: string
  readonly problems: string[]

  constructor (about: string, problems: string[]) {
    super(`${about}:\n  ${problems.join('\n  ')}`)
    this.about = about
    this.problems = problems
  }
}
