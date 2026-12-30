'use client'

import { useEffect, useRef, useState } from 'react'
import { button } from '@/components/ui'
import { MemberAvatar } from '@/components/MemberAvatar'
import { defaultColor } from '@/lib/member-color'
import type { Member } from '@/lib/db/household-shared'

/** Someone's circle, which opens the color picker. */
export default function MemberColor({
  member,
  busy,
  onSave,
}: {
  member: Member
  busy: boolean
  /** Null goes back to the color their place in the list gives. */
  onSave: (color: string | null) => void
}) {
  const [color, setColor] = useState(member.color)
  const [seen, setSeen] = useState(member.color)
  const input = useRef<HTMLInputElement>(null)
  const save = useRef(onSave)
  useEffect(() => {
    save.current = onSave
  })

  if (seen !== member.color) {
    setSeen(member.color)
    setColor(member.color)
  }

  // React's onChange follows every move inside the picker. The browser's own
  // "change" is the picker closing on a choice, which is when to save.
  useEffect(() => {
    const element = input.current
    if (element === null) return
    const onPicked = () => save.current(element.value)
    element.addEventListener('change', onPicked)
    return () => element.removeEventListener('change', onPicked)
  }, [])

  return (
    <span className="flex shrink-0 items-center gap-1">
      <label
        className="relative cursor-pointer rounded-full outline-offset-2 focus-within:outline-2 focus-within:outline-(--color-accent) hover:opacity-80"
        title="Choose a color"
      >
        <MemberAvatar name={member.name} sortOrder={member.sortOrder} color={color} className="size-7 text-[13px]" />
        <input
          ref={input}
          type="color"
          className="absolute inset-0 size-full cursor-pointer opacity-0"
          aria-label={`Color for ${member.name}`}
          disabled={busy}
          value={color ?? defaultColor(member.sortOrder)}
          onChange={(event) => setColor(event.target.value)}
        />
      </label>
      {member.color !== null && (
        <button
          type="button"
          className={button({ variant: 'ghost', size: 'sm' })}
          aria-label={`Use the usual color for ${member.name}`}
          disabled={busy}
          onClick={() => onSave(null)}
        >
          Reset
        </button>
      )}
    </span>
  )
}
