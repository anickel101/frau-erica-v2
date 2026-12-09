// Where to go after logging in. A members-only page sends a visitor to
// /login?next=<the page>, and the login form returns them there -- so a
// link to one photograph in someone's pop-up survives the login it
// prompts, instead of landing on the reader's own family page.

export function loginHref(path: string): string {
  return path === '/' ? '/login' : `/login?next=${encodeURIComponent(path)}`
}

// Only a path on this site: it must start with one slash. "//evil.com"
// and "https://evil.com" would make the login page an open redirect, and
// a "next" that is the login page itself would loop. Anything else goes
// home, as login always did.
export function safeReturnPath(next: string | null): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/'
  }
  if (next === '/login' || next.startsWith('/login?') || next.startsWith('/login/'))
    return '/'
  return next
}
