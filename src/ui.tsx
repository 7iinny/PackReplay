import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties,
} from 'react'
import { X, ChevronDown, Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { gid, short, type T } from './base.ts'

export function Dialog({
  title,
  close,
  children,
  t,
  wide = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  t: T
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const trigger = document.activeElement
    const el = ref.current!
    el.showModal()
    return () => {
      el.close()
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      className={wide ? 'wide' : ''}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const b = ref.current.getBoundingClientRect()
          if (
            e.clientY < b.top ||
            e.clientY > b.bottom ||
            e.clientX < b.left ||
            e.clientX > b.right
          )
            close()
        }
      }}
    >
      <header className="dlg-head">
        <h2>{title}</h2>
        <button className="icon" aria-label={t('关闭', 'Close')} onClick={close}>
          <X />
        </button>
      </header>
      <div className="dlg-body">{children}</div>
    </dialog>
  )
}
export function Range({
  value,
  min,
  max,
  step = 1,
  change,
  label,
  disabled = false,
  show,
  unit = '',
  id,
}: {
  value: number
  min: number
  max: number
  step?: number
  change: (n: number) => void
  label: string
  disabled?: boolean
  show?: string
  unit?: string
  id?: string
}) {
  return (
    <label className="slider-control">
      <span>
        {label}
        <output>{show ?? short(value, 3) + unit}</output>
      </span>
      <input
        id={id}
        aria-label={label}
        aria-valuetext={show ?? short(value, 3) + unit}
        type="range"
        disabled={disabled || min === max}
        value={value}
        min={min}
        max={max}
        step={step}
        style={
          {
            '--value':
              (max === min ? 0 : Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100))) +
              '%',
          } as CSSProperties
        }
        onChange={(e) => change(e.target.valueAsNumber)}
      />
    </label>
  )
}
export function Seg<K extends string>({
  value,
  change,
  items,
  label,
}: {
  value: K
  change: (k: K) => void
  items: [K, ReactNode][]
  label: string
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map(([k, name]) => (
        <button key={k} aria-pressed={value === k} onClick={() => change(k)}>
          {name}
        </button>
      ))}
    </div>
  )
}
export function GroupPick({
  index,
  count,
  select,
  t,
}: {
  index: number
  count: number
  select: (i: number) => void
  t: T
}) {
  return (
    <div className="gpick">
      <button
        className="icon"
        aria-label={t('上一组', 'Previous group')}
        disabled={index === 0}
        onClick={() => select(index - 1)}
      >
        <ChevronLeft />
      </button>
      <label className="gpick-label">
        {gid(index)}
        <ChevronDown size={14} />
        <select
          aria-label={t('选择串联组', 'Select series group')}
          value={index}
          onChange={(e) => select(+e.target.value)}
        >
          {Array.from({ length: count }, (_, i) => (
            <option key={i} value={i}>
              {gid(i)}
            </option>
          ))}
        </select>
      </label>
      <button
        className="icon"
        aria-label={t('下一组', 'Next group')}
        disabled={index === count - 1}
        onClick={() => select(index + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  )
}
export function Pick<K extends string>({
  value,
  change,
  items,
  label,
  icon,
}: {
  value: K
  change: (k: K) => void
  items: [K, string][]
  label: string
  icon?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  function dismiss() {
    setOpen(false)
    ref.current?.querySelector<HTMLButtonElement>('.pick-trigger')?.focus({ preventScroll: true })
  }
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return (
    <div
      className="pick"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === 'Escape') dismiss()
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <button
        className="pick-trigger"
        aria-label={label + ' · ' + (items.find(([k]) => k === value)?.[1] ?? '')}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {icon}
        {items.find(([k]) => k === value)?.[1]}
        <ChevronDown size={14} />
      </button>
      {open && (
        <div className="pick-menu">
          {items.map(([k, n]) => (
            <button
              key={k}
              onClick={() => {
                change(k)
                dismiss()
              }}
            >
              {n}
              {k === value && <Check />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
