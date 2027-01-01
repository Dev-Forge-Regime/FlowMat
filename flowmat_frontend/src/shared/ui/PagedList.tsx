import { useEffect, useState } from 'react'
import { t } from '../i18n/t'

/** Text typed into a search box: `text` follows once typing pauses, instead of on every key. `start` is there from the beginning. */
export function useSearchText(start = '') {
  const [input, setInput] = useState(start)
  const [text, setText] = useState(start.trim())
  useEffect(() => {
    const timer = setTimeout(() => setText(input.trim()), 300)
    return () => clearTimeout(timer)
  }, [input])
  return { input, setInput, text, clear: () => { setInput(''); setText('') } }
}

/** Searches by itself; Enter, which a scanner sends too, does not send the form the box may stand in. */
export function SearchBox({ label, placeholder, search }: { label: string; placeholder: string; search: ReturnType<typeof useSearchText> }) {
  return <label className="ui-caption ui-nowrap-text">{t('Search')}{' '}
    <input type="search" aria-label={label} value={search.input} placeholder={placeholder} onChange={(event) => search.setInput(event.target.value)}
      onKeyDown={(event) => { if (event.key === 'Enter') event.preventDefault() }} />
  </label>
}

/** Under a list read a page at a time (docs/architecture/adr/ADR-103-list-paging.md): says that there is more, and loads it. */
export function MoreRows({ query, shown, oldestFirst }: {
  query: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
  shown: number
  /** The list starts with the oldest, so what is not loaded is newer. */
  oldestFirst?: boolean
}) {
  if (!query.hasNextPage) return null
  return <p className="ui-caption">
    {t(oldestFirst ? 'The oldest {count} are shown; there are more.' : 'The newest {count} are shown; there are more.', { count: shown })}{' '}
    <button type="button" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
      {query.isFetchingNextPage ? t('Loading...') : t('Show more')}
    </button>
  </p>
}
