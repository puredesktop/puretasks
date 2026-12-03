import { css, styled } from 'styled-components'
import { primaryLook, quiet, quietLabel, statusLabel } from '../../ui/styles'

/** A phone-width window or a touch screen: every control is at least 44px to the finger. Desktop (769px up, a mouse) stays compact. */
export const touchMedia = '@media (max-width: 768px), (pointer: coarse)'
/** A phone-width window: rows wrap into balanced lines and nothing runs off the right edge. */
export const narrowMedia = '@media (max-width: 768px)'
/** A phone (640px and under): one compact bar, one column at a time. `[data-phone]` carries the same for ?embed=mobile. */
export const phoneMedia = '@media (max-width: 640px)'

/** What a phone gets on every control, whether by width or by ?embed=mobile: 44px to the finger, 16px type in fields. */
const phoneShell = css`
  overflow-x: clip;
  button,
  select,
  [role='tab'],
  [role='menuitem'] { min-height: 44px; }
  button { min-width: 44px; }
  input:not([type='checkbox']):not([type='radio']),
  select,
  textarea { font-size: 16px; }
  input[type='checkbox'],
  input[type='radio'] { width: 20px; height: 20px; }
  /* A checkbox's own label is the target: 44px square around the box. */
  label:has(> input[type='checkbox']) { min-width: 44px; min-height: 44px; box-sizing: border-box; }
`

/**
 * The glass look: frosted panels on the desk, near-solid cards so text stays
 * crisp. Every value is the shell's: the glass (`--glass-*`), the chrome
 * (`--pure-chrome-*`) and the semantic ramp (`--pure-success-*` and kin),
 * so a panel here frosts like a panel anywhere, in both themes.
 */
export const GlassShell = styled.div`
  --tasks-acc: var(--pure-chrome-accent);
  --tasks-acc-ink: color-mix(in oklab, var(--tasks-acc) 70%, var(--tasks-ink));
  --tasks-panel: var(--glass-panel);
  --tasks-panel-strong: var(--glass-panel-strong);
  --tasks-card: var(--glass-card);
  --tasks-edge: var(--glass-edge);
  --tasks-edge-strong: var(--glass-edge-strong);
  --tasks-line: var(--glass-line);
  --tasks-well: var(--glass-well);
  --tasks-popover: var(--glass-popover);
  --tasks-blur: var(--glass-blur);
  --tasks-ink: var(--platform-colors-text);
  --tasks-muted: var(--pure-chrome-muted);
  --tasks-faint: var(--platform-colors-text-disabled);
  --tasks-mono: var(--platform-typography-font-family-mono);
  --tasks-ok-bg: var(--pure-success-muted); --tasks-ok-ink: var(--pure-success-text);
  --tasks-warn-bg: var(--pure-attention-muted); --tasks-warn-ink: var(--pure-attention-text);
  --tasks-bad-bg: var(--pure-danger-muted); --tasks-bad-ink: var(--pure-danger-text);
  --tasks-info-bg: var(--pure-info-muted); --tasks-info-ink: var(--pure-info-text);
  --tasks-ai-bg: color-mix(in srgb, var(--tasks-acc) 14%, var(--pure-chrome-paper)); --tasks-ai-ink: var(--tasks-acc-ink);

  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--tasks-ink);
  font-family: var(--platform-typography-font-family);

  /* Solid: the same tokens, flat values. Paper panels on the platform ground,
     hairline edges, no blur; nothing shows through. */
  &[data-appearance='solid'],
  :root[data-platform-theme='dark'] &[data-appearance='solid'] {
    --tasks-panel: var(--platform-colors-surface);
    --tasks-panel-strong: var(--pure-chrome-paper);
    --tasks-card: var(--pure-chrome-paper);
    --tasks-edge: var(--pure-chrome-line);
    --tasks-edge-strong: var(--platform-colors-border-strong);
    --tasks-line: var(--pure-chrome-line);
    --tasks-well: var(--pure-chrome-well);
    --tasks-popover: var(--pure-chrome-paper);
    --tasks-blur: none;
    background: var(--platform-colors-bg);
  }

  ${phoneMedia} { ${phoneShell} }
  &[data-phone] { ${phoneShell} }
`

/**
 * The phone's one bar (48px): sidebar, the board (or search in its place), the view, search, add. It replaces the frame's
 * header and the desktop top bar, so a phone host such as PureMobile never stacks bar on bar.
 */
export const MobileBar = styled.header`
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  box-sizing: border-box;
  height: 48px;
  max-height: 48px;
  min-width: 0;
  padding: 0 2px;
  border-bottom: 1px solid var(--tasks-edge);
  background: var(--tasks-panel);
  color: var(--tasks-ink);
  overflow: hidden;

  .board {
    flex: 1 1 auto;
    min-width: 0;
    justify-content: flex-start;
    gap: 4px;
    padding: 0 8px;
    border: 0;
    box-shadow: none;
    background: transparent;
    font-size: 15px;
    font-weight: 600;
    span.name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  }
  select {
    flex: 0 0 auto;
    max-width: 104px;
    height: 44px;
    padding: 0 6px;
    border: 1px solid var(--tasks-line);
    border-radius: var(--pure-chrome-radius, 3px);
    background: var(--tasks-panel-strong);
    color: var(--tasks-ink);
    font: 500 16px var(--platform-typography-font-family);
  }
  label.search {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 40px;
    padding: 0 8px;
    border: 1px solid var(--tasks-acc);
    border-radius: var(--pure-chrome-radius, 3px);
    background: var(--tasks-panel-strong);
    color: var(--tasks-muted);
    input { flex: 1 1 auto; min-width: 0; border: 0; outline: none; background: transparent; color: var(--tasks-ink); font: 16px var(--platform-typography-font-family); }
  }
  > button { flex-shrink: 0; }
`

/** The lanes as one strip of pills, scrolling sideways inside itself; the active one never changes weight, so nothing jumps. */
export const LaneStrip = styled.div`
  display: flex;
  flex-shrink: 0;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  padding: 2px 0;
  &::-webkit-scrollbar { display: none; }
`

export const LaneTab = styled.button<{ $on?: boolean }>`
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  min-height: 44px;
  min-width: 44px;
  padding: 0 14px;
  border: 1px solid ${({ $on }) => ($on ? 'var(--p-text)' : 'var(--n-line)')};
  border-radius: 999px;
  background: ${({ $on }) => ($on ? 'var(--p-chosen)' : 'var(--n-sheet)')};
  box-shadow: ${({ $on }) => ($on ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $on }) => ($on ? 'var(--n-ink)' : 'var(--n-soft)')};
  /* One weight on and off: the selected look is colour and edge, never bolder type. */
  font: 600 14px var(--platform-typography-font-family);
  white-space: nowrap;
  cursor: pointer;
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: 2px; }
`

export const LaneCount = styled.span<{ $on?: boolean }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 20px;
  height: 20px;
  padding: 0 6px;
  box-sizing: border-box;
  border-radius: 999px;
  background: ${({ $on }) => ($on ? 'var(--p-text)' : 'var(--n-hover)')};
  color: ${({ $on }) => ($on ? 'var(--p-on-text)' : 'var(--n-soft)')};
  font: 600 12px var(--platform-typography-font-family);
  font-variant-numeric: tabular-nums;
`

/** Always there above the open lane: type, Enter or Add, and the card lands in that lane. */
export const MobileQuickAdd = styled.form`
  display: flex;
  flex-shrink: 0;
  gap: 6px;
  min-width: 0;
  input {
    flex: 1 1 auto;
    min-width: 0;
    box-sizing: border-box;
    height: 44px;
    padding: 0 12px;
    border: 1px solid var(--tasks-line);
    border-radius: var(--pure-chrome-radius, 3px);
    background: var(--tasks-card);
    color: var(--tasks-ink);
    font: 16px var(--platform-typography-font-family);
    outline: none;
  }
  input:focus { border-color: var(--tasks-acc); }
  button {
    ${quiet}
    ${primaryLook}
    flex: 0 0 auto;
    height: 44px;
    min-width: 44px;
    padding: 0 14px;
    font-size: 15px;
  }
`

/** One lane, full width, scrolling down its own cards. */
export const PhoneLane = styled.div`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  padding: 0 0 12px;
  > section { width: 100%; flex-shrink: 1; min-height: 0; }
`

export const TopBar = styled.div`
  /* Above the body: the bar's own frost makes a stacking context, and its
     popovers must paint over the frosted panels below. */
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  height: 48px;
  padding: 0 14px;
  border-bottom: 1px solid var(--tasks-edge);
  background: var(--tasks-panel);
  backdrop-filter: var(--tasks-blur);
  -webkit-backdrop-filter: var(--tasks-blur);
  @media (max-width: 1000px) { flex-wrap: wrap; height: auto; min-height: 48px; padding: 8px 14px; }
`

/** Every button in the bar: raised and pressed. The main one ($accent) is Tasks' colour, solid; one that is on is pressed grey. */
export const Pill = styled.button<{ $on?: boolean; $accent?: boolean; $quiet?: boolean }>`
  ${quiet}
  ${({ $accent }) => ($accent ? primaryLook : '')}
  ${({ $on }) => ($on ? css`
    background: var(--n-selected);
    box-shadow: inset 0 1px 2px rgb(0 0 0 / 0.12);
  ` : '')}
  kbd { font-family: var(--platform-typography-font-family); font-size: 10.5px; opacity: 0.75; }
  ${touchMedia} { min-height: 44px; min-width: 44px; padding: 0 12px; }
`

/** The views are tabs; the open one has the shared selected look (hairline round a faint ground). Never an under-bar. */
export const ViewTabs = styled.div`
  display: flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  flex-shrink: 0;
  overflow-x: auto;
`

export const ViewTab = styled.button<{ $on?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  height: 28px;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: ${({ $on }) => ($on ? 'var(--p-chosen)' : 'transparent')};
  box-shadow: ${({ $on }) => ($on ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $on }) => ($on ? 'var(--n-ink)' : 'var(--n-soft)')};
  font: 600 13px var(--platform-typography-font-family);
  cursor: pointer;
  &:hover { color: var(--n-ink); }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }
  ${touchMedia} { flex-shrink: 0; min-height: 44px; min-width: 44px; padding: 0 12px; }
`

export const SearchBox = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  width: 260px;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid var(--tasks-line);
  background: var(--tasks-panel-strong);
  color: var(--tasks-muted);
  font-size: 13px;
  input {
    flex: 1 1 auto;
    min-width: 0;
    border: 0;
    background: transparent;
    outline: none;
    font: inherit;
    color: var(--tasks-ink);
  }
  &:focus-within { border-color: var(--tasks-acc); }
  ${touchMedia} { min-height: 44px; }
  ${narrowMedia} { flex: 1 1 200px; width: auto; min-width: 0; }
`

export const Body = styled.div`
  display: flex;
  flex: 1 1 auto;
  min-height: 0;
  @media (max-width: 600px) { flex-direction: column; }
`

export const Rail = styled.nav`
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex-shrink: 0;
  width: 208px;
  box-sizing: border-box;
  padding: 12px 10px;
  overflow: auto;
  /* A hairline between the pane and the board. */
  border-right: 1px solid var(--tasks-edge);
  @media (max-width: 600px) {
    flex-direction: row;
    width: 100%;
    padding: 6px 10px;
    border-right: 0;
    border-bottom: 1px solid var(--tasks-edge);
  }
`

export const RailRow = styled.button<{ $on?: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: ${({ $on }) => ($on ? 'var(--p-chosen)' : 'transparent')};
  color: var(--tasks-ink);
  /* One weight on and off: the selected look is the chosen ground and edge, never bolder type, so the rail never jumps. */
  font: 500 13px var(--platform-typography-font-family);
  text-align: left;
  cursor: pointer;
  box-shadow: ${({ $on }) => ($on ? 'var(--p-chosen-edge)' : 'none')};
  &:hover { background: ${({ $on }) => ($on ? 'var(--p-chosen)' : 'var(--n-hover)')}; }
  &:focus-visible { outline: 2px solid var(--tasks-acc); outline-offset: 1px; }
  span.name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { font-size: 11px; color: var(--tasks-faint); font-variant-numeric: tabular-nums; }
  @media (max-width: 600px) { flex-shrink: 0; max-width: 180px; }
`

/**
 * A count beside a name. Quiet grey by default; amber ($tone="alert") when the count is work waiting on you, so the badge says
 * "act here"; Tasks' colour when its row or tab is the open one. Tabular figures and a fixed floor, so a count changing never
 * moves the words beside it.
 */
export const CountBadge = styled.span<{ $tone?: 'alert' | 'on' }>`
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 2px;
  border: 1px solid ${({ $tone }) => ($tone === 'alert' ? 'var(--b-amber)' : $tone === 'on' ? 'var(--p-text)' : 'var(--n-line)')};
  background: ${({ $tone }) => ($tone === 'alert' ? 'var(--b-amber)' : $tone === 'on' ? 'var(--p-text)' : 'var(--n-hover)')};
  color: ${({ $tone }) => ($tone === 'alert' ? 'var(--b-on-amber)' : $tone === 'on' ? 'var(--p-on-text)' : 'var(--n-soft)')};
  font: 600 11px/1 var(--platform-typography-font-family);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
`

/**
 * A segmented switch (capture mode, builder mode): square throughout, so the chosen segment's edge runs corner to corner with
 * nothing rounding it off. One weight on and off.
 */
export const SegmentGroup = styled.div`
  display: inline-flex;
  flex: none;
  max-width: 100%;
  border: 1px solid var(--n-line);
  border-radius: 0;
  background: var(--n-sheet);
`

export const SegmentTab = styled.button<{ $active?: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding: 0 10px;
  border: 0;
  border-radius: 0;
  background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'transparent')};
  box-shadow: ${({ $active }) => ($active ? 'var(--p-chosen-edge)' : 'none')};
  color: ${({ $active }) => ($active ? 'var(--n-ink)' : 'var(--n-soft)')};
  font: 600 12.5px var(--platform-typography-font-family);
  white-space: nowrap;
  cursor: pointer;
  & + & { border-left: 1px solid var(--n-fence); }
  &:hover { color: var(--n-ink); background: ${({ $active }) => ($active ? 'var(--p-chosen)' : 'var(--n-hover)')}; }
  &:focus-visible { outline: 2px solid var(--p-text); outline-offset: -2px; }
  svg { flex: none; }
`

/** A field that always shows its edge (capture, rule sentence): white sheet, hairline, Tasks' colour when focused. */
export const BoxedInput = styled.input`
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  height: 30px;
  padding: 0 10px;
  border: 1px solid var(--n-line);
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--n-sheet);
  color: var(--n-ink);
  font: 13px var(--platform-typography-font-family);
  outline: none;
  &::placeholder { color: var(--n-faint); }
  &:hover:not(:disabled) { border-color: var(--n-strong); }
  &:focus { border-color: var(--p-text); box-shadow: inset 0 0 0 1px var(--p-text); }
  &:disabled { background: var(--n-panel); color: var(--n-faint); }
  ${touchMedia} { min-height: 44px; }
`

/** A native select in the Phase 11 panels: the same edge and type as BoxedInput. */
export const BoxedSelect = css`
  box-sizing: border-box;
  max-width: 100%;
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--n-line);
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--n-sheet);
  color: var(--n-ink);
  font: 500 12.5px var(--platform-typography-font-family);
  &:hover:not(:disabled) { border-color: var(--n-strong); }
  &:focus { outline: none; border-color: var(--p-text); box-shadow: inset 0 0 0 1px var(--p-text); }
`

/** A panel inside a Phase 11 page (composer, dry-run, schedule): a sheet on the page's ground, hairline, square-ish. */
export const PanelSection = styled.section<{ $emphasis?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  box-sizing: border-box;
  padding: 12px 14px;
  border: 1px solid ${({ $emphasis }) => ($emphasis ? 'var(--p-text)' : 'var(--n-line)')};
  border-radius: 3px;
  background: var(--n-panel);
  ${phoneMedia} { padding: 10px; }
`

/** A panel's own heading line: the panel's name in ink, any controls after it, wrapping as a unit on a phone. */
export const PanelHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  h3, .panel-title {
    margin: 0;
    font: 600 13px var(--platform-typography-font-family);
    color: var(--n-ink);
  }
`

/** A row of buttons that wraps cleanly: never wider than its box. */
export const ActionRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
  max-width: 100%;
`

/** A Phase 11 page (Intake, Rules): one scrolling column, readable width, never wider than the screen. */
export const PlacePage = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  max-width: 100%;
  box-sizing: border-box;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 4px 8px 28px 0;
  > * { max-width: 920px; }
  ${phoneMedia} { gap: 10px; padding: 2px 0 20px; }
  [data-phone] & { gap: 10px; padding: 2px 0 20px; }
  code {
    padding: 0 3px;
    border: 1px solid var(--n-fence);
    border-radius: 2px;
    background: var(--n-hover);
    color: var(--n-ink);
    font: 11.5px var(--tasks-mono);
  }
`

/** A page's header: kicker and serif title, then its actions; the actions drop beneath on a phone instead of squeezing. */
export const PlaceHeader = styled.header`
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: 10px 12px;
  min-width: 0;
  .titles { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-left: auto; }
  ${narrowMedia} { align-items: flex-start; .actions { margin-left: 0; flex: 1 0 100%; } }
`

/** A page's lede: the place in one or two sentences, at reading measure. */
export const Lede = styled.p`
  margin: 0;
  max-width: 68ch;
  font: 13px/1.5 var(--platform-typography-font-family);
  color: var(--n-soft);
  text-wrap: pretty;
`

export const RailDot = styled.span<{ $color?: string }>`
  flex-shrink: 0;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${({ $color }) => $color ?? 'var(--tasks-acc)'};
`

export const RailGroup = styled.div`
  padding: 14px 10px 6px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--tasks-faint);
  @media (max-width: 600px) { display: none; }
`

export const Main = styled.main`
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  min-height: 0;
  /* Breathing room after the rail's hairline. */
  padding: 12px 14px 0 16px;
  ${phoneMedia} { gap: 8px; padding: 8px 10px 0; }
  [data-phone] & { gap: 8px; padding: 8px 10px 0; }
`

export const Kicker = styled.span`
  font-size: 11.5px;
  font-weight: 600;
  color: var(--tasks-muted);
  margin-right: 2px;
`

export const Divider = styled.span`
  width: 1px;
  height: 18px;
  margin: 0 4px;
  background: var(--tasks-line);
`

export const Meta = styled.span`
  font-size: 12px;
  color: var(--tasks-muted);
`

const phoneFilterStrip = css`
  display: flex;
  flex: 1 0 100%;
  flex-wrap: nowrap;
  gap: 6px;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  &::-webkit-scrollbar { display: none; }
  > button { flex: 0 0 auto; max-width: none; overflow: visible; }
`

/**
 * The filter chips. On a desktop they sit in the row as if this box were not there; on a phone they get a block of their own,
 * three to a line, each line filled edge to edge, so every chip is whole and none is cut off at the right.
 */
export const FilterPills = styled.div`
  display: contents;
  ${narrowMedia} {
    display: flex;
    flex: 1 0 100%;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
    > button { flex: 1 1 calc((100% - 12px) / 3); max-width: 100%; overflow: hidden; }
  }
  /* A phone: one strip that scrolls sideways inside itself, every chip whole, the page never wider than the screen. */
  ${phoneMedia} { ${phoneFilterStrip} }
  [data-phone] & { ${phoneFilterStrip} }
`

export const FilterRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
  max-width: 100%;
  min-height: 30px;
  ${narrowMedia} {
    gap: 8px 6px;
    > ${Kicker} { flex: 1 0 100%; }
    > ${Divider}, > [data-spacer] { display: none; }
    > button { flex: 1 1 auto; max-width: 100%; overflow: hidden; }
    > ${Meta} { flex: 1 0 100%; min-width: 0; overflow-wrap: anywhere; }
  }
`

export const BoardGrid = styled.div`
  display: flex;
  flex: 1 1 auto;
  gap: 12px;
  align-items: flex-start;
  min-height: 0;
  overflow: auto;
  padding: 0 0 12px;
`

export const Lane = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
`

export const LaneHead = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 6px 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tasks-muted);
`

export const GlassColumn = styled.section<{ $over?: boolean; $refused?: boolean; $done?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
  width: 250px;
  box-sizing: border-box;
  padding: 10px;
  border-radius: 3px;
  border: 1px solid ${({ $over, $refused }) => ($refused ? 'var(--p-failed-text)' : $over ? 'var(--p-text)' : 'var(--n-fence)')};
  background: var(--n-panel);
  opacity: ${({ $done }) => ($done ? 0.92 : 1)};
  transition: border-color 120ms ease;
`

export const ColumnHead = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 4px 4px;
  font-size: 13px;
  font-weight: 600;
  min-width: 0;
  .label { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { font-family: var(--platform-typography-font-family); font-size: 11px; color: var(--tasks-muted); font-weight: 400; }
`

export const ColumnTitleField = styled.input`
  flex: 1 1 auto;
  min-width: 0;
  height: 24px;
  padding: 0 6px;
  border-radius: 6px;
  border: 1px solid var(--tasks-acc);
  background: var(--tasks-card);
  font: 600 13px var(--platform-typography-font-family);
  color: var(--tasks-ink);
  outline: none;
`

export const Wip = styled.span<{ $full?: boolean }>`
  font-family: var(--platform-typography-font-family);
  font-size: 10.5px;
  padding: 2px 7px;
  border-radius: 2px;
  background: ${({ $full }) => ($full ? 'var(--tasks-warn-bg)' : 'var(--tasks-well)')};
  color: ${({ $full }) => ($full ? 'var(--tasks-warn-ink)' : 'var(--tasks-muted)')};
  white-space: nowrap;
`

export const IconBtn = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--pure-chrome-radius, 3px);
  background: transparent;
  color: var(--tasks-muted);
  cursor: pointer;
  &:hover { background: var(--tasks-well); color: var(--tasks-ink); }
  &:focus-visible { outline: 2px solid var(--tasks-acc); outline-offset: 1px; }
  ${touchMedia} { min-width: 44px; min-height: 44px; }
`

export const CardList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 24px;
`

/** The drop zone below the last card: fixed height, so nothing moves under the pointer while dragging. */
export const DropSlot = styled.div<{ $active?: boolean }>`
  position: relative;
  min-height: 28px;
  flex: 1 1 auto;
  border-radius: var(--pure-chrome-radius, 3px);
  background: ${({ $active }) => ($active ? 'color-mix(in srgb, var(--tasks-acc) 8%, transparent)' : 'transparent')};
  &::before {
    content: '';
    position: absolute;
    left: 6px;
    right: 6px;
    top: 0;
    height: 2px;
    border-radius: 1px;
    background: var(--tasks-acc);
    opacity: ${({ $active }) => ($active ? 1 : 0)};
  }
`

export const Card = styled.article<{ $selected?: boolean; $picked?: boolean; $dragging?: boolean; $blocked?: boolean; $done?: boolean; $drop?: 'before' | 'after' | null }>`
  position: relative;
  /* The drop line is drawn outside the card so the layout never shifts under the pointer. */
  ${({ $drop }) => $drop === 'before' ? `&::before { content: ''; position: absolute; left: 6px; right: 6px; top: -6px; height: 2px; border-radius: 1px; background: var(--tasks-acc); }` : $drop === 'after' ? `&::after { content: ''; position: absolute; left: 6px; right: 6px; bottom: -6px; height: 2px; border-radius: 1px; background: var(--tasks-acc); }` : ''}
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 10px 12px 9px;
  /* A square sheet on a hairline, no shadow. Selected has the shared look; picked to move, a firm outline in Tasks' colour. */
  border-radius: 3px;
  background: ${({ $selected }) => ($selected ? 'var(--p-chosen)' : 'var(--n-sheet)')};
  border: 1px solid var(--n-line);
  box-shadow: ${({ $selected }) => ($selected ? 'var(--p-chosen-edge)' : 'none')};
  cursor: grab;
  opacity: ${({ $dragging, $done }) => ($dragging ? 0.5 : $done ? 0.78 : 1)};
  outline: ${({ $picked }) => ($picked ? '2px solid var(--p-text)' : '0')};
  outline-offset: -1px;
  transition: border-color 120ms ease, opacity 120ms ease;
  &:hover { border-color: var(--n-strong); }
  &:active { cursor: grabbing; }
  &:focus-visible { outline: 2px solid var(--tasks-acc); outline-offset: -1px; }
  h4 {
    margin: 0;
    font-size: 13.5px;
    font-weight: 600;
    line-height: 1.35;
    text-wrap: pretty;
    overflow-wrap: anywhere;
    ${({ $done }) => ($done ? 'text-decoration: line-through; color: var(--tasks-muted);' : '')}
  }
`

export const CardMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
  color: var(--tasks-muted);
`

/**
 * A tag says something, so it is a label, never a button: a flat tag in the system colour of what it says. Priority and due
 * soon are amber (needs you), overdue and blocked red, a link blue, AI violet, done green; a plain label quiet grey.
 */
export const Tag = styled.span<{ $tone?: 'pri' | 'due' | 'soon' | 'over' | 'blocked' | 'link' | 'ai' | 'ok' | 'wait' }>`
  ${({ $tone }) =>
    $tone === 'pri' || $tone === 'soon' ? statusLabel('needs-you')
    : $tone === 'over' || $tone === 'blocked' ? statusLabel('failed')
    : $tone === 'link' ? statusLabel('working')
    : $tone === 'ai' ? statusLabel('made-by-ai')
    : $tone === 'ok' ? statusLabel('done')
    : quietLabel}
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
`

export const Avatar = styled.span<{ $hue?: number; $size?: number }>`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: ${({ $size }) => $size ?? 20}px;
  height: ${({ $size }) => $size ?? 20}px;
  border-radius: 50%;
  background: oklch(0.55 0.12 ${({ $hue }) => $hue ?? 260});
  color: #fff;
  font-size: ${({ $size }) => Math.round(($size ?? 20) * 0.48)}px;
  font-weight: 700;
  letter-spacing: 0.02em;
`

export const Progress = styled.div<{ $value: number; $tone?: 'ai' }>`
  height: 4px;
  flex: 1 1 auto;
  border-radius: 2px;
  background: var(--tasks-well);
  overflow: hidden;
  &::after {
    content: '';
    display: block;
    width: ${({ $value }) => Math.max(0, Math.min(100, $value))}%;
    height: 100%;
    background: ${({ $tone }) => ($tone === 'ai' ? 'var(--tasks-acc-ink)' : 'var(--tasks-acc)')};
    transition: width 200ms ease;
  }
`

export const AddRow = styled.button`
  display: flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px dashed var(--tasks-edge-strong);
  background: transparent;
  font: 500 12.5px var(--platform-typography-font-family);
  color: var(--tasks-muted);
  cursor: pointer;
  &:hover:not(:disabled) { background: var(--tasks-panel-strong); color: var(--tasks-ink); }
  &:disabled { opacity: 0.6; cursor: default; }
  ${touchMedia} { min-height: 44px; }
`

export const QuickAdd = styled.form`
  display: flex;
  gap: 6px;
  input {
    flex: 1 1 auto;
    min-width: 0;
    height: 30px;
    padding: 0 10px;
    border-radius: var(--pure-chrome-radius, 3px);
    border: 1px solid var(--tasks-acc);
    background: var(--tasks-card);
    font: 13px var(--platform-typography-font-family);
    color: var(--tasks-ink);
    outline: none;
  }
`

const popoverPhoneBound = css`
  max-height: min(55dvh, 320px, var(--menu-room, 100dvh));
  overflow-y: auto;
  overscroll-behavior: contain;
  > * { flex-shrink: 0; }
`

export const Popover = styled.div`
  position: fixed;
  z-index: 140;
  display: flex;
  flex-direction: column;
  gap: 1px;
  box-sizing: border-box;
  padding: 6px;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--tasks-popover);
  border: 1px solid var(--tasks-edge);
  backdrop-filter: var(--tasks-blur);
  -webkit-backdrop-filter: var(--tasks-blur);
  box-shadow: 0 18px 44px rgba(23, 26, 31, 0.22);
  color: var(--tasks-ink);
  /* A short phone screen: the menu scrolls inside itself so its last actions (Hide, Delete) never fall below the bottom.
     --menu-room is the space under the anchor, set by the opener when it knows it. */
  ${phoneMedia} { ${popoverPhoneBound} }
  [data-phone] & { ${popoverPhoneBound} }
`

export const MenuItem = styled.button<{ $on?: boolean; $tone?: 'accent' | 'danger' }>`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--pure-chrome-radius, 3px);
  background: ${({ $on }) => ($on ? 'color-mix(in srgb, var(--tasks-acc) 14%, transparent)' : 'transparent')};
  color: ${({ $tone }) => ($tone === 'danger' ? 'var(--tasks-bad-ink)' : $tone === 'accent' ? 'var(--tasks-acc-ink)' : 'var(--tasks-ink)')};
  font: ${({ $on }) => ($on ? '600' : '500')} 13px var(--platform-typography-font-family);
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  &:hover:not(:disabled) { background: var(--tasks-well); }
  &:disabled { opacity: 0.5; cursor: default; }
  kbd { margin-left: auto; padding-left: 14px; font-family: var(--platform-typography-font-family); font-size: 10.5px; color: var(--tasks-faint); }
  small { margin-left: auto; padding-left: 14px; font-family: var(--platform-typography-font-family); font-size: 10.5px; color: var(--tasks-warn-ink); }
`

export const MenuHead = styled.span`
  padding: 6px 10px 4px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--tasks-faint);
`

export const MenuRule = styled.span`
  height: 1px;
  margin: 4px 0;
  background: var(--tasks-line);
`

export const Toast = styled.div`
  position: fixed;
  left: 50%;
  bottom: 22px;
  z-index: 150;
  transform: translateX(-50%);
  padding: 8px 14px;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--tasks-ink);
  color: var(--platform-colors-text-inverse);
  font-size: 12.5px;
  box-shadow: 0 10px 30px rgba(23, 26, 31, 0.3);
`

export const SelectionBar = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 8px 0 14px;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--tasks-popover);
  border: 1px solid var(--tasks-edge);
  box-shadow: 0 10px 30px rgba(23, 26, 31, 0.16);
  strong { font-size: 13px; margin-right: 6px; }
  ${narrowMedia} {
    flex: 1 0 100%;
    flex-wrap: wrap;
    height: auto;
    min-width: 0;
    max-width: 100%;
    box-sizing: border-box;
    padding: 6px 8px;
    strong { flex: 1 0 100%; }
  }
`

export const Pick = styled.label`
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--tasks-card);
  border: 1px solid var(--tasks-line);
  cursor: pointer;
  input { width: 14px; height: 14px; margin: 0; accent-color: var(--tasks-acc); }
`

/* ── Card overlay ─────────────────────────────────────────────────────── */

export const OverlayBackdrop = styled.div`
  position: fixed;
  inset: 0;
  z-index: 120;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 40px 24px 24px;
  background: color-mix(in srgb, var(--platform-colors-text) 18%, transparent);
`

export const OverlayPanel = styled.div`
  display: flex;
  flex-direction: column;
  width: min(980px, 100%);
  max-height: calc(100% - 24px);
  box-sizing: border-box;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid var(--tasks-edge);
  background: var(--tasks-panel-strong);
  backdrop-filter: var(--tasks-blur);
  -webkit-backdrop-filter: var(--tasks-blur);
  box-shadow: 0 30px 80px rgba(23, 26, 31, 0.28);
  overflow: hidden;
  color: var(--tasks-ink);
`

export const OverlayTop = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px 18px 0;
  font-family: var(--platform-typography-font-family);
  font-size: 11px;
  color: var(--tasks-muted);
  .hint { margin-left: auto; font-size: 10.5px; color: var(--tasks-faint); }
  @media (max-width: 600px) {
    flex-wrap: wrap;
    padding: 10px 12px 0;
    .hint { display: none; }
    > span:first-child { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  }
`

export const OverlayGrid = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  flex: 1 1 auto;
  min-height: 0;
  /* Card details put away: the description and checklist take the width. */
  &[data-details='hidden'] { grid-template-columns: minmax(0, 1fr); }
  @media (max-width: 900px) {
    grid-template-columns: minmax(0, 1fr);
    overflow: auto;
    > div, > aside { overflow: visible; }
    > aside { border-left: 0; border-top: 1px solid var(--tasks-edge); }
  }
`

export const OverlayMain = styled.div`
  display: flex;
  flex-direction: column;
  gap: 18px;
  min-width: 0;
  padding: 10px 22px 20px;
  overflow: auto;
`

export const OverlaySide = styled.aside`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 18px 20px 16px;
  border-left: 1px solid var(--tasks-edge);
  background: color-mix(in srgb, var(--pure-chrome-paper) 35%, transparent);
  overflow: auto;
`

export const OverlayTitle = styled.h2`
  margin: 0;
  font-family: var(--platform-typography-font-family-content);
  font-size: 23px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.2;
`

export const TitleInput = styled.input`
  width: 100%;
  box-sizing: border-box;
  padding: 2px 4px;
  margin: -2px -4px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  font-family: var(--platform-typography-font-family-content);
  font-size: 23px;
  font-weight: 600;
  letter-spacing: -0.01em;
  line-height: 1.2;
  color: var(--tasks-ink);
  outline: none;
  &:focus { background: var(--tasks-card); box-shadow: 0 0 0 2px var(--tasks-acc); }
`

export const DoneRing = styled.button<{ $done?: boolean }>`
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  margin-top: 3px;
  border-radius: 50%;
  border: 2px solid var(--tasks-acc);
  background: ${({ $done }) => ($done ? 'var(--tasks-acc)' : 'transparent')};
  color: var(--pure-chrome-on-accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  &:focus-visible { outline: 2px solid var(--tasks-acc); outline-offset: 2px; }
`

export const Stepper = styled.div`
  display: flex;
  font-size: 12px;
  button {
    padding: 5px 12px;
    border: 0;
    background: var(--tasks-well);
    color: var(--tasks-muted);
    font: 500 12px var(--platform-typography-font-family);
    cursor: pointer;
    &:first-child { border-radius: 3px 0 0 3px; }
    &:last-child { border-radius: 0 3px 3px 0; }
    &[data-past='true'] { background: color-mix(in srgb, var(--tasks-acc) 20%, transparent); color: var(--tasks-acc-ink); }
    &[data-on='true'] { background: var(--tasks-acc); color: var(--pure-chrome-on-accent); font-weight: 600; }
    &:disabled { cursor: default; }
  }
`

export const SectionTitle = styled.h3`
  margin: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--tasks-muted);
`

export const SectionHead = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 6px;
  a, button.link { margin-left: auto; padding: 0; border: 0; background: none; font: 500 12px var(--platform-typography-font-family); color: var(--tasks-acc-ink); cursor: pointer; }
`

export const Field = styled.div`
  display: grid;
  grid-template-columns: 84px minmax(0, 1fr);
  gap: 10px;
  align-items: center;
  padding: 7px 0;
  border-top: 1px solid var(--tasks-line);
  font-size: 13px;
  &:first-of-type { border-top: 0; }
  > b { font-weight: 500; font-size: 12px; color: var(--tasks-muted); }
  &[data-stack='true'] { grid-template-columns: 1fr; }
`

export const FieldInput = styled.input`
  width: 100%;
  box-sizing: border-box;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid transparent;
  background: transparent;
  font: 13px var(--platform-typography-font-family);
  color: var(--tasks-ink);
  outline: none;
  &:hover { background: var(--tasks-well); }
  &:focus { background: var(--tasks-card); border-color: var(--tasks-acc); }
`

export const FieldSelect = styled.select`
  height: 28px;
  padding: 0 6px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid transparent;
  background: transparent;
  font: 13px var(--platform-typography-font-family);
  color: var(--tasks-ink);
  cursor: pointer;
  &:hover { background: var(--tasks-well); }
  &:focus { background: var(--tasks-card); border-color: var(--tasks-acc); outline: none; }
`

export const SubtaskRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--tasks-card);
  border: 1px solid var(--tasks-line);
  font-size: 13px;
  cursor: pointer;
  .status { margin-left: auto; font-family: var(--platform-typography-font-family); font-size: 10.5px; color: var(--tasks-muted); }
  &:hover { border-color: var(--tasks-edge-strong); }
`

export const Prose = styled.textarea`
  width: 100%;
  box-sizing: border-box;
  min-height: 72px;
  padding: 8px 10px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid transparent;
  background: transparent;
  font: 14px/1.55 var(--platform-typography-font-family);
  color: var(--tasks-ink);
  resize: vertical;
  outline: none;
  &:hover { background: var(--tasks-well); }
  &:focus { background: var(--tasks-card); border-color: var(--tasks-acc); }
`

export const TextArea = styled.textarea`
  width: 100%;
  box-sizing: border-box;
  min-height: 72px;
  padding: 8px 10px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid var(--tasks-line);
  background: var(--tasks-card);
  font: 13px/1.5 var(--platform-typography-font-family);
  color: var(--tasks-ink);
  resize: vertical;
  outline: none;
  &:focus { border-color: var(--tasks-acc); }
`

/* ── Cross-board places ──────────────────────────────────────────────── */

export const PlaceTitle = styled.h1`
  margin: 0;
  font-family: var(--platform-typography-font-family-content);
  font-size: 26px;
  font-weight: 600;
  letter-spacing: -0.01em;
`

export const ListRowGlass = styled.div<{ $muted?: boolean }>`
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 9px 12px;
  border-radius: var(--pure-chrome-radius, 3px);
  background: var(--tasks-card);
  border: 1px solid var(--tasks-edge);
  box-shadow: 0 1px 2px rgba(16, 22, 40, 0.05);
  opacity: ${({ $muted }) => ($muted ? 0.8 : 1)};
  input[type='checkbox'] { width: 18px; height: 18px; margin: 0; accent-color: var(--tasks-acc); }
  b { font-size: 13.5px; font-weight: 600; }
  .m { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 11.5px; color: var(--tasks-muted); margin-top: 2px; }
`

export const SectionRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 8px 0 2px;
  h3 { margin: 0; font-size: 13px; font-weight: 700; }
  span { font-family: var(--platform-typography-font-family); font-size: 11px; color: var(--tasks-muted); }
`

export const BoardCard = styled.button`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px 18px 14px;
  border-radius: var(--pure-chrome-radius, 3px);
  border: 1px solid var(--tasks-edge);
  background: var(--tasks-panel);
  backdrop-filter: var(--tasks-blur);
  -webkit-backdrop-filter: var(--tasks-blur);
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  &:hover { background: var(--tasks-panel-strong); }
  &:focus-visible { outline: 2px solid var(--tasks-acc); outline-offset: 1px; }
  h3 { margin: 0; font-family: var(--platform-typography-font-family-content); font-size: 18px; font-weight: 600; line-height: 1.2; }
  .stat { display: flex; gap: 14px; font-size: 12px; color: var(--tasks-muted); }
  .stat b { display: block; font-size: 17px; font-weight: 600; color: var(--tasks-ink); font-variant-numeric: tabular-nums; }
`

export const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  th { text-align: left; font-family: var(--platform-typography-font-family); font-size: 12px; color: var(--tasks-muted); font-weight: 600; padding: 8px 10px; border-bottom: 1px solid var(--tasks-line); white-space: nowrap; }
  td { padding: 8px 10px; border-bottom: 1px solid var(--tasks-line); font-size: 13px; vertical-align: middle; }
  tr.group td { padding: 14px 10px 6px; border-bottom: 0; font-weight: 700; }
  tr.group td span { font-family: var(--platform-typography-font-family); font-size: 11px; color: var(--tasks-muted); font-weight: 400; margin-left: 8px; }
  tr.row { cursor: pointer; }
  tr.row:hover td { background: var(--tasks-well); }
  td.t { font-weight: 600; }
`
