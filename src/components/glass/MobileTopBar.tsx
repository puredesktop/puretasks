import { useState } from 'react'
import { ChevronDown, PanelLeftClose, PanelLeftOpen, Plus, Search, X } from 'lucide-react'
import type { TasksSessionState } from '../../hooks/useTasksSession'
import type { TaskViewMode, TasksPlace } from '../../types'
import { boardAgentRefs } from '../../agentRefs'
import { IconBtn, MobileBar, Pill } from './glassStyles'

const VIEWS: Array<{ id: TaskViewMode; label: string }> = [
  { id: 'board', label: 'Board' },
  { id: 'list', label: 'List' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'activity', label: 'Activity' },
  { id: 'rules', label: 'Rules' },
]

const PLACE_NAMES: Partial<Record<TasksPlace, string>> = { intake: 'Intake', myDay: 'Today', upcoming: 'Upcoming', review: 'Review', boards: 'All boards' }

/**
 * The phone's single bar, at most 48px: sidebar, the board name (search takes its place while open), the view, search, and
 * a new task. Everything the desktop top bar did that a phone needs, in one line. Under ?embed=mobile it is the only bar
 * (the host supplies the assistant); in a desktop window narrowed to phone width the frame header stays above it, so the
 * assistant and document controls it carries are never stranded.
 */
export function MobileTopBar({
  session,
  place,
  railOpen,
  onToggleRail,
  boardName,
  onOpenSwitcher,
  onNewTask,
  searchRef,
}: {
  session: TasksSessionState
  place: TasksPlace
  railOpen: boolean
  onToggleRail: () => void
  boardName: string
  onOpenSwitcher: () => void
  onNewTask: () => void
  searchRef: React.RefObject<HTMLInputElement | null>
}): React.ReactElement {
  const onBoard = place === 'board'
  const [searching, setSearching] = useState(() => Boolean(session.filters.query))
  const closeSearch = (): void => { session.setFilters({ ...session.filters, query: '' }); setSearching(false) }

  return (
    <MobileBar data-mobile-bar="">
      <IconBtn type="button" aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={railOpen} aria-controls={railOpen ? 'tasks-rail' : undefined} onClick={onToggleRail}>
        {railOpen ? <PanelLeftClose size={18} strokeWidth={2} /> : <PanelLeftOpen size={18} strokeWidth={2} />}
      </IconBtn>
      {onBoard && searching ? (
        <label className="search">
          <Search size={16} strokeWidth={2} aria-hidden="true" />
          <input
            ref={searchRef}
            autoFocus
            type="search"
            aria-label="Search this board"
            placeholder="Search this board"
            value={session.filters.query}
            onChange={event => session.setFilters({ ...session.filters, query: event.target.value })}
            onKeyDown={event => { if (event.key === 'Escape') closeSearch() }}
          />
        </label>
      ) : onBoard ? (
        <Pill type="button" className="board" title="Open another board" onClick={onOpenSwitcher} {...boardAgentRefs({ projectId: session.activeProject.id, name: boardName })}>
          <span className="name">{boardName}</span>
          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" style={{ flexShrink: 0, opacity: 0.7 }} />
        </Pill>
      ) : (
        <Pill type="button" className="board" onClick={onToggleRail}><span className="name">{PLACE_NAMES[place] ?? 'Tasks'}</span></Pill>
      )}
      {onBoard && !searching ? (
        <select aria-label="View" value={session.viewMode} onChange={event => session.setViewMode(event.target.value as TaskViewMode)}>
          {VIEWS.map(view => <option key={view.id} value={view.id}>{view.label}</option>)}
        </select>
      ) : null}
      {onBoard ? (
        <IconBtn type="button" aria-label={searching ? 'Close search' : 'Search this board'} onClick={() => (searching ? closeSearch() : setSearching(true))}>
          {searching ? <X size={18} strokeWidth={2} /> : <Search size={18} strokeWidth={2} />}
        </IconBtn>
      ) : null}
      <IconBtn type="button" aria-label="New task" title="New task" onClick={onNewTask} style={{ color: 'var(--p-text)' }}>
        <Plus size={20} strokeWidth={2.25} />
      </IconBtn>
    </MobileBar>
  )
}
