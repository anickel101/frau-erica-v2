import { Link, useLocation } from 'react-router-dom'
import { linkButtonClassName } from '../utils/formStyles'
import { loginHref } from '../utils/loginReturn'

// The "Log in" button on a members-only page. It carries the page the
// reader asked for, so logging in brings them back to it -- a shared
// link to one photograph in a pop-up used to end on the reader's own
// family page instead.
export default function LoginLink() {
  const { pathname, search } = useLocation()
  return (
    <Link to={loginHref(pathname + search)} className={linkButtonClassName}>
      Log in
    </Link>
  )
}
