"use client";

import { useEffect, useState } from "react";
import { ActionButton } from "@/components/ui/row-action";
import { GlideSelect } from "@/components/ui/glide-select";
import { Switch } from "@/components/ui/switch";

type GuestEditView = {
  reference: string;
  version: number;
  localDate: string;
  zeitfenster: string;
  childrenCount: number;
  toddlerCount: number;
  adultCount: number;
  packageCode: "comfort" | "deluxe" | "";
  packageName: string;
  adultFlatRate: boolean;
  honoreeFirstName: string;
  organizerName: string;
  editable: boolean;
  cutoffLabel: string;
};

const packages = [
  { value: "comfort", label: "Comfort" },
  { value: "deluxe", label: "Deluxe" },
] as const;

export function GuestEditPage({ token }: { token: string }) {
  const [booking, setBooking] = useState<GuestEditView | null>(null);
  const [failed, setFailed] = useState("");
  const [times, setTimes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [localDate, setLocalDate] = useState("");
  const [zeitfenster, setZeitfenster] = useState("");
  const [childrenCount, setChildrenCount] = useState(3);
  const [toddlerCount, setToddlerCount] = useState(0);
  const [adultCount, setAdultCount] = useState(0);
  const [paket, setPaket] = useState<"comfort" | "deluxe">("comfort");
  const [adultFlatRate, setAdultFlatRate] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/public/buchung?token=${encodeURIComponent(token)}`, { headers: { accept: "application/json" } })
      .then(async (response) => {
        if (!response.ok) throw new Error("missing");
        return (await response.json()) as GuestEditView;
      })
      .then((view) => {
        if (cancelled) return;
        setBooking(view);
        setLocalDate(view.localDate);
        setZeitfenster(view.zeitfenster);
        setChildrenCount(view.childrenCount);
        setToddlerCount(view.toddlerCount);
        setAdultCount(view.adultCount);
        setPaket(view.packageCode === "deluxe" ? "deluxe" : "comfort");
        setAdultFlatRate(view.adultFlatRate);
      })
      .catch(() => {
        if (!cancelled) setFailed("Dieser Link ist ungültig oder abgelaufen.");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!booking?.editable || !localDate) return;
    let cancelled = false;
    const params = new URLSearchParams({
      token,
      datum: localDate,
      kinder: String(childrenCount),
      kleinkinder: String(toddlerCount),
      erwachsene: String(adultCount),
      paket,
    });
    void fetch(`/api/public/buchung/zeiten?${params.toString()}`, { headers: { accept: "application/json" } })
      .then(async (response) => (response.ok ? ((await response.json()) as { times: string[] }) : { times: [] }))
      .then((result) => {
        if (cancelled) return;
        setTimes(result.times);
        if (result.times.length > 0 && !result.times.includes(zeitfenster)) setZeitfenster(result.times[0] ?? "");
      });
    return () => {
      cancelled = true;
    };
  }, [adultCount, booking?.editable, childrenCount, localDate, paket, toddlerCount, token, zeitfenster]);

  async function save() {
    if (!booking || busy) return;
    setBusy(true);
    setFailed("");
    try {
      const response = await fetch("/api/public/buchung", {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({
          token,
          expectedVersion: booking.version,
          localDate,
          zeitfenster,
          childrenCount,
          toddlerCount,
          adultCount,
          paket,
          adultFlatRate,
        }),
      });
      const data = (await response.json()) as GuestEditView & { reason?: string; error?: string };
      if (!response.ok) {
        setFailed(data.reason ?? "Die Änderung konnte nicht gespeichert werden.");
        return;
      }
      setBooking(data);
    } catch {
      setFailed("Die Änderung konnte nicht gespeichert werden.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="staff-gate">
      <section className="surface staff-gate-card">
        <h1>Buchung ändern</h1>
        {failed ? <p className="staff-gate-error">{failed}</p> : null}
        {!booking && !failed ? <p>Die Buchung wird geladen.</p> : null}
        {booking ? (
          <>
            <p>
              {booking.organizerName} · {booking.reference}
              {booking.honoreeFirstName ? ` · ${booking.honoreeFirstName}` : ""}
            </p>
            {booking.editable ? (
              <div className="staff-gate-form">
                <label className="field-label">
                  Datum
                  <input type="date" value={localDate} onChange={(event) => setLocalDate(event.target.value)} />
                </label>
                <label className="field-label">
                  Zeitfenster
                  <GlideSelect
                    options={times.map((value) => ({ value, label: value }))}
                    value={zeitfenster}
                    onChange={setZeitfenster}
                    showTags={false}
                    size="md"
                    variant="button"
                    ariaLabel="Zeitfenster"
                  />
                </label>
                <label className="field-label">
                  Kinder
                  <input
                    type="number"
                    min={3}
                    max={60}
                    value={childrenCount}
                    onChange={(event) => setChildrenCount(Number(event.target.value))}
                  />
                </label>
                <label className="field-label">
                  Kleinkinder
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={toddlerCount}
                    onChange={(event) => setToddlerCount(Number(event.target.value))}
                  />
                </label>
                <label className="field-label">
                  Erwachsene
                  <input
                    type="number"
                    min={0}
                    max={40}
                    value={adultCount}
                    onChange={(event) => setAdultCount(Number(event.target.value))}
                  />
                </label>
                <label className="field-label">
                  Paket
                  <GlideSelect
                    options={[...packages]}
                    value={paket}
                    onChange={(value) => {
                      if (value === "comfort" || value === "deluxe") setPaket(value);
                    }}
                    showTags={false}
                    size="md"
                    variant="button"
                    ariaLabel="Paket"
                  />
                </label>
                <label className="intake-auto">
                  <Switch checked={adultFlatRate} onCheckedChange={setAdultFlatRate} aria-label="Erwachsenenzusatz" />
                  <span>Erwachsenenzusatz</span>
                </label>
                <ActionButton action="save" variant="dark" disabled={busy || !zeitfenster} onClick={() => { void save(); }} />
              </div>
            ) : (
              <p>Änderungen sind nur bis {booking.cutoffLabel} möglich. Danach übernimmt das Personal.</p>
            )}
          </>
        ) : null}
      </section>
    </main>
  );
}
