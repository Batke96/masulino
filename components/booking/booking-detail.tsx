"use client"

import { Armchair, Baby, Cake, CalendarDays, CircleCheck, CircleDashed, Clock3, School, User, X } from "lucide-react"
import { DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { RowAction } from "@/components/ui/row-action"

import "./booking-detail.css"

const icon = { size: 18, strokeWidth: 1.8, "aria-hidden": true as const }

export type BookingCardSource = {
  id: string
  name: string
  time: string
  detail: string
  type: string
  dateLabel: string
  status?: string
  childrenCount?: number
  adultCount?: number
  tables?: string[]
}

export function bookingStatusLabel(status: string | undefined): string {
  switch (status) {
    case "requested":
      return "Anfrage"
    case "confirmed":
      return "Bestätigt"
    case "completed":
      return "Abgeschlossen"
    case "no_show":
      return "Nicht erschienen"
    case "cancelled":
      return "Entfernt"
    default:
      return "Bestätigt"
  }
}

function counted(detail: string, pattern: RegExp, given: number | undefined): number {
  if (typeof given === "number") return given
  const match = pattern.exec(detail)
  return match ? Number(match[1]) : 0
}

function peopleLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function tableLabel(booking: BookingCardSource): string {
  if (booking.tables && booking.tables.length > 0) return booking.tables.join(", ")
  const head = booking.detail.split("·")[0]?.trim()
  return head || "ohne Tisch"
}

export function BookingDetail({
  booking,
  checkedIn,
  canRemove,
  onCheckIn,
  onRemove,
}: {
  booking: BookingCardSource
  checkedIn: boolean
  canRemove: boolean
  onCheckIn: () => void
  onRemove: () => void
}) {
  const birthday = booking.type === "Geburtstag"
  const Kind = birthday ? Cake : School
  const children = counted(booking.detail, /(\d+)\s+Kinder/, booking.childrenCount)
  const adults = counted(booking.detail, /(\d+)\s+Erwachsene/, booking.adultCount)
  const status = bookingStatusLabel(booking.status)
  const StatusIcon = status === "Anfrage" ? CircleDashed : CircleCheck
  const childText = peopleLabel(children, "Kind", "Kinder")
  const adultText = peopleLabel(adults, "Erwachsener", "Erwachsene")
  return (
    <>
      <header className="booking-card-head">
        <DialogTitle>
          <span className={"icon-tile small " + (birthday ? "violet" : "green")}>
            <Kind size={18} strokeWidth={1.8} aria-hidden="true" />
          </span>
          <span className="booking-card-name">{booking.name}</span>
        </DialogTitle>
        <div className="booking-card-actions">
          <RowAction action="checkIn" rowName={booking.name} pressed={checkedIn} onClick={onCheckIn} />
          {canRemove ? <RowAction action="remove" rowName={booking.name} onClick={onRemove} /> : null}
          <DialogClose className="icon-button" aria-label="Schließen">
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </DialogClose>
        </div>
      </header>
      <DialogDescription className="sr-only">
        {birthday ? "Geburtstag" : "Kita-Besuch"}. {childText}, {adultText}. {status}.
      </DialogDescription>
      <div className="booking-card-grid">
        <p><CalendarDays {...icon} />{booking.dateLabel}</p>
        <p><Clock3 {...icon} />{booking.time} Uhr</p>
        <p><Baby {...icon} />{childText}</p>
        <p><User {...icon} />{adultText}</p>
        <p><Armchair {...icon} />{tableLabel(booking)}</p>
        <p><StatusIcon {...icon} />{status}</p>
      </div>
    </>
  )
}
