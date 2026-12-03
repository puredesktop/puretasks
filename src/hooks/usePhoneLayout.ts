import { useEffect, useState } from 'react'
import { isEmbedMobile, PHONE_MEDIA_QUERY } from '../lib/embedMode'

function phoneWidth(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(PHONE_MEDIA_QUERY).matches
}

/**
 * The phone layout: one compact bar, one column at a time, 44px touch targets. On when the URL carries the
 * `?embed=mobile` contract or the window is 640px or narrower, and it follows the window as it resizes.
 */
export function usePhoneLayout(): boolean {
  const [embed] = useState(() => isEmbedMobile())
  const [narrow, setNarrow] = useState(phoneWidth)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(PHONE_MEDIA_QUERY)
    const change = (): void => setNarrow(query.matches)
    change()
    query.addEventListener?.('change', change)
    return () => query.removeEventListener?.('change', change)
  }, [])
  return embed || narrow
}
