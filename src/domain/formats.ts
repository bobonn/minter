import { own } from './own.ts'

/** Common formats of JSON Schema: what a value of one is, and how one is written. */
export const FORMATS: Record<string, { what: string, written?: string }> = {
  date: { what: 'a date', written: 'YYYY-MM-DD' },
  time: { what: 'a time', written: 'HH:MM:SS and a time zone, such as 10:00:00Z' },
  'date-time': { what: 'a date and time', written: 'YYYY-MM-DDTHH:MM:SSZ' },
  'iso-time': { what: 'a time', written: 'HH:MM:SS' },
  'iso-date-time': { what: 'a date and time', written: 'YYYY-MM-DDTHH:MM:SS' },
  email: { what: 'an email address' },
  uri: { what: 'a URI', written: 'https://example.com, with its scheme' },
  url: { what: 'a URL', written: 'https://example.com, with its scheme' },
  uuid: { what: 'a uuid' }
}

/** A format as help names it: its name, and how a value is written when there is a common way. */
export const formatNote = (format: string): string => {
  const written = own(FORMATS, format)?.written
  return written ? `${format}: ${written}` : format
}
