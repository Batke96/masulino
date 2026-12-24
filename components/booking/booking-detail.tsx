"use client"

import { useEffect, useState } from "react"
import { Armchair, Baby, Cake, CalendarDays, Clock3, Package, School, User, X } from "lucide-react"
import { DialogClose } from "@/components/ui/dialog"
import { RowAction } from "@/components/ui/row-action"
import { fetchWebsiteRequests, type MailSendBadge, type WebsiteRequestRow } from "@/lib/workspace/client"

import { bookingFacts, detailFacts, personFacts, ViewCard, withTableFact, type ViewFact } from "./view-card"
import { MailSendPills } from "./mail-send-pills"

export type BookingCardSource = {
  id: string
  name: string
  time: string
  detail: string
  type: string
  dateLabel: string
  status?: string
  packageName?: string
  childrenCount?: number
  toddlerCount?: number
  adultCount?: number
  honoreeFirstName?: string
  adultFlatRate?: boolean
  reference?: string
  tables?: string[]
  mails?: MailSendBadge[]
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

function bookingStatusTone(status: string | undefined): string {
  if (status === "requested") return "amber"
  if (status === "no_show" || status === "cancelled") return "orange"
  return "green"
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

function reservationFacts(booking: BookingCardSource): ViewFact[] {
  const birthday = booking.type === "Geburtstag"
  const kita = /kita|schule/i.test(booking.packageName ?? "")
  const children = counted(booking.detail, /(\d+)\s+Kinder/, booking.childrenCount)
  const adults = counted(booking.detail, /(\d+)\s+Erwachsene/, booking.adultCount)
  const time = booking.time.includes("Uhr") ? booking.time : `${booking.time} Uhr`
  const toddlers = booking.toddlerCount ?? 0
  const facts: ViewFact[] = [
    { label: "Art", value: birthday ? "Geburtstag" : kita ? "Kita" : booking.type || "Gruppe", icon: birthday ? Cake : School },
    { label: "Datum", value: booking.dateLabel, icon: CalendarDays },
    { label: "Uhrzeit", value: time, icon: Clock3 },
    { label: "Kinder", value: peopleLabel(children, "Kind", "Kinder"), icon: Baby },
    { label: "Kleinkinder", value: peopleLabel(toddlers, "Kleinkind", "Kleinkinder"), icon: Baby },
    { label: "Erwachsene", value: peopleLabel(adults, "Erwachsener", "Erwachsene"), icon: User },
  ]
  if (booking.reference) facts.unshift({ label: "Buchung", value: booking.reference, icon: Package })
  if (booking.honoreeFirstName) facts.push({ label: "Geburtstagskind", value: booking.honoreeFirstName, icon: Cake })
  if (booking.packageName) facts.push({ label: "Paket", value: booking.packageName, icon: Package })
  if (birthday) facts.push({ label: "Erwachsenenzusatz", value: booking.adultFlatRate ? "Ja" : "Nein", icon: User })
  facts.push({ label: "Tisch", value: tableLabel(booking), icon: Armchair })
  return facts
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
  const [linked, setLinked] = useState<WebsiteRequestRow | null>(null)
  const birthday = booking.type === "Geburtstag"
  const children = counted(booking.detail, /(\d+)\s+Kinder/, booking.childrenCount)
  const adults = counted(booking.detail, /(\d+)\s+Erwachsene/, booking.adultCount)
  const status = bookingStatusLabel(booking.status)
  const childText = peopleLabel(children, "Kind", "Kinder")
  const adultText = peopleLabel(adults, "Erwachsener", "Erwachsene")
  const table = tableLabel(booking)

  useEffect(() => {
    let cancelled = false
    setLinked(null)
    void fetchWebsiteRequests("all").then((rows) => {
      if (cancelled) return
      setLinked(rows?.find((row) => row.reservationId === booking.id) ?? null)
    })
    return () => {
      cancelled = true
    }
  }, [booking.id])

  const facts = linked ? withTableFact(bookingFacts(linked), table) : reservationFacts(booking)
  const people = linked ? personFacts(linked) : []
  const details = linked ? detailFacts(linked) : []

  return (
    <ViewCard
      name={booking.name}
      birthday={birthday || linked?.kind === "geburtstag"}
      kind="Buchung"
      status={status}
      tone={bookingStatusTone(booking.status)}
      description={`${birthday ? "Geburtstag" : "Besuch"}. ${childText}, ${adultText}. ${status}.`}
      facts={facts}
      people={people}
      details={details}
      mails={booking.mails && booking.mails.length > 0 ? <MailSendPills mails={booking.mails} empty="none" /> : undefined}
      actions={
        <>
          <RowAction action="checkIn" rowName={booking.name} pressed={checkedIn} onClick={onCheckIn} />
          {canRemove ? <RowAction action="remove" rowName={booking.name} onClick={onRemove} /> : null}
          <DialogClose className="icon-button" aria-label="Schließen">
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </DialogClose>
        </>
      }
    />
  )
}
