/**
 * The shared `?embed=mobile` contract: PureMobile (and any phone host) loads an app with one of
 *   ?embed=mobile · ?embed=mobile=1 · ?embed=1&mobile=1
 * and the app answers with one compact bar and a single-column, touch-sized layout, so nothing stacks chrome on chrome.
 */

/** Phone width: at or below this the board is one column with a lane switcher. Mirrors `phoneMedia`. */
export const PHONE_MAX_WIDTH = 640
export const PHONE_MEDIA_QUERY = `(max-width: ${PHONE_MAX_WIDTH}px)`

/** True when the query string asks for the mobile embed. Accepts a search string or URLSearchParams. */
export function isEmbedMobile(search: string | URLSearchParams = typeof window === 'undefined' ? '' : window.location.search): boolean {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search
  const embed = params.get('embed')
  return embed === 'mobile' || embed === 'mobile=1' || (embed === '1' && params.get('mobile') === '1')
}

/**
 * Marks the document (and optionally a root element) `data-embed="mobile"` when the URL asks for it, so CSS can act
 * before React renders. Returns whether it applied.
 */
export function applyEmbedMobileAttribute(
  search: string | URLSearchParams = typeof window === 'undefined' ? '' : window.location.search,
  ...elements: Array<HTMLElement | null | undefined>
): boolean {
  if (typeof document === 'undefined') return false
  const on = isEmbedMobile(search)
  for (const element of [document.documentElement, ...elements]) {
    if (!element) continue
    if (on) element.setAttribute('data-embed', 'mobile')
    else if (element.getAttribute('data-embed') === 'mobile') element.removeAttribute('data-embed')
  }
  return on
}
