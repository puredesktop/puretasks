import { Inbox, PanelLeftClose, PanelLeftOpen, Search } from 'lucide-react'
import type { TasksSessionState } from '../../hooks/useTasksSession'
import type { TaskViewMode, TasksPlace } from '../../types'
import { boardAgentRefs } from '../../agentRefs'
import { CountBadge, IconBtn, Pill, SearchBox, TopBar, ViewTab, ViewTabs } from './glassStyles'

const VIEWS: Array<{ id: TaskViewMode; label: string }> = [
  { id: 'board', label: 'Board' },
  { id: 'list', label: 'List' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'activity', label: 'Activity' },
  { id: 'rules', label: 'Rules' },
]

export function TasksTopBar({
  session,
  place,
  railOpen,
  onToggleRail,
  boardName,
  onOpenSwitcher,
  onNewTask,
  onOpenIntake,
  intakeCount = 0,
  searchRef,
}: {
  session: TasksSessionState
  place: TasksPlace
  railOpen: boolean
  onToggleRail: () => void
  boardName: string
  onOpenSwitcher: () => void
  onNewTask: () => void
  onOpenIntake?: () => void
  intakeCount?: number
  searchRef: React.RefObject<HTMLInputElement | null>
}): React.ReactElement {
  const onBoard = place === 'board'

  return (
    <TopBar>
      <IconBtn type="button" aria-label={railOpen ? 'Hide sidebar' : 'Show sidebar'} title={railOpen ? 'Hide sidebar' : 'Show sidebar'} aria-expanded={railOpen} aria-controls={railOpen ? 'tasks-rail' : undefined} onClick={onToggleRail} style={{ width: 28, height: 28, flexShrink: 0 }}>
        {railOpen ? <PanelLeftClose size={16} strokeWidth={2} /> : <PanelLeftOpen size={16} strokeWidth={2} />}
      </IconBtn>
      {onBoard ? (
        <>
          <Pill type="button" {...boardAgentRefs({ projectId: session.activeProject.id, name: boardName })} onClick={onOpenSwitcher} style={{ fontWeight: 600 }} title="Open another board">{boardName} <span style={{ color: 'var(--tasks-faint)' }}>▾</span></Pill>
          <ViewTabs role="tablist" aria-label="Views">
            {VIEWS.map(view => (
              <ViewTab key={view.id} role="tab" type="button" aria-selected={session.viewMode === view.id} $on={session.viewMode === view.id} onClick={() => session.setViewMode(view.id)}>
                {view.label}
                {view.id === 'rules' && session.rules.length > 0 ? <CountBadge $tone={session.viewMode === 'rules' ? 'on' : undefined} aria-label={`${session.rules.length} rules`}>{session.rules.length}</CountBadge> : null}
              </ViewTab>
            ))}
          </ViewTabs>
        </>
      ) : (
        <span style={{ fontFamily: 'var(--platform-typography-font-family)', fontSize: 12, color: 'var(--tasks-muted)' }}>across all boards</span>
      )}
      <span style={{ flex: 1 }} />
      {onBoard ? (
        <SearchBox>
          <Search size={14} strokeWidth={2} aria-hidden="true" />
          <input ref={searchRef} aria-label="Search this board" placeholder="Search this board   /" value={session.filters.query} onChange={event => session.setFilters({ ...session.filters, query: event.target.value })} onKeyDown={event => { if (event.key === 'Escape') { session.setFilters({ ...session.filters, query: '' }); event.currentTarget.blur() } }} />
        </SearchBox>
      ) : null}
      {onOpenIntake ? (
        <Pill type="button" $on={place === 'intake'} aria-pressed={place === 'intake'} onClick={onOpenIntake} title={intakeCount > 0 ? `${intakeCount} proposal${intakeCount === 1 ? '' : 's'} waiting in Universal Intake` : 'Open Universal Intake Triage Queue'}>
          <Inbox size={13} strokeWidth={2} aria-hidden="true" />
          Intake
          {intakeCount > 0 ? <CountBadge $tone="alert" aria-label={`${intakeCount} waiting`}>{intakeCount}</CountBadge> : null}
        </Pill>
      ) : null}
      <Pill type="button" $accent onClick={onNewTask}>+ Task <kbd>N</kbd></Pill>
    </TopBar>
  )
}
