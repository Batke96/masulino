"use client";

import { X } from "lucide-react";
import { DataTable, type DataColumn } from "@/components/data-table";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ActionButton } from "@/components/ui/row-action";
import { formatDayLabel } from "@/lib/booking/period";
import { count, percent } from "@/lib/reports/format";
import type { IntakePreviewRow } from "@/lib/workspace/client";

function fillLabel(row: IntakePreviewRow): string {
  if (row.outcome !== "buchung" || row.ratio === null) return "—";
  return `${percent(row.ratio)} · ${count(row.people)} von ${count(row.seats)} Plätzen`;
}

function tableLabel(row: IntakePreviewRow): string {
  if (row.outcome !== "buchung") return "bleibt Anfrage";
  return row.tableLabel || "—";
}

const previewColumns: DataColumn<IntakePreviewRow>[] = [
  {
    id: "name",
    label: "Name",
    kind: "text",
    raw: (row) => row.name,
    text: (row) => row.name,
  },
  {
    id: "window",
    label: "Zeitfenster",
    kind: "text",
    raw: (row) => row.window,
    text: (row) => row.window || "—",
  },
  {
    id: "tables",
    label: "Tische",
    kind: "text",
    raw: (row) => tableLabel(row),
    text: (row) => tableLabel(row),
  },
  {
    id: "fill",
    label: "Plätze",
    kind: "number",
    raw: (row) => row.ratio,
    text: (row) => fillLabel(row),
  },
];

function daysOf(rows: IntakePreviewRow[]): Array<{ date: string; rows: IntakePreviewRow[] }> {
  const byDate = new Map<string, IntakePreviewRow[]>();
  for (const row of rows) {
    const list = byDate.get(row.date) ?? [];
    list.push(row);
    byDate.set(row.date, list);
  }
  return [...byDate.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([date, dayRows]) => ({ date, rows: dayRows }));
}

export function IntakePreviewDialog({
  open,
  rows,
  busy,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  rows: IntakePreviewRow[];
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
}) {
  const days = daysOf(rows);
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && busy) return;
        onOpenChange(next);
      }}
    >
      <DialogContent showCloseButton={false} className="intake-preview-dialog sm:max-w-none">
        <div className="intake-rules-head">
          <DialogTitle>Zuordnung der offenen Anfragen</DialogTitle>
          <button type="button" className="icon-button" aria-label="Schließen" disabled={busy} onClick={() => onOpenChange(false)}>
            <X size={16} strokeWidth={1.8} aria-hidden="true" />
          </button>
        </div>
        <DialogDescription>
          Freie Zeitfenster können so zu Buchungen werden. Volle Zeitfenster bleiben Anfragen.
        </DialogDescription>
        <div className="intake-preview">
          {days.map((day) => (
            <section key={day.date || "ohne-tag"} className="intake-preview-day">
              <h3>{day.date ? formatDayLabel(day.date) : "Ohne Tag"}</h3>
              <DataTable
                rows={day.rows}
                columns={previewColumns}
                rowKey={(row) => row.id}
                query=""
                onQueryChange={() => undefined}
                empty={<p>Keine Anfrage an diesem Tag.</p>}
              />
            </section>
          ))}
        </div>
        <div className="intake-rules-ask callout blue" role="group" aria-labelledby="intake-assign-question">
          <div>
            <strong id="intake-assign-question">Sollen die Anfragen so eingetragen werden?</strong>
            <p>Ja legt die freien Zeitfenster als Buchungen an. Nein behält die Anfragen.</p>
            <div className="intake-rules-actions">
              <ActionButton action="cancel" variant="soft" label="Nein" disabled={busy} onClick={() => onOpenChange(false)} />
              <ActionButton action="save" variant="dark" label="Ja" disabled={busy} onClick={onConfirm} />
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
