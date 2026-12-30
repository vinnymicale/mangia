import { cn } from '@/lib/utils'
import { memberTone } from '@/lib/member-color'

/**
 * A person's colour dot with their first initial. Shared by the Settings
 * rows and the Plan page so a person is the same colour in both places --
 * which is the whole point of the colour.
 */
export function MemberAvatar({
  name,
  sortOrder,
  color = null,
  size = 'md',
  unassigned = false,
  className,
}: {
  name: string
  sortOrder: number
  /** The colour they chose. Null takes one from lane order. */
  color?: string | null
  size?: 'sm' | 'md'
  /** The dashed "?" stand-in for slots that belong to nobody. */
  unassigned?: boolean
  className?: string
}) {
  const tone = memberTone({ sortOrder, color })
  const dimensions = size === 'sm' ? 'h-[18px] w-[18px] text-[10px]' : 'h-[22px] w-[22px] text-[11px]'

  if (unassigned) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center rounded-full',
          'border border-dashed border-(--color-border-hi) text-(--color-ink-2)',
          dimensions,
          className,
        )}
      >
        ?
      </span>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full font-semibold',
        dimensions,
        className,
      )}
      // Inline: a colour can be anything, so there is no class for it.
      style={{ backgroundColor: tone.fill, color: tone.ink, border: `1px solid ${tone.solid}` }}
    >
      {/* A name is trimmed and non-empty by the time it is stored, so there is
          always a first character to take. */}
      {[...name][0]?.toUpperCase() ?? '?'}
    </span>
  )
}
