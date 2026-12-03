import type { BoardIndexEntry } from '../../hooks/useBoardsIndex'
import type { TasksPlace } from '../../types'
import { boardAgentRefs } from '../../agentRefs'
import { hueOf } from './cardBits'
import { CountBadge, Rail, RailDot, RailGroup, RailRow } from './glassStyles'

export function TasksRail({
  place,
  boards,
  openPath,
  counts,
  onPlace,
  onOpenBoard,
}: {
  place: TasksPlace
  boards: BoardIndexEntry[]
  openPath: string | null
  counts: { intake: number; myDay: number; upcoming: number; review: number }
  onPlace: (place: TasksPlace) => void
  onOpenBoard: (path: string) => void
}): React.ReactElement {
  return (
    <Rail id="tasks-rail" aria-label="Boards and places">
      <RailRow type="button" $on={place === 'intake'} aria-current={place === 'intake' ? 'page' : undefined} onClick={() => onPlace('intake')} title={counts.intake ? `${counts.intake} proposal${counts.intake === 1 ? '' : 's'} waiting for triage` : 'Intake is clear'}>
        <RailDot $color="var(--p-made-by-ai-text)" /><span className="name">Intake</span>
        {/* Waiting proposals are work for you: an amber badge, not a faint number. */}
        {counts.intake > 0 ? <CountBadge $tone="alert" aria-label={`${counts.intake} waiting`}>{counts.intake}</CountBadge> : <small>0</small>}
      </RailRow>
      <RailRow type="button" $on={place === 'myDay'} onClick={() => onPlace('myDay')}><RailDot /><span className="name">Today</span><small>{counts.myDay}</small></RailRow>
      <RailRow type="button" $on={place === 'upcoming'} onClick={() => onPlace('upcoming')}><RailDot $color="var(--pure-attention)" /><span className="name">Upcoming</span><small>{counts.upcoming}</small></RailRow>
      <RailRow type="button" $on={place === 'review'} onClick={() => onPlace('review')}><RailDot $color="var(--pure-success)" /><span className="name">Review</span><small>{counts.review}</small></RailRow>
      <RailGroup>Boards</RailGroup>
      {boards.map(board => {
        const open = board.store ? board.store.tasks.filter(task => !task.archivedAt && !board.store!.columns?.find(column => column.id === task.status)?.done).length : null
        return (
          <RailRow key={board.path} {...boardAgentRefs({ path: board.path, name: board.name })} type="button" $on={place === 'board' && board.path === openPath} onClick={() => onOpenBoard(board.path)} title={board.path}>
            <RailDot $color={`oklch(0.55 0.12 ${hueOf(board.name)})`} /><span className="name">{board.name}{board.isDraft ? ' · draft' : ''}</span>{open !== null ? <small>{open}</small> : null}
          </RailRow>
        )
      })}
      <RailRow type="button" $on={place === 'boards'} onClick={() => onPlace('boards')} style={{ color: 'var(--tasks-muted)' }}><span className="name">All boards →</span></RailRow>
    </Rail>
  )
}
