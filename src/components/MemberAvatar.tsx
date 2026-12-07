import { cn } from '@/lib/utils'
import { paletteSlot } from '@/lib/db/household-shared'

/**
 * A person's colour dot with their first initial. Shared by the Settings
 * rows and the Plan page's lane chips so a person is the same colour in both
 * places -- which is the whole point of the colour.
 *
 * The colour comes from lane order, not from the member, so there is nothing
 * to keep in sync: reorder the household and the colours follow.
 */
export function MemberAvatar({
  name,
  sortOrder,
  size = 'md',
  unassigned = false,
  className,
}: {
  name: string
  sortOrder: number
  size?: 'sm' | 'md'
  /** The dashed "?" stand-in for slots that belong to nobody. */
  unassigned?: boolean
  className?: string
}) {
  const slot = paletteSlot(sortOrder) + 1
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
      // Inline rather than a class map: the palette is a cycle of N, and a
      // Tailwind class per slot would have to be written out and kept in step
      // with PALETTE_SLOTS.
      style={{
        backgroundColor: `var(--p${slot}-soft)`,
        color: `var(--p${slot})`,
        border: `1px solid var(--p${slot})`,
      }}
    >
      {/* A name is trimmed and non-empty by the time it is stored, so there is
          always a first character to take. */}
      {[...name][0]?.toUpperCase() ?? '?'}
    </span>
  )
}
