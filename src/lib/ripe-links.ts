/**
 * Links to RIPE NCC's own pages for a prefix, address or AS. Plain links:
 * nothing is sent unless the user opens one.
 *
 * RIPEstat covers every region. The RIPE Database only holds the records of
 * resources RIPE NCC handed out, so it is offered only for those.
 */

export const ripestatHref = (resource: string) => `https://stat.ripe.net/resource/${resource}`

export const ripeDbHref = (query: string) => `https://apps.db.ripe.net/db-web-ui/query?${new URLSearchParams({ searchtext: query }).toString()}`

/** Whether an RDAP answer came from RIPE NCC's registry, so the RIPE Database holds the address's records. */
export const fromRipeRdap = (source: string | undefined) => !!source && /(^|\.)ripe\.net$/i.test(source)
