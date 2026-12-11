import { Link, useSearchParams } from 'react-router'
import { Muted, ToolPage } from '@/components/tool-page'

/**
 * Shown when an /oauth2/ address reaches the app: the sign-in service (oauth2-proxy) isn't behind
 * this server, so nginx, or the dev server, handed the page over instead. Says why, and where to go.
 */
export default function SignInMissing() {
  const [params] = useSearchParams()
  const rd = params.get('rd')
  // Only a path on this site, never somewhere else.
  const back = rd?.startsWith('/') && !rd.startsWith('//') ? rd : '/'
  return (
    <ToolPage title="Sign-in isn't available here" description="GitHub sign-in runs in a separate service, oauth2-proxy, and this server doesn't have it.">
      <div className="max-w-2xl space-y-3 text-sm">
        <p>
          <span className="font-medium">Running locally with npm run dev?</span> The dev server has no sign-in service. To use online lookups, take{' '}
          <code>ALLOWED_EMAILS</code> out of <code>.env</code> and restart <code>npm run dev:api</code>. To try the real sign-in, use the Docker setup:{' '}
          <code>docker compose --profile sign-in up</code>, as the README&apos;s Sign-in section describes.
        </p>
        <p>
          <span className="font-medium">On a deployed site?</span> The <code>oauth2-proxy</code> container isn&apos;t running, or the web container has no{' '}
          <code>OAUTH2_PROXY_URL</code>.
        </p>
        <Muted>
          <Link to={back} className="underline underline-offset-2 hover:text-foreground">
            Back to where you were
          </Link>
        </Muted>
      </div>
    </ToolPage>
  )
}
