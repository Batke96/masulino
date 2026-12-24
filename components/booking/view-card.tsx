"use client"

import { useEffect, useState, type ReactNode } from "react"
import {
  Armchair,
  Baby,
  Banknote,
  Cake,
  CalendarDays,
  Clock3,
  Info,
  Mail,
  MapPin,
  Package,
  Phone,
  School,
  User,
  Users,
  type LucideIcon,
} from "lucide-react"
import { DialogDescription, DialogTitle } from "@/components/ui/dialog"
import type { WebsiteRequestRow } from "@/lib/workspace/client"

import "./view-card.css"

const factIcon = { size: 18, strokeWidth: 1.8, "aria-hidden": true as const }

export type ViewFact = { label: string; value: string; icon: LucideIcon; wide?: boolean }

export function euro(cents: number): string {
  const whole = Math.trunc(cents / 100).toLocaleString("de-DE")
  const fraction = String(Math.abs(cents % 100)).padStart(2, "0")
  return `${whole},${fraction} €`
}

export function dayLabel(iso: string): string {
  const [year, month, day] = iso.split("-")
  if (!year || !month || !day) return iso
  return `${day}.${month}.${year}`
}

function receivedLabel(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date)
}

function textOrDash(value: string): string {
  return value.trim() ? value : "—"
}

function counted(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`
}

function named(anrede: string, name: string): string {
  const person = name.trim()
  if (!anrede.trim() || anrede === "keine Angabe") return person
  return `${anrede} ${person}`.trim()
}

function postalAddress(street: string, code: string): string {
  const line = street.trim()
  const plz = code.trim()
  if (line && plz) return `${line}, ${plz}`
  return line || plz
}

export function bookingFacts(row: WebsiteRequestRow): ViewFact[] {
  const payload = row.payload
  if (!payload) return [{ label: "Inhalt", value: "Die gespeicherten Felder lassen sich nicht anzeigen.", icon: Info }]
  if (payload.buchung === "geburtstag") {
    return [
      { label: "Art", value: "Geburtstag", icon: Cake },
      { label: "Paket", value: payload.paket === "deluxe" ? "Deluxe" : "Comfort", icon: Package },
      { label: "Datum", value: dayLabel(payload.datum), icon: CalendarDays },
      { label: "Zeitfenster", value: payload.zeitfenster, icon: Clock3 },
      { label: "Kinder", value: counted(payload.kinder, "Kind", "Kinder"), icon: Baby },
      { label: "Kleinkinder", value: counted(payload.kleinkinder, "Kleinkind", "Kleinkinder"), icon: Baby },
      { label: "Erwachsene", value: counted(payload.erwachsene, "Erwachsener", "Erwachsene"), icon: User },
      { label: "Preis", value: euro(payload.summeVorschau), icon: Banknote },
    ]
  }
  return [
    { label: "Art", value: "Kita", icon: School },
    { label: "Datum", value: dayLabel(payload.wunschtermin), icon: CalendarDays },
    { label: "Zeitfenster", value: payload.zeitfenster, icon: Clock3 },
    { label: "Kinder", value: counted(payload.kinder, "Kind", "Kinder"), icon: Baby },
    { label: "Pädagogen", value: counted(payload.paedagogen, "Pädagoge", "Pädagogen"), icon: Users },
    { label: "Begleitpersonen", value: counted(payload.begleitpersonen, "Begleitperson", "Begleitpersonen"), icon: User },
    { label: "Preis", value: euro(payload.summeVorschau), icon: Banknote },
  ]
}

export function personFacts(row: WebsiteRequestRow): ViewFact[] {
  const payload = row.payload
  if (!payload) return []
  const reach = [
    { label: "Adresse", value: postalAddress(payload.adresse, payload.plz), icon: MapPin },
    { label: "E-Mail", value: payload.email, icon: Mail },
    { label: "Telefon", value: payload.telefon, icon: Phone },
  ]
  if (payload.buchung === "geburtstag") {
    return [
      { label: "Name", value: named(payload.anrede, `${payload.vorname} ${payload.nachname}`), icon: User },
      { label: "Geburtstagskind", value: payload.kind_name, icon: Cake },
      { label: "Alter", value: payload.kind_alter, icon: Cake },
      ...reach,
    ]
  }
  return [
    { label: "Ansprechpartner", value: named(payload.anrede, payload.ansprechpartner), icon: User },
    { label: "Einrichtung", value: payload.einrichtung, icon: School },
    ...reach,
  ]
}

export function detailFacts(row: WebsiteRequestRow): ViewFact[] {
  const payload = row.payload
  const facts: ViewFact[] = [{ label: "Eingang", value: receivedLabel(row.receivedAt), icon: Clock3 }]
  if (row.reference) facts.push({ label: "Buchung", value: row.reference, icon: Package })
  if (row.rejectionReason.trim()) facts.push({ label: "Grund", value: row.rejectionReason, icon: Info, wide: true })
  if (!payload) return facts
  if (payload.buchung === "geburtstag") {
    facts.push({ label: "Erwachsenenzusatz", value: payload.erwachsenenZusatz ? "Ja" : "Nein", icon: User })
  }
  facts.push(
    { label: "Nachricht", value: textOrDash(payload.nachricht), icon: Info, wide: true },
    { label: "Quelle", value: textOrDash(payload.quelle), icon: Info },
  )
  return facts
}

export function withTableFact(facts: ViewFact[], table: string): ViewFact[] {
  const label = table.trim()
  if (!label || facts.some((fact) => fact.label === "Tisch")) return facts
  const tableFact: ViewFact = { label: "Tisch", value: label, icon: Armchair }
  const priceAt = facts.findIndex((fact) => fact.label === "Preis")
  if (priceAt < 0) return [...facts, tableFact]
  return [...facts.slice(0, priceAt), tableFact, ...facts.slice(priceAt)]
}

export function FactGrid({ facts }: { facts: ViewFact[] }) {
  return (
    <div className="view-card-facts">
      {facts.map((fact) => {
        const Icon = fact.icon
        return (
          <p key={fact.label} className={fact.wide ? "is-wide" : undefined}>
            <Icon {...factIcon} />
            <span>
              <span className="view-card-fact-label">{fact.label}</span>
              <strong>{fact.value}</strong>
            </span>
          </p>
        )
      })}
    </div>
  )
}

const maps = [
  { id: "info", label: "Buchungsinformationen" },
  { id: "people", label: "Personendaten" },
  { id: "details", label: "Buchungsdetails" },
] as const

type MapId = (typeof maps)[number]["id"]

export function focusViewCardTitle(event: Event) {
  event.preventDefault()
  const root = event.currentTarget instanceof Element ? event.currentTarget : document
  const title = root.querySelector<HTMLElement>("[data-view-card-title]")
  title?.focus()
}

export function ViewCard({
  name,
  birthday,
  kind,
  status,
  tone,
  description,
  actions,
  notice,
  facts,
  people,
  details,
  mails,
}: {
  name: string
  birthday: boolean
  kind: "Anfrage" | "Buchung"
  status: string
  tone: string
  description: string
  actions: ReactNode
  notice?: ReactNode
  facts: ViewFact[]
  people: ViewFact[]
  details: ViewFact[]
  mails?: ReactNode
}) {
  const Kind = birthday ? Cake : School
  const [map, setMap] = useState<MapId>("info")
  useEffect(() => {
    setMap("info")
  }, [name, kind])
  const panel = map === "info" ? facts : map === "people" ? people : details
  return (
    <>
      <header className="view-card-head">
        <div className="view-card-identity">
          <DialogTitle tabIndex={-1} data-view-card-title>
            <span className={"icon-tile small " + (birthday ? "violet" : "green")}>
              <Kind size={18} strokeWidth={1.8} aria-hidden="true" />
            </span>
            <span className="view-card-name">{name}</span>
          </DialogTitle>
          <span className="pill">{kind}</span>
          <span className={tone ? `pill ${tone}` : "pill"}>{status}</span>
        </div>
        <div className="view-card-actions">{actions}</div>
      </header>
      <DialogDescription className="sr-only">{description}</DialogDescription>
      {mails ? <div className="view-card-mails">{mails}</div> : null}
      {notice}
      <div className="view-card-maps" role="tablist" aria-label="Karteninhalt">
        {maps.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`view-card-map-${item.id}`}
            className="view-card-map"
            aria-selected={map === item.id}
            onClick={() => setMap(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <section className="view-card-panel" role="tabpanel" aria-labelledby={`view-card-map-${map}`}>
        {panel.length === 0 ? <p className="view-card-empty">Keine Angaben.</p> : <FactGrid facts={panel} />}
      </section>
    </>
  )
}
