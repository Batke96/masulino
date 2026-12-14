---
name: funktionsblock
description: >-
  Baut eine Funktion als Block aus der Masulino-Bibliothek: Überschrift mit
  Zähler, Filter links, Hauptaktionen rechts, Fenster mit Liste, Karte oder
  geteiltem Inhalt. Nutzen beim Anlegen oder Ändern einer Fläche, eines
  Blocks oder einer Funktion im Arbeitsplatz. Nicht für eine einzelne
  Diagrammkomponente; dafür komponente.
---

# Funktionsblock

Eine Funktion ist ein `Block`. Die Bibliothek setzt die Plätze. Danach keine Gestaltungsrunde und keine zweite Komponente für Überschrift, Zähler, Knopf oder Liste.

Vor dem ersten Edit `components/ui/block.tsx` und `lib/ui/actions.ts` lesen. Eine Funktion pro Auftrag. Eine einzelne Kurve oder ein Balken im Fenster bleibt `komponente`.

## Plätze

Leere Plätze weglassen. `Block` rendert sie nicht.

| Platz | Prop | Bibliothek |
| --- | --- | --- |
| Überschrift, ggf. mit Zähler | `title`, `count` | `Block`. Der Zähler ist die Pill neben der Überschrift, nur bei einer Liste. |
| Filter links, Hauptaktionen rechts | `controls`, `actions` | Filter in `controls`. Höchstens zwei `ActionButton` in `actions`. |
| Fenster | `children`, `columns` | Liste: `DataTable`. Karte: Inhalt des Fensters. Geteiltes Fenster: `columns={2}`. |
| Leseschlüssel | `legend` | Farbe, die sonst stumm wäre. |
| Fußnote | `note` | Demo, Fixture, was nicht gespeichert wird. |

Seitenaktionen stehen über dem ersten Block, nicht in ihm. Mehrere Blöcke auf einer Seite trennen nur mit `border-top: 1px solid var(--border)` und Padding. Kein Schatten, keine zweite Karte, kein dekorativer Strich.

Maßstab ist die Steuerungszeile der Buchungen: Zeile 36px, Filterabstand 8px, Abstand zur Überschrift 12px, Abstand zum Fenster 12px. Diesen Abstand nicht für einen Block auf null setzen.

## Bibliothek

Das Verb zuerst in `lib/ui/actions.ts`. Icon, Name, Ton und Lunte kommen aus dem Eintrag. Fehlt das Verb, zuerst Katalog und `lib/ui/actions.test.ts`, dann die Fläche.

- Filter in der Steuerung: `GlideSelect` mit `variant="button"`, `size="md"` und `showTags={false}`.
- Offene Wahl, die selbst der Inhalt ist: `JellyRadio`. Nicht in der Steuerungszeile.
- Knopf: `ActionButton`. `dark` führend, `soft` sekundär, `icon` für Icon-only. Öffnen, Check-in und Entfernen in der Zeile sind `RowAction`.
- Liste: `DataTable`. Sortierung über `aria-sort`, Pfeile `ArrowUp` und `ArrowDown`.
- Icons nur aus `lucide-react`, Strich `1.8`. `LogIn` bleibt der Zeiterfassung vorbehalten.

Ein neues Control entsteht erst, wenn diese sechs die Aufgabe nicht können. Kein shadcn-`Button`, kein `Select`, keine neue Legacy-`.button`-Klasse, keine neue Farbe für dieselbe Aufgabe.

Eine Lunte ist `undo="fuse"` am Eintrag. `ActionButton` ruft den Dienst erst auf, wenn sie durch ist. Abbruch oder Verlassen schreibt nichts.

## Ablauf

1. Die Funktion in einem Satz benennen. Zwei Funktionen sind zwei Blöcke. Zwei Lesarten derselben Funktion sind ein Block mit `columns={2}`.
2. Die Plätze nur mit der Bibliothek füllen.
3. Im Browser die Funktion bedienen: Hauptzustand, leeres Fenster, die Aktion. Eine Nachbarfläche, die dieselben Daten liest, bleibt stimmig.
4. Weicht ein Platz von der Bibliothek ab, den Platz austauschen. Höhe, Abstand, Schrift und Farbe nicht nachziehen.
