"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { Calendar, Minus, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { GlideSelect } from "@/components/ui/glide-select";
import { JellyButton } from "@/components/ui/jelly-button";
import {
  createBooking,
  fetchBookingSlots,
  newIdempotencyKey,
  type BookingSlot,
  type PackageOption,
} from "@/lib/workspace/client";
import "./new-booking-dialog.css";

type DemoBooking = {
  time: string;
  name: string;
  detail: string;
};

type NewBookingDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceReady: boolean;
  anchorDate: string | null;
  packages: PackageOption[] | null;
  onBooked: () => void;
  onDemoBooking: (booking: DemoBooking) => void;
};

function whole(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  return Number(value);
}

function stepCount(current: string, delta: number, min: number, max: number): string {
  const value = whole(current);
  const next = value === null ? (delta > 0 ? Math.max(min, 1) : min) : value + delta;
  return String(Math.min(max, Math.max(min, next)));
}

function slotNote(state: "loading" | "closed" | "empty" | "error" | "ready", error: string): string | null {
  if (state === "loading") return "Zeiten werden geladen.";
  if (state === "closed") return "An diesem Tag ist geschlossen.";
  if (state === "empty") return "Kein freier Tisch an diesem Tag.";
  if (state === "error") {
    if (error === "party_size") return "Die Kinderzahl passt nicht zum Paket.";
    if (error === "horizon") return "Das Datum liegt außerhalb des Buchungszeitraums.";
    if (error === "date") return "Das Datum liegt in der Vergangenheit.";
    return "Die Zeiten konnten nicht geladen werden.";
  }
  return null;
}

function CountField({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: string;
  min: number;
  max: number;
  onChange: (value: string) => void;
}) {
  const current = whole(value);
  return (
    <label className="field-label">
      {label}
      <span className="booking-stepper">
        <input type="number" min={min} max={max} required value={value} onChange={(event) => onChange(event.target.value)} />
        <JellyButton
          type="button"
          variant="icon"
          aria-label={`${label} verringern`}
          disabled={current !== null && current <= min}
          onClick={() => onChange(stepCount(value, -1, min, max))}
        >
          <Minus size={16} strokeWidth={1.8} aria-hidden="true" />
        </JellyButton>
        <JellyButton
          type="button"
          variant="icon"
          aria-label={`${label} erhöhen`}
          disabled={current !== null && current >= max}
          onClick={() => onChange(stepCount(value, 1, min, max))}
        >
          <Plus size={16} strokeWidth={1.8} aria-hidden="true" />
        </JellyButton>
      </span>
    </label>
  );
}

export function NewBookingDialog({
  open,
  onOpenChange,
  workspaceReady,
  anchorDate,
  packages,
  onBooked,
  onDemoBooking,
}: NewBookingDialogProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [date, setDate] = useState("");
  const [children, setChildren] = useState("4");
  const [adults, setAdults] = useState("2");
  const [packageId, setPackageId] = useState("");
  const [demoTime, setDemoTime] = useState("16:00");
  const [slots, setSlots] = useState<BookingSlot[]>([]);
  const [slot, setSlot] = useState("");
  const [slotState, setSlotState] = useState<"loading" | "closed" | "empty" | "error" | "ready">("ready");
  const [slotError, setSlotError] = useState("");
  const [busy, setBusy] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const dateRef = useRef<HTMLInputElement>(null);

  const chosenPackage = packageId || packages?.[0]?.id || "";
  const childCount = whole(children);
  const adultCount = whole(adults);
  const partyReady = childCount !== null && childCount >= 1 && adultCount !== null;
  const note = workspaceReady ? slotNote(slotState, slotError) : null;
  const canSubmit = workspaceReady
    ? Boolean(name.trim() && email.trim() && phone.trim() && date && chosenPackage && slot && partyReady && !busy && slotState === "ready")
    : Boolean(name.trim() && date && demoTime && partyReady && !busy);

  useEffect(() => {
    if (!open) {
      setEmail("");
      setPhone("");
      setSlot("");
      setSlots([]);
      setBusy(false);
      setIdempotencyKey("");
      setSlotState("ready");
      setSlotError("");
      return;
    }
    setIdempotencyKey(newIdempotencyKey());
    setDate(anchorDate ?? "");
  }, [open, anchorDate]);

  useEffect(() => {
    if (!open || !workspaceReady || !date || !chosenPackage || !partyReady || childCount === null || adultCount === null) {
      setSlots([]);
      setSlot("");
      if (open && workspaceReady) setSlotState("ready");
      return;
    }
    let cancelled = false;
    setSlotState("loading");
    setSlot("");
    setSlotError("");
    void fetchBookingSlots({
      localDate: date,
      childrenCount: childCount,
      adultCount,
      packageId: chosenPackage,
    }).then((result) => {
      if (cancelled) return;
      if (!result.ok) {
        setSlots([]);
        setSlotError(result.error);
        setSlotState("error");
        return;
      }
      setSlots(result.slots);
      setSlotState(result.closed ? "closed" : result.slots.length === 0 ? "empty" : "ready");
    });
    return () => {
      cancelled = true;
    };
  }, [open, workspaceReady, date, chosenPackage, partyReady, childCount, adultCount]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || childCount === null || adultCount === null) return;
    if (!workspaceReady || !packages || packages.length === 0) {
      onDemoBooking({
        time: demoTime,
        name: name.trim(),
        detail: `— · ${childCount} Kinder, ${adultCount} Erwachsene`,
      });
      onOpenChange(false);
      setName("");
      toast("Demo-Buchung angelegt");
      return;
    }
    setBusy(true);
    const result = await createBooking({
      idempotencyKey: idempotencyKey || newIdempotencyKey(),
      organizerName: name.trim(),
      childrenCount: childCount,
      adultCount,
      packageId: chosenPackage,
      localDate: date,
      localTime: slot,
      organizerEmail: email.trim(),
      organizerPhone: phone.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      toast(result.error === "conflict" ? "Kein freier Tisch" : result.error === "forbidden" ? "Keine Berechtigung" : "Buchung fehlgeschlagen", {
        description: result.alternatives?.join(" · "),
      });
      setSlot("");
      setSlotState("loading");
      const again = await fetchBookingSlots({
        localDate: date,
        childrenCount: childCount,
        adultCount,
        packageId: chosenPackage,
      });
      if (again.ok) {
        setSlots(again.slots);
        setSlotState(again.closed ? "closed" : again.slots.length === 0 ? "empty" : "ready");
      } else {
        setSlotError(again.error);
        setSlotState("error");
      }
      return;
    }
    onBooked();
    onOpenChange(false);
    setName("");
    toast("Buchung bestätigt", { description: result.reference });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="article-dialog"
        onFocusOutside={(event) => event.preventDefault()}
      >
        <DialogClose className="icon-button modal-close" aria-label="Schließen">
          <X size={20} strokeWidth={1.8} aria-hidden="true" />
        </DialogClose>
        <DialogTitle>Eine neue Spielzeit</DialogTitle>
        <DialogDescription>
          {workspaceReady ? "Buchung über den Domain-Service." : "Beispielbuchung in dieser Sitzung."}
        </DialogDescription>
        <form onSubmit={(event) => void submit(event)}>
          <label className="field-label">
            Buchungsname
            <input required maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="z. B. Familie Beispiel" />
          </label>
          <label className="field-label">
            Datum
            <span className="booking-stepper">
              <input ref={dateRef} type="date" required value={date} min={anchorDate ?? undefined} onChange={(event) => setDate(event.target.value)} />
              <JellyButton
                type="button"
                variant="icon"
                aria-label="Kalender öffnen"
                onClick={() => {
                  const node = dateRef.current
                  if (!node) return
                  node.focus()
                  try {
                    const opened = node.showPicker() as void | Promise<void>
                    if (opened instanceof Promise) void opened.catch(() => node.click())
                  } catch {
                    node.click()
                  }
                }}
              >
                <Calendar size={16} strokeWidth={1.8} aria-hidden="true" />
              </JellyButton>
            </span>
          </label>
          <div className="form-row">
            <CountField
              label="Kinder"
              value={children}
              min={1}
              max={40}
              onChange={setChildren}
            />
            <CountField
              label="Erwachsene"
              value={adults}
              min={0}
              max={40}
              onChange={setAdults}
            />
          </div>
          {workspaceReady && (
            <>
              <label className="field-label">
                E-Mail
                <input type="email" required autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} />
              </label>
              <label className="field-label">
                Telefon
                <input required autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} minLength={3} />
              </label>
            </>
          )}
          {workspaceReady && packages && packages.length > 0 && (
            <label className="field-label">
              Paket
              <GlideSelect
                options={packages.map((item) => ({ value: item.id, label: item.name }))}
                value={chosenPackage}
                onChange={setPackageId}
                showTags={false}
                size="md"
                placement="top"
                ariaLabel="Paket"
              />
            </label>
          )}
          {workspaceReady && packages && packages.length === 0 && <p className="fine-print">Kein Paket eingerichtet.</p>}
          {workspaceReady && !packages && <p className="fine-print">Pakete werden geladen.</p>}
          {workspaceReady && partyReady && chosenPackage && slotState === "ready" && slots.length > 0 && (
            <label className="field-label">
              Zeitslot
              <GlideSelect
                options={slots.map((item) => ({ value: item.localTime, label: `${item.localTime} · ${item.table}` }))}
                value={slot}
                onChange={setSlot}
                placeholder="Zeit wählen"
                showTags={false}
                size="md"
                placement="top"
                ariaLabel="Zeitslot"
              />
            </label>
          )}
          {!workspaceReady && (
            <label className="field-label">
              Uhrzeit
              <input type="time" required value={demoTime} onChange={(event) => setDemoTime(event.target.value)} />
            </label>
          )}
          {note && <p className="fine-print">{note}</p>}
          <JellyButton className="full-width" variant="dark" type="submit" disabled={!canSubmit}>
            {busy ? "Wird gespeichert …" : workspaceReady ? "Buchung anlegen" : "Demo-Buchung anlegen"}
          </JellyButton>
        </form>
      </DialogContent>
    </Dialog>
  );
}
