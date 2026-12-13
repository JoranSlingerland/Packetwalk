import { rfcHref, splitRfcs } from '@/lib/rfc-links'

/** Text with every "RFC n" in it linked to the RFC Editor. */
export function RfcText({ text }: { text: string }) {
  return (
    <>
      {splitRfcs(text).map((p, i) =>
        typeof p === 'string' ? (
          p
        ) : (
          <a key={i} href={rfcHref(p.rfc)} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
            {p.text}
          </a>
        ),
      )}
    </>
  )
}
